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
  note?: string | null;
  created_at: string;
  cooldown_seconds: number;
}

export type WaiterRealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WAITER_MUTE_KEY = 'kf_waiter_muted';
const WAITER_MUTE_EVENT = 'kf-waiter-mute-changed';

export function isWaiterSoundMuted(): boolean {
  try {
    return window.localStorage.getItem(WAITER_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setWaiterSoundMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(WAITER_MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new CustomEvent<boolean>(WAITER_MUTE_EVENT, { detail: muted }));
}

export function subscribeToWaiterMute(onChange: (muted: boolean) => void): () => void {
  const onCustom = (e: Event) => {
    const next = Boolean((e as CustomEvent<boolean>).detail);
    onChange(next);
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === WAITER_MUTE_KEY) {
      onChange(e.newValue === '1');
    }
  };
  window.addEventListener(WAITER_MUTE_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(WAITER_MUTE_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export async function requestWaiterCall(
  tableCode: string,
  restaurantSlug: string = DEFAULT_RESTAURANT_SLUG,
  options?: {
    note?: string | null;
    orderId?: string | null;
    trackingCode?: string | null;
  }
): Promise<RequestWaiterCallResult> {
  const cleanTableCode = tableCode.trim();
  const cleanSlug = (restaurantSlug || DEFAULT_RESTAURANT_SLUG).trim();
  if (!cleanTableCode) {
    throw new Error('A valid dine-in table number is required to call a waiter.');
  }

  const rawOrderId = options?.orderId?.trim() || '';
  const validOrderId = rawOrderId && UUID_REGEX.test(rawOrderId) ? rawOrderId : null;
  const cleanTrackingCode = options?.trackingCode?.trim() || null;
  const cleanNote = options?.note?.trim().slice(0, 200) || null;

  const sb = requireSupabase();

  try {
    const { data, error } = await sb.rpc('request_waiter_call', {
      p_restaurant_slug: cleanSlug,
      p_table_code: cleanTableCode,
      p_client_fingerprint: getClientFingerprint(),
      p_note: cleanNote,
      p_order_id: validOrderId,
      p_tracking_code: cleanTrackingCode,
    });

    if (error) {
      if (isMissingRelationOrFn(error)) {
        throw new Error(
          'Waiter calling is not set up in the database yet. Please run supabase/migrations/20261226_waiter_calls_production_fix.sql in Supabase SQL Editor or signal a nearby staff member.'
        );
      }
      throw new Error(error.message || 'Unable to notify a waiter right now.');
    }

    if (!data || typeof data !== 'object' || !('id' in data)) {
      throw new Error('No confirmation received from the server. Please try again or alert a staff member.');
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

  if (error) {
    if (isMissingRelationOrFn(error)) {
      throw new Error(
        'Waiter calls table is missing. Run supabase/migrations/20261226_waiter_calls_production_fix.sql in Supabase SQL Editor.'
      );
    }
    throw new Error(error.message || 'Unable to update waiter call status.');
  }
  return data as WaiterCall;
}

// -----------------------------------------------------------------------------
// Shared Ref-Counted Realtime Subscription Multiplexer (1 channel per restaurant)
// Prevents duplicate subscriptions across StaffLayout and WaiterCallsPage,
// exposes connection status, and automatically reconnects with backoff.
// -----------------------------------------------------------------------------
interface WaiterCallListener {
  onInsert: (call: WaiterCall) => void;
  onUpdate: (call: WaiterCall) => void;
  onStatusChange?: (status: WaiterRealtimeStatus) => void;
}

interface WaiterChannelEntry {
  restaurantId: string;
  listeners: Set<WaiterCallListener>;
  channel: ReturnType<NonNullable<typeof supabase>['channel']> | null;
  status: WaiterRealtimeStatus;
  retryAttempt: number;
  retryTimer: number | null;
  disposed: boolean;
  seq: number;
}

const waiterChannels = new Map<string, WaiterChannelEntry>();
const MAX_RETRY_MS = 30000;

function notifyWaiterStatus(entry: WaiterChannelEntry, next: WaiterRealtimeStatus): void {
  entry.status = next;
  entry.listeners.forEach((listener) => {
    listener.onStatusChange?.(next);
  });
}

function clearWaiterRetryTimer(entry: WaiterChannelEntry): void {
  if (entry.retryTimer !== null) {
    window.clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
  }
}

function teardownWaiterChannel(entry: WaiterChannelEntry): void {
  clearWaiterRetryTimer(entry);
  if (entry.channel && supabase) {
    const ch = entry.channel;
    entry.channel = null;
    try {
      void supabase.removeChannel(ch);
    } catch {
      // Ignore cleanup errors during unmount/reconnect
    }
  }
}

function connectWaiterChannel(entry: WaiterChannelEntry): void {
  if (entry.disposed || entry.listeners.size === 0 || !supabase) return;
  const sb = supabase;
  teardownWaiterChannel(entry);

  entry.seq += 1;
  const topic = `waiter-calls-${entry.restaurantId}-${entry.seq}`;
  notifyWaiterStatus(entry, entry.retryAttempt > 0 ? 'reconnecting' : 'connecting');

  try {
    const channel = sb
      .channel(topic)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'waiter_calls',
          filter: `restaurant_id=eq.${entry.restaurantId}`,
        },
        (payload) => {
          if (payload?.new) {
            const row = payload.new as WaiterCall;
            entry.listeners.forEach((l) => l.onInsert(row));
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'waiter_calls',
          filter: `restaurant_id=eq.${entry.restaurantId}`,
        },
        (payload) => {
          if (payload?.new) {
            const row = payload.new as WaiterCall;
            entry.listeners.forEach((l) => l.onUpdate(row));
          }
        }
      )
      .subscribe((subStatus) => {
        if (entry.disposed || entry.channel !== channel) return;
        if (subStatus === 'SUBSCRIBED') {
          entry.retryAttempt = 0;
          clearWaiterRetryTimer(entry);
          notifyWaiterStatus(entry, 'connected');
        } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT' || subStatus === 'CLOSED') {
          notifyWaiterStatus(entry, subStatus === 'CLOSED' ? 'reconnecting' : 'error');
          if (entry.listeners.size > 0 && entry.retryTimer === null) {
            const delay = Math.min(MAX_RETRY_MS, 2000 * Math.pow(2, entry.retryAttempt));
            entry.retryAttempt += 1;
            entry.retryTimer = window.setTimeout(() => {
              entry.retryTimer = null;
              connectWaiterChannel(entry);
            }, delay);
          }
        }
      });

    entry.channel = channel;
  } catch (err) {
    console.warn('Waiter calls realtime subscription skipped:', err);
    notifyWaiterStatus(entry, 'error');
  }
}

export function reconnectWaiterCallsChannel(restaurantId: string): void {
  const entry = waiterChannels.get(restaurantId);
  if (!entry || entry.disposed) return;
  entry.retryAttempt = 0;
  connectWaiterChannel(entry);
}

export function subscribeToWaiterCalls(
  restaurantId: string,
  onInsert: (call: WaiterCall) => void,
  onUpdate: (call: WaiterCall) => void,
  onStatusChange?: (status: WaiterRealtimeStatus) => void
): () => void {
  if (!supabase || !restaurantId) return () => {};

  let entry = waiterChannels.get(restaurantId);
  const listener: WaiterCallListener = { onInsert, onUpdate, onStatusChange };

  if (!entry || entry.disposed) {
    entry = {
      restaurantId,
      listeners: new Set(),
      channel: null,
      status: 'connecting',
      retryAttempt: 0,
      retryTimer: null,
      disposed: false,
      seq: 0,
    };
    waiterChannels.set(restaurantId, entry);
  }

  entry.listeners.add(listener);

  if (!entry.channel) {
    connectWaiterChannel(entry);
  } else {
    onStatusChange?.(entry.status);
  }

  const activeEntry = entry;
  return () => {
    activeEntry.listeners.delete(listener);
    if (activeEntry.listeners.size === 0) {
      activeEntry.disposed = true;
      teardownWaiterChannel(activeEntry);
      if (waiterChannels.get(restaurantId) === activeEntry) {
        waiterChannels.delete(restaurantId);
      }
    }
  };
}

// =============================================================================
// CUSTOMER REVIEWS
// =============================================================================
function normalizeCustomerReview(raw: unknown): CustomerReview {
  const rec = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const feedbackVal =
    typeof rec.feedback === 'string'
      ? rec.feedback
      : typeof rec.review_text === 'string'
        ? rec.review_text
        : null;

  return {
    id: String(rec.id ?? ''),
    restaurant_id: typeof rec.restaurant_id === 'string' ? rec.restaurant_id : undefined,
    order_id: typeof rec.order_id === 'string' ? rec.order_id : undefined,
    order_number: typeof rec.order_number === 'string' ? rec.order_number : undefined,
    customer_name: typeof rec.customer_name === 'string' ? rec.customer_name : undefined,
    rating: Number(rec.rating) || 0,
    feedback: feedbackVal,
    admin_response: typeof rec.admin_response === 'string' ? rec.admin_response : null,
    responded_by: typeof rec.responded_by === 'string' ? rec.responded_by : null,
    responded_at: typeof rec.responded_at === 'string' ? rec.responded_at : null,
    created_at:
      typeof rec.created_at === 'string' ? rec.created_at : new Date().toISOString(),
  };
}

function isPermissionDeniedError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42501' ||
    /permission denied|row-level security|insufficient privilege/i.test(error.message || '')
  );
}

export async function submitCustomerReview(
  trackingCode: string,
  rating: number,
  feedback: string
): Promise<CustomerReview> {
  const cleanCode = trackingCode.trim();
  if (!cleanCode) {
    throw new Error('A valid order tracking code is required to submit a review.');
  }
  const intRating = Math.round(Number(rating));
  if (!Number.isInteger(intRating) || intRating < 1 || intRating > 5) {
    throw new Error('Please choose a star rating from 1 to 5.');
  }

  const sb = requireSupabase();
  const { data, error } = await sb.rpc('submit_customer_review', {
    p_tracking_code: cleanCode,
    p_rating: intRating,
    p_review_text: feedback.trim() || null,
  });

  if (error) {
    if (isMissingRelationOrFn(error)) {
      throw new Error(
        'The submit_customer_review RPC is missing or its parameters do not match the database schema.'
      );
    }
    if (isPermissionDeniedError(error)) {
      throw new Error(
        'Review submission is currently blocked by database permissions. Please verify EXECUTE permission on submit_customer_review.'
      );
    }
    throw new Error(error.message || 'Unable to submit your review right now.');
  }

  return normalizeCustomerReview(data);
}

export async function updateCustomerReview(
  _trackingCode: string,
  _rating: number,
  _feedback: string
): Promise<CustomerReview> {
  // The live database does not expose an update_customer_review RPC,
  // and direct public UPDATE on public.customer_reviews is intentionally disallowed.
  throw new Error(
    'Editing a submitted review is not currently enabled on this database. Please contact the restaurant if you need to update your feedback.'
  );
}

export async function fetchRestaurantReviews(
  restaurantId: string
): Promise<{ supported: boolean; reviews: CustomerReview[] }> {
  if (!restaurantId) {
    return { supported: true, reviews: [] };
  }

  const sb = requireSupabase();
  const { data: sessionData } = await sb.auth.getSession();
  if (!sessionData?.session) {
    throw new Error('Staff sign-in is required to view customer reviews.');
  }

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
    if (isPermissionDeniedError(error)) {
      throw new Error(
        'Your staff account does not have permission to view customer reviews. Confirm active staff SELECT policy/grant on public.customer_reviews.'
      );
    }
    throw new Error(error.message);
  }

  return {
    supported: true,
    reviews: (data || []).map((row) => normalizeCustomerReview(row)),
  };
}

export async function respondToCustomerReview(
  reviewId: string,
  responseText: string,
  adminUserId: string
): Promise<CustomerReview> {
  const sb = requireSupabase();
  const { data: sessionData } = await sb.auth.getSession();
  if (!sessionData?.session) {
    throw new Error('Administrator sign-in is required to reply to reviews.');
  }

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

  if (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error(
        'Replying to reviews is currently disabled because customer_reviews is SELECT-only in the database (no admin UPDATE policy/grant).'
      );
    }
    throw new Error(error.message);
  }
  return normalizeCustomerReview(data);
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
