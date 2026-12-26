import React, { useCallback, useEffect, useState } from 'react';
import { BellRing, Check, CheckCircle2, Clock, RefreshCw, AlertCircle } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { CardListSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  fetchWaiterCalls,
  subscribeToWaiterCalls,
  updateWaiterCallStatus,
} from '../../services/featureService';
import { formatOrderDateTime, formatOrderTime } from '../../lib/format';
import type { WaiterCall } from '../../types/database';

export function WaiterCallsPage() {
  const { profile } = useAuth();
  const { showToast } = useToast();

  const [calls, setCalls] = useState<WaiterCall[]>([]);
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadCalls = useCallback(async (quiet = false) => {
    if (!profile?.restaurant_id) return;
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await fetchWaiterCalls(profile.restaurant_id, 100);
      setSupported(res.supported);
      setCalls(res.calls);
    } catch (err) {
      if (!quiet) setError(err instanceof Error ? err.message : 'Unable to load waiter calls.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [profile?.restaurant_id]);

  useEffect(() => {
    void loadCalls();
  }, [loadCalls]);

  useEffect(() => {
    if (!profile?.restaurant_id) return;
    return subscribeToWaiterCalls(
      profile.restaurant_id,
      () => void loadCalls(true),
      () => void loadCalls(true)
    );
  }, [profile?.restaurant_id, loadCalls]);

  const handleAction = async (call: WaiterCall, nextStatus: 'acknowledged' | 'resolved') => {
    if (!profile?.id) return;
    setUpdatingId(call.id);
    try {
      await updateWaiterCallStatus(call.id, nextStatus, profile.id);
      showToast(
        nextStatus === 'acknowledged'
          ? `Table ${call.table_code_snapshot} acknowledged`
          : `Table ${call.table_code_snapshot} resolved`,
        'success'
      );
      await loadCalls(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const activeCalls = calls.filter((c) => c.status === 'pending' || c.status === 'acknowledged');
  const historyCalls = calls.filter((c) => c.status === 'resolved');

  return (
    <StaffLayout
      title="Waiter Calls"
      subtitle="Real-time dine-in table assistance requests"
      actions={
        <button
          type="button"
          onClick={() => void loadCalls()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#252A25] hover:bg-[#F3F8F1]"
        >
          <RefreshCw className="h-3.5 w-3.5 text-[#548B55]" />
          Refresh
        </button>
      }
    >
      {!supported && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] p-4 text-sm text-[#8A5A10]">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-medium">Waiter Calls migration required</p>
            <p className="mt-0.5 text-xs">
              Run <code className="font-mono">supabase/migrations/20261226_fresh_theme_payments_reviews_waiter.sql</code> in Supabase SQL Editor to activate live waiter calls.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-6 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] p-4 text-sm text-[#9F2B2B]">
          {error}
        </div>
      )}

      {loading ? (
        <CardListSkeleton rows={4} />
      ) : (
        <div className="space-y-8">
          {/* Active Alerts */}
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
                  When a dine-in guest taps Call Waiter, their table alert appears here instantly.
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
                          <h3 className="mt-2 font-heading text-xl font-semibold text-[#244B32]">
                            TABLE {call.table_code_snapshot}
                          </h3>
                          {isPending && (
                            <p className="text-[11px] font-medium uppercase tracking-wider text-[#548B55]">
                              WAITER REQUESTED
                            </p>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#D5E6D2] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium tabular-nums text-[#5C635C]">
                          <Clock className="h-3.5 w-3.5 text-[#548B55]" />
                          {formatOrderTime(call.created_at)}
                        </span>
                      </div>

                      {call.note && (
                        <p className="mt-3 rounded-xl bg-[#FFFFFF] px-3 py-2 text-xs text-[#5C635C] border border-[#E5EDE3]">
                          {call.note}
                        </p>
                      )}

                      <div className="mt-5 flex items-center gap-2">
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
      )}
    </StaffLayout>
  );
}
