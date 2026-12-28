import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { CardListSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  fetchWaiterCalls,
  isWaiterSoundMuted,
  reconnectWaiterCallsChannel,
  setWaiterSoundMuted,
  subscribeToWaiterCalls,
  subscribeToWaiterMute,
  updateWaiterCallStatus,
  type WaiterRealtimeStatus,
} from '../../services/featureService';
import { formatOrderDateTime, formatOrderTime } from '../../lib/format';
import type { WaiterCall } from '../../types/database';

function upsertSortedCall(list: WaiterCall[], incoming: WaiterCall): WaiterCall[] {
  const exists = list.some((c) => c.id === incoming.id);
  const next = exists
    ? list.map((c) => (c.id === incoming.id ? incoming : c))
    : [incoming, ...list];
  return next.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

export function WaiterCallsPage() {
  const { profile, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [calls, setCalls] = useState<WaiterCall[]>([]);
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<WaiterRealtimeStatus>('connecting');
  const [muted, setMuted] = useState<boolean>(() => isWaiterSoundMuted());

  useEffect(() => {
    return subscribeToWaiterMute((next) => setMuted(next));
  }, []);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setWaiterSoundMuted(next);
    showToast(next ? 'Waiter alert sound muted' : 'Waiter alert sound enabled', 'info');
  };

  const loadCalls = useCallback(
    async (quiet = false) => {
      if (!profile?.restaurant_id) {
        setLoading(false);
        setError('Your staff profile is missing a restaurant assignment.');
        return;
      }
      if (!quiet) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await fetchWaiterCalls(profile.restaurant_id, 100);
        setSupported(res.supported);
        setCalls(Array.isArray(res.calls) ? res.calls : []);
        if (quiet) setError(null);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to load waiter call requests right now.';
        setError(msg);
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [profile?.restaurant_id]
  );

  useEffect(() => {
    void loadCalls(false);
  }, [loadCalls]);

  useEffect(() => {
    if (!profile?.restaurant_id || !supported) return;
    let hadDisconnect = false;
    return subscribeToWaiterCalls(
      profile.restaurant_id,
      (incoming) => {
        setCalls((prev) => upsertSortedCall(prev, incoming));
      },
      (updated) => {
        setCalls((prev) => upsertSortedCall(prev, updated));
      },
      (status) => {
        setRealtimeStatus(status);
        if (status === 'reconnecting' || status === 'error') {
          hadDisconnect = true;
        } else if (status === 'connected' && hadDisconnect) {
          hadDisconnect = false;
          void loadCalls(true);
        }
      }
    );
  }, [profile?.restaurant_id, supported, loadCalls]);

  const handleReconnect = () => {
    if (!profile?.restaurant_id) return;
    reconnectWaiterCallsChannel(profile.restaurant_id);
    void loadCalls(true);
  };

  const handleAction = async (call: WaiterCall, nextStatus: 'acknowledged' | 'resolved') => {
    if (!profile?.id || updatingId === call.id) return;
    setUpdatingId(call.id);
    try {
      const updated = await updateWaiterCallStatus(call.id, nextStatus, profile.id);
      setCalls((prev) => upsertSortedCall(prev, updated));
      showToast(
        nextStatus === 'acknowledged'
          ? `Table ${call.table_code_snapshot} acknowledged`
          : `Table ${call.table_code_snapshot} resolved`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed. Please try again.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const activeCalls = calls.filter((c) => c.status === 'pending' || c.status === 'acknowledged');
  const newCount = calls.filter((c) => c.status === 'pending').length;
  const acknowledgedCount = calls.filter((c) => c.status === 'acknowledged').length;
  const historyCalls = calls.filter((c) => c.status === 'resolved');

  return (
    <StaffLayout
      title="Waiter Calls"
      subtitle="Real-time dine-in table assistance requests"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleMute}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
              muted
                ? 'border-[#E5EDE3] bg-[#FFFFFF] text-[#747B74] hover:bg-[#F3F8F1]'
                : 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32] hover:bg-[#D8EED9]'
            }`}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            {muted ? 'Sound Muted' : 'Sound On'}
          </button>
          <button
            type="button"
            onClick={() => void loadCalls(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#252A25] hover:bg-[#F3F8F1]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#548B55]" />
            Refresh
          </button>
        </div>
      }
    >
      {!supported && (
        <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] p-5 text-sm text-[#8A5A10] sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-heading text-base font-semibold text-[#6F480B]">
                Waiter Calls database table not found
              </p>
              <p className="mt-1 text-xs leading-relaxed">
                Run the safe, additive migration{' '}
                <code className="rounded bg-[#FFFFFF]/70 px-1.5 py-0.5 font-mono">
                  supabase/migrations/20261226_waiter_calls_production_fix.sql
                </code>{' '}
                in your Supabase SQL Editor to create <code>public.waiter_calls</code>, RLS
                policies, column-level UPDATE protection, Realtime publication, and the 6-argument{' '}
                <code>request_waiter_call</code> function. Existing orders, customers, and settings
                are untouched.
              </p>
            </div>
          </div>
          {isAdmin && (
            <Link
              to="/database-setup"
              className="inline-flex shrink-0 items-center justify-center rounded-xl border border-[#E3C784] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#6F480B] hover:bg-[#FFFBF0]"
            >
              Open Database Setup
            </Link>
          )}
        </div>
      )}

      {supported && !loading && (realtimeStatus === 'reconnecting' || realtimeStatus === 'error') && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] p-4 text-xs text-[#8A5A10]">
          <div className="flex items-start gap-2.5">
            <RefreshCw className={`mt-0.5 h-4 w-4 shrink-0 ${realtimeStatus === 'reconnecting' ? 'animate-spin' : ''}`} />
            <span>
              {realtimeStatus === 'reconnecting'
                ? 'Live waiter-call updates are reconnecting. You can still refresh manually.'
                : 'Live updates disconnected. Click Reconnect to restore real-time alerts.'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleReconnect}
            className="rounded-lg border border-[#E3C784] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#6F480B] hover:bg-[#FFFBF0]"
          >
            Reconnect
          </button>
        </div>
      )}

      {error && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] p-4 text-sm text-[#9F2B2B]">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4.5 w-4.5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadCalls(false)}
            className="rounded-lg border border-[#E6B3B3] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#9F2B2B] hover:bg-[#FAF0F0]"
          >
            Retry
          </button>
        </div>
      )}

      {/* Compact Summary Strip */}
      {!loading && supported && (
        <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] px-5 py-4">
            <p className="text-xs font-medium text-[#747B74]">New Requests</p>
            <p className="mt-1 font-heading text-2xl font-semibold tabular-nums text-[#244B32]">
              {newCount}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] px-5 py-4">
            <p className="text-xs font-medium text-[#747B74]">Acknowledged</p>
            <p className="mt-1 font-heading text-2xl font-semibold tabular-nums text-[#548B55]">
              {acknowledgedCount}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] px-5 py-4">
            <p className="text-xs font-medium text-[#747B74]">Resolved</p>
            <p className="mt-1 font-heading text-2xl font-semibold tabular-nums text-[#252A25]">
              {historyCalls.length}
            </p>
          </div>
        </div>
      )}

      {loading ? (
        <CardListSkeleton rows={4} />
      ) : supported ? (
        <div className="space-y-8">
          {/* Active Requests */}
          <section>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                Active Requests ({activeCalls.length})
              </h2>
            </div>

            {activeCalls.length === 0 ? (
              <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-10 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3F8F1] text-[#548B55]">
                  <BellRing className="h-5 w-5" />
                </div>
                <p className="font-heading text-base font-semibold text-[#252A25]">
                  No active waiter calls
                </p>
                <p className="mt-1 text-sm text-[#747B74]">
                  When a dine-in guest confirms Call Waiter on the menu, their table alert appears
                  here in real time.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {activeCalls.map((call) => {
                  const isPending = call.status === 'pending';
                  return (
                    <div
                      key={call.id}
                      className={`rounded-2xl border p-5 shadow-xs ${
                        isPending
                          ? 'border-[#B8DCB9] bg-[#E6F4E7]/70'
                          : 'border-[#E5EDE3] bg-[#FFFFFF]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${
                              isPending
                                ? 'border-[#548B55] bg-[#244B32] text-white'
                                : 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]'
                            }`}
                          >
                            {isPending ? 'New' : 'Acknowledged'}
                          </span>
                          <h3 className="mt-2 font-heading text-2xl font-semibold text-[#244B32]">
                            TABLE {call.table_code_snapshot}
                          </h3>
                          {call.order_number && (
                            <p className="mt-0.5 text-xs font-semibold tabular-nums text-[#548B55]">
                              Order {call.order_number}
                            </p>
                          )}
                          {isPending && (
                            <p className="text-[11px] font-medium uppercase tracking-wider text-[#548B55]">
                              WAITER REQUESTED
                            </p>
                          )}
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#D5E6D2] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium tabular-nums text-[#5C635C]">
                          <Clock className="h-3.5 w-3.5 text-[#548B55]" />
                          {formatOrderTime(call.created_at)}
                        </span>
                      </div>

                      <p className="mt-2 text-[11px] text-[#747B74]">
                        Requested {formatOrderDateTime(call.created_at)}
                      </p>

                      {call.note && (
                        <p className="mt-3 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-2 text-xs text-[#5C635C]">
                          {call.note}
                        </p>
                      )}

                      <div className="mt-5 flex flex-wrap items-center gap-2">
                        {isPending && (
                          <button
                            type="button"
                            disabled={updatingId === call.id}
                            onClick={() => void handleAction(call, 'acknowledged')}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#244B32] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#244B32] hover:bg-[#F3F8F1] disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Acknowledge
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={updatingId === call.id}
                          onClick={() => void handleAction(call, 'resolved')}
                          className="btn-accent inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Resolve
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Request History */}
          {historyCalls.length > 0 && (
            <section>
              <h2 className="mb-3 font-heading text-lg font-semibold text-[#252A25]">
                Recent History
              </h2>
              <div className="overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#E5EDE3] bg-[#F3F8F1]/60 text-xs font-medium uppercase tracking-wider text-[#747B74]">
                      <tr>
                        <th className="px-4 py-3">Table</th>
                        <th className="px-4 py-3">Order</th>
                        <th className="px-4 py-3">Note</th>
                        <th className="px-4 py-3">Requested</th>
                        <th className="px-4 py-3">Resolved</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF3EC]">
                      {historyCalls.slice(0, 25).map((call) => (
                        <tr key={call.id}>
                          <td className="px-4 py-3 font-medium text-[#252A25]">
                            Table {call.table_code_snapshot}
                          </td>
                          <td className="px-4 py-3 text-xs font-medium tabular-nums text-[#548B55]">
                            {call.order_number || '—'}
                          </td>
                          <td className="max-w-[220px] truncate px-4 py-3 text-xs text-[#5C635C]">
                            {call.note || '—'}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#5C635C]">
                            {formatOrderDateTime(call.created_at)}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#5C635C]">
                            {call.resolved_at ? formatOrderDateTime(call.resolved_at) : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex rounded-md border border-[#E0E6DF] bg-[#F3F5F3] px-2 py-0.5 text-xs font-medium text-[#4B534B]">
                              Resolved
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
        </div>
      ) : null}
    </StaffLayout>
  );
}
