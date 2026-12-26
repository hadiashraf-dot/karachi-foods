import { requireSupabase, supabase } from './supabase';
import { DEFAULT_RESTAURANT_SLUG } from '../lib/format';
import { getClientFingerprint } from './orderService';
import type {
  CustomerReview,
  PaymentStatus,
  WaiterCall,
  WaiterCallStatus,
} from '../types/database';

function isMissingRelationOrFn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST202' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist|could not find the (table|function)/i.test(error.message || '')
  );
}

// =============================================================================
// WAITER CALLS
// =============================================================================
export interface ActiveDineInOrderRef {
  orderId?: string | null;
  orderNumber: string;
  trackingCode: string;
  tableCode: string;
  savedAt: number;
}

const ACTIVE_DINE_IN_ORDER_KEY = 'kf_active_dine_in_order_v1';

export function saveActiveDineInOrder(ref: Omit<ActiveDineInOrderRef, 'savedAt'>): void {
  try {
    if (!ref.tableCode || !ref.trackingCode) return;
    window.sessionStorage.setItem(
      ACTIVE_DINE_IN_ORDER_KEY,
      JSON.stringify({ ...ref, savedAt: Date.now() })
    );
  } catch {
    // Ignore storage errors
  }
}

export function getActiveDineInOrder(tableCode?: string | null): ActiveDineInOrderRef | null {
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_DINE_IN_ORDER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveDineInOrderRef;
    // Expire after 6 hours so old dining sessions never leak onto new visits
    if (!parsed?.trackingCode || Date.now() - (parsed.savedAt || 0) > 6 * 60 * 60 * 1000) {
      return null;
    }
    if (
      tableCode &&
      parsed.tableCode &&
      parsed.tableCode.trim().toLowerCase() !== tableCode.trim().toLowerCase()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface RequestWaiterCallResult {
  id: string;
  restaurant_id?: string;
  table_id?: string | null;
  table_code_snapshot: string;
  order_id?: string | null;
  order_number?: string | null;
  status: WaiterCallStatus;
  created_at: string;
  cooldown_seconds: number;
}

// Unique sequence so StaffLayout and WaiterCallsPage never collide on the same Realtime channel topic
let waiterChannelSeq = 0;

export async function requestWaiterCall(
  tableCode: string,
  restaurantSlug: string = DEFAULT_RESTAURANT_SLUG,
  options?: {
    note?: string;
    orderId?: string | null;
    trackingCode?: string | null;
  }
): Promise<RequestWaiterCallResult> {
  const sb = requireSupabase();
  const baseParams = {
    p_restaurant_slug: restaurantSlug,
    p_table_code: tableCode.trim(),
    p_client_fingerprint: getClientFingerprint(),
    p_note: options?.note?.trim() || null,
  };

  try {
    // Try latest 6-arg RPC that associates the customer's dine-in order when available
    let { data, error } = await sb.rpc('request_waiter_call', {
      ...baseParams,
      p_order_id: options?.orderId || null,
      p_tracking_code: options?.trackingCode?.trim() || null,
    });

    // Backwards compatibility if 20261226_kds_waiter_reviews_refinement.sql has not run yet
    if (error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message))) {
      const legacy = await sb.rpc('request_waiter_call', baseParams);
      data = legacy.data;
      error = legacy.error;
    }

    if (error) {
      if (isMissingRelationOrFn(error)) {
        throw new Error(
          'Waiter calling is not set up in the database yet. Please run supabase/migrations/20261226_waiter_calls_fix.sql in Supabase SQL Editor or signal a nearby staff member.'
        );
      }
      throw new Error(error.message || 'Unable to notify a waiter right now.');
    }

    return data as RequestWaiterCallResult;
  } catch (err) {
    if (err instanceof Error && /failed to fetch|networkerror/i.test(err.message)) {
      throw new Error('Network error while calling a waiter. Please check your connection and try again.');
    }
    throw err instanceof Error ? err : new Error('Unable to notify a waiter right now.');
  }
}

export async function fetchWaiterCalls(
  restaurantId: string,
  limit = 100
): Promise<{ supported: boolean; calls: WaiterCall[] }> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('waiter_calls')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    if (isMissingRelationOrFn(error)) {
      return { supported: false, calls: [] };
    }
    throw new Error(error.message || 'Unable to load waiter call requests.');
  }

  return { supported: true, calls: (data || []) as WaiterCall[] };
}

export async function updateWaiterCallStatus(
  callId: string,
  status: WaiterCallStatus,
  staffUserId: string
): Promise<WaiterCall> {
  const sb = requireSupabase();
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status };
  if (status === 'acknowledged') {
    patch.acknowledged_by = staffUserId;
    patch.acknowledged_at = now;
  } else if (status === 'resolved') {
    patch.resolved_by = staffUserId;
    patch.resolved_at = now;
  }

  const { data, error } = await sb
    .from('waiter_calls')
    .update(patch)
    .eq('id', callId)
    .select()
    .single();

  if (error) throw new Error(error.message || 'Unable to update waiter call status.');
  return data as WaiterCall;
}

export function subscribeToWaiterCalls(
  restaurantId: string,
  onInsert: (call: WaiterCall) => void,
  onUpdate: () => void
): () => void {
  if (!supabase || !restaurantId) return () => {};
  const sb = supabase;
  waiterChannelSeq += 1;
  const topic = `waiter-calls-${restaurantId}-${waiterChannelSeq}`;

  try {
    const channel = sb
      .channel(topic)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'waiter_calls',
          filter: `restaurant_id=eq.${restaurantId}`,
        },
        (payload) => {
          if (payload?.new) {
            onInsert(payload.new as WaiterCall);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'waiter_calls',
          filter: `restaurant_id=eq.${restaurantId}`,
        },
        () => {
          onUpdate();
        }
      )
      .subscribe();

    return () => {
      try {
        void sb.removeChannel(channel);
      } catch {
        // Ignore cleanup errors during unmount
      }
    };
  } catch (err) {
    console.warn('Waiter calls realtime subscription skipped:', err);
    return () => {};
  }
}

// =============================================================================
// CUSTOMER REVIEWS
// =============================================================================
export async function submitCustomerReview(
  trackingCode: string,
  rating: number,
  feedback: string
): Promise<CustomerReview> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('submit_customer_review', {
    p_tracking_code: trackingCode.trim(),
    p_rating: rating,
    p_feedback: feedback.trim() || null,
  });

  if (error) {
    if (isMissingRelationOrFn(error)) {
      throw new Error('Customer reviews require the latest database migration.');
    }
    throw new Error(error.message || 'Unable to submit your review right now.');
  }

  return data as CustomerReview;
}

export async function updateCustomerReview(
  trackingCode: string,
  rating: number,
  feedback: string
): Promise<CustomerReview> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('update_customer_review', {
    p_tracking_code: trackingCode.trim(),
    p_rating: rating,
    p_feedback: feedback.trim() || null,
  });

  if (error) {
    if (isMissingRelationOrFn(error)) {
      throw new Error(
        'Editing a submitted review requires running supabase/migrations/20261226_kds_waiter_reviews_refinement.sql.'
      );
    }
    throw new Error(error.message || 'Unable to update your review right now.');
  }

  return data as CustomerReview;
}

export async function fetchRestaurantReviews(
  restaurantId: string
): Promise<{ supported: boolean; reviews: CustomerReview[] }> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('customer_reviews')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    if (isMissingRelationOrFn(error)) {
      return { supported: false, reviews: [] };
    }
    throw new Error(error.message);
  }

  return { supported: true, reviews: (data || []) as CustomerReview[] };
}

export async function respondToCustomerReview(
  reviewId: string,
  responseText: string,
  adminUserId: string
): Promise<CustomerReview> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('customer_reviews')
    .update({
      admin_response: responseText.trim(),
      responded_by: adminUserId,
      responded_at: new Date().toISOString(),
    })
    .eq('id', reviewId)
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data as CustomerReview;
}

// =============================================================================
// ADMIN PAYMENT VERIFICATION
// =============================================================================
export async function verifyOrderPayment(
  orderId: string,
  decision: Extract<PaymentStatus, 'paid' | 'rejected' | 'unpaid'>,
  note?: string
): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('verify_order_payment', {
    p_order_id: orderId,
    p_decision: decision,
    p_note: note?.trim() || null,
  });

  if (error) {
    if (isMissingRelationOrFn(error)) {
      throw new Error('Payment verification requires the latest database migration.');
    }
    throw new Error(error.message || 'Unable to update payment status.');
  }
}
