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
export interface RequestWaiterCallResult {
  id: string;
  table_code_snapshot: string;
  status: WaiterCallStatus;
  created_at: string;
  cooldown_seconds: number;
}

export async function requestWaiterCall(
  tableCode: string,
  restaurantSlug: string = DEFAULT_RESTAURANT_SLUG,
  note?: string
): Promise<RequestWaiterCallResult> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('request_waiter_call', {
    p_restaurant_slug: restaurantSlug,
    p_table_code: tableCode.trim(),
    p_client_fingerprint: getClientFingerprint(),
    p_note: note?.trim() || null,
  });

  if (error) {
    if (isMissingRelationOrFn(error)) {
      throw new Error(
        'Waiter calling is being configured. Please run the latest database migration or signal a nearby staff member.'
      );
    }
    throw new Error(error.message || 'Unable to notify a waiter right now.');
  }

  return data as RequestWaiterCallResult;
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
    throw new Error(error.message);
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

  if (error) throw new Error(error.message);
  return data as WaiterCall;
}

export function subscribeToWaiterCalls(
  restaurantId: string,
  onInsert: (call: WaiterCall) => void,
  onUpdate: () => void
): () => void {
  if (!supabase || !restaurantId) return () => {};
  const sb = supabase;
  const channel = sb
    .channel(`waiter-calls-${restaurantId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'waiter_calls',
        filter: `restaurant_id=eq.${restaurantId}`,
      },
      (payload) => {
        onInsert(payload.new as WaiterCall);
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
    void sb.removeChannel(channel);
  };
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
