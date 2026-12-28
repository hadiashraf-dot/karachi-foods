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

  // Call the retained, hardened 11-argument place_order RPC directly.
  // Online payment reference & receipt screenshot are attached immediately after
  // order creation via submit_order_payment_details().
  const { data, error } = await sb.rpc('place_order', withPinAndFp);

  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
      throw new Error(
        'Database RPC signature is out of date. Please apply supabase/migrations/20261226_production_consolidated_upgrade.sql.'
      );
    }
    throw new Error(error.message || 'Unable to place your order. Please try again.');
  }

  if (!data) {
    throw new Error('No confirmation received from the server.');
  }

  return data as PlaceOrderResponse;
}

/**
 * Links an already-uploaded, order-scoped receipt path and/or transaction reference
 * to a newly created order via the hardened submit_order_payment_details RPC.
 */
export async function attachOrderPaymentDetails(input: {
  trackingCode: string;
  paymentMethod: PaymentMethod;
  paymentReference?: string | null;
  receiptPath?: string | null;
}): Promise<{ order_id: string; payment_method: PaymentMethod; payment_status: string }> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('submit_order_payment_details', {
    p_tracking_code: input.trackingCode.trim().toUpperCase(),
    p_payment_method: input.paymentMethod,
    p_payment_reference: input.paymentReference?.trim() || null,
    p_receipt_path: input.receiptPath?.trim() || null,
  });

  if (error) {
    throw new Error(error.message || 'Unable to attach payment proof to your order.');
  }

  return data as { order_id: string; payment_method: PaymentMethod; payment_status: string };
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
