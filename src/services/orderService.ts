import { requireSupabase, supabase } from './supabase';
import { DEFAULT_RESTAURANT_SLUG } from '../lib/format';
import type {
  CartItem,
  OrderType,
  PaymentMethod,
  PlaceOrderResponse,
  PublicTrackedOrder,
} from '../types/database';

const CLIENT_FP_KEY = 'kf_device_fp_v1';

export function getClientFingerprint(): string {
  try {
    const existing = window.localStorage.getItem(CLIENT_FP_KEY);
    if (existing && existing.length >= 12) return existing;
    const next =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `fp-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(CLIENT_FP_KEY, next);
    return next;
  } catch {
    return 'anonymous';
  }
}

export interface PlaceOrderInput {
  restaurantSlug?: string;
  orderType: OrderType;
  tableCode?: string | null;
  tablePin?: string | null;
  customerName: string;
  customerPhone?: string | null;
  specialInstructions?: string | null;
  paymentMethod?: PaymentMethod;
  paymentReference?: string | null;
  paymentReceiptPath?: string | null;
  items: CartItem[];
  idempotencyKey: string;
  clientFingerprint?: string | null;
}

export async function submitCustomerOrder(input: PlaceOrderInput): Promise<PlaceOrderResponse> {
  const sb = requireSupabase();
  const paymentMethod: PaymentMethod = input.paymentMethod || 'cash';

  const payloadItems = input.items.map((item) => ({
    menu_item_id: item.menu_item_id,
    quantity: item.quantity,
    special_instructions: item.special_instructions.trim() || null,
    selected_options: item.selected_options.map((opt) => ({
      group_id: opt.group_id,
      choice_id: opt.choice_id,
    })),
  }));

  const baseParams = {
    p_restaurant_slug: input.restaurantSlug || DEFAULT_RESTAURANT_SLUG,
    p_order_type: input.orderType,
    p_table_code: input.orderType === 'dine_in' ? input.tableCode || null : null,
    p_customer_name: input.customerName.trim() || 'Guest',
    p_customer_phone: input.customerPhone?.trim() || null,
    p_special_instructions: input.specialInstructions?.trim() || null,
    p_payment_method: paymentMethod,
    p_items: payloadItems,
    p_idempotency_key: input.idempotencyKey,
  };

  const withPinAndFp = {
    ...baseParams,
    p_table_pin: input.orderType === 'dine_in' ? input.tablePin?.trim() || null : null,
    p_client_fingerprint: input.clientFingerprint || getClientFingerprint(),
  };

  // Try latest 13-arg RPC (supports online payment proof)
  let { data, error } = await sb.rpc('place_order', {
    ...withPinAndFp,
    p_payment_reference:
      paymentMethod === 'cash' ? null : input.paymentReference?.trim() || null,
    p_payment_receipt_path:
      paymentMethod === 'cash' ? null : input.paymentReceiptPath?.trim() || null,
  });

  // Backwards compatibility if 20261226 migration hasn't run yet
  if (error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message))) {
    if (paymentMethod !== 'cash') {
      throw new Error(
        'Online payments require the latest database migration. Please ask restaurant staff or choose Cash / Pay at Restaurant.'
      );
    }
    const mid = await sb.rpc('place_order', { ...withPinAndFp, p_payment_method: 'cash' });
    data = mid.data;
    error = mid.error;

    if (error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message))) {
      const legacy = await sb.rpc('place_order', { ...baseParams, p_payment_method: 'cash' });
      data = legacy.data;
      error = legacy.error;
    }
  }

  if (error) {
    throw new Error(error.message || 'Unable to place your order. Please try again.');
  }

  if (!data) {
    throw new Error('No confirmation received from the server.');
  }

  return data as PlaceOrderResponse;
}

/**
 * Safely records explicit marketing opt-in consent using the order's secret tracking code.
 * Gracefully no-ops if the CRM migration has not been executed yet.
 */
export async function recordOrderMarketingConsent(
  trackingCode: string,
  optIn: boolean
): Promise<void> {
  if (!supabase || !trackingCode || !optIn) return;
  try {
    await supabase.rpc('record_order_marketing_consent', {
      p_tracking_code: trackingCode,
      p_opt_in: optIn,
    });
  } catch {
    // Do not block order placement if CRM migration is not applied yet
  }
}

export async function fetchOrderByCode(code: string): Promise<PublicTrackedOrder | null> {
  const sb = requireSupabase();
  const cleanCode = code.trim();
  if (!cleanCode) return null;

  const { data, error } = await sb.rpc('get_order_by_code', {
    p_code: cleanCode,
  });

  if (error) {
    throw new Error(error.message || 'Failed to look up order.');
  }

  if (!data) return null;

  const order = data as PublicTrackedOrder;
  return {
    ...order,
    payment_method: order.payment_method || 'cash',
    payment_status: order.payment_status || 'unpaid',
    subtotal: Number(order.subtotal) || 0,
    tax_amount: Number(order.tax_amount) || 0,
    service_charge_amount: Number(order.service_charge_amount) || 0,
    total_amount: Number(order.total_amount) || 0,
    items: (order.items || []).map((item) => ({
      ...item,
      unit_price_snapshot: Number(item.unit_price_snapshot) || 0,
      options_price_delta: Number(item.options_price_delta) || 0,
      line_total: Number(item.line_total) || 0,
    })),
    history: order.history || [],
  };
}

export function subscribeToOrderTracking(
  trackingCode: string,
  onOrderChanged: () => void,
  onConnectionChange?: (connected: boolean) => void
): () => void {
  if (!supabase || !trackingCode) {
    onConnectionChange?.(false);
    return () => {};
  }

  const sb = supabase;
  const channelName = `order-track-${trackingCode.toUpperCase()}`;
  const channel = sb
    .channel(channelName)
    .on('broadcast', { event: 'status_updated' }, () => {
      onOrderChanged();
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        onConnectionChange?.(true);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        onConnectionChange?.(false);
      }
    });

  return () => {
    void sb.removeChannel(channel);
  };
}

export async function broadcastOrderStatusChange(trackingCode: string, status: string): Promise<void> {
  if (!supabase || !trackingCode) return;
  const sb = supabase;
  const channelName = `order-track-${trackingCode.toUpperCase()}`;
  const channel = sb.channel(channelName);
  try {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1200);
      channel.subscribe((subStatus) => {
        if (subStatus === 'SUBSCRIBED') {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    await channel.send({
      type: 'broadcast',
      event: 'status_updated',
      payload: { status, at: new Date().toISOString() },
    });
  } finally {
    void sb.removeChannel(channel);
  }
}
