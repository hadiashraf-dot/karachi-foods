import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Loader2,
  RefreshCw,
  X,
  XCircle,
  CreditCard,
  AlertCircle,
} from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { CardListSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { fetchStaffOrders } from '../../services/staffService';
import { verifyOrderPayment } from '../../services/featureService';
import { getPaymentReceiptSignedUrl } from '../../services/storageService';
import {
  formatOrderDateTime,
  formatPKR,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_META,
} from '../../lib/format';
import type { PaymentStatus, StaffOrder } from '../../types/database';

type TabKey = 'pending_verification' | 'paid' | 'rejected' | 'all';

export function PaymentsPage() {
  const { profile } = useAuth();
  const { showToast } = useToast();

  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('pending_verification');

  const [previewOrder, setPreviewOrder] = useState<StaffOrder | null>(null);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!profile?.restaurant_id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchStaffOrders(profile.restaurant_id, 'all', 200);
      setOrders(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payment records.');
    } finally {
      setLoading(false);
    }
  }, [profile?.restaurant_id]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const openReceiptPreview = async (order: StaffOrder) => {
    setPreviewOrder(order);
    setRejectNote(order.payment_rejection_reason || '');
    setSignedUrl(null);
    if (order.payment_receipt_path) {
      setLoadingUrl(true);
      try {
        const url = await getPaymentReceiptSignedUrl(order.payment_receipt_path);
        setSignedUrl(url);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to load receipt image.', 'error');
      } finally {
        setLoadingUrl(false);
      }
    }
  };

  const handleDecision = async (orderId: string, decision: 'paid' | 'rejected') => {
    setBusyId(orderId);
    try {
      await verifyOrderPayment(orderId, decision, decision === 'rejected' ? rejectNote : undefined);
      showToast(
        decision === 'paid' ? 'Payment verified and marked Paid.' : 'Payment marked Rejected.',
        decision === 'paid' ? 'success' : 'info'
      );
      setPreviewOrder(null);
      setRejectNote('');
      await loadOrders();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Verification failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const onlineOrders = orders.filter((o) => o.payment_method !== 'cash');
  const filtered =
    tab === 'all'
      ? orders
      : onlineOrders.filter((o) => (o.payment_status || 'unpaid') === (tab as PaymentStatus));

  const pendingCount = onlineOrders.filter(
    (o) => (o.payment_status || 'unpaid') === 'pending_verification'
  ).length;

  return (
    <StaffLayout
      title="Payment Verification"
      subtitle="Review Easypaisa and Bank Transfer receipts before marking orders Paid"
      actions={
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#252A25] hover:bg-[#F3F8F1]"
        >
          <RefreshCw className="h-3.5 w-3.5 text-[#548B55]" />
          Refresh
        </button>
      }
    >
      {error && (
        <div className="mb-5 flex items-center gap-2 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] p-4 text-sm text-[#9F2B2B]">
          <AlertCircle className="h-4.5 w-4.5 shrink-0" />
          {error}
        </div>
      )}

      {/* Tabs */}
      <div className="mb-6 flex flex-wrap items-center gap-2 border-b border-[#E5EDE3] pb-3">
        {(
          [
            { key: 'pending_verification', label: `Pending Verification (${pendingCount})` },
            { key: 'paid', label: 'Verified Paid' },
            { key: 'rejected', label: 'Rejected' },
            { key: 'all', label: 'All Orders' },
          ] as Array<{ key: TabKey; label: string }>
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-xl px-3.5 py-2 text-xs font-medium transition ${
              tab === t.key
                ? 'bg-[#244B32] text-white'
                : 'border border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C] hover:bg-[#F3F8F1]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <CardListSkeleton rows={5} />
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-10 text-center">
          <CreditCard className="mx-auto mb-3 h-7 w-7 text-[#548B55]" />
          <p className="font-heading text-base font-semibold text-[#252A25]">
            No payment records in this view
          </p>
          <p className="mt-1 text-sm text-[#747B74]">
            Easypaisa and Bank Transfer submissions awaiting review will appear here.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E5EDE3] bg-[#F3F8F1]/60 text-xs font-medium uppercase tracking-wider text-[#747B74]">
                <tr>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Method &amp; Ref</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3EC]">
                {filtered.map((order) => {
                  const status = order.payment_status || 'unpaid';
                  const meta = PAYMENT_STATUS_META[status];
                  return (
                    <tr key={order.id} className="hover:bg-[#FAFDF9]">
                      <td className="px-4 py-3.5">
                        <p className="font-medium tabular-nums text-[#244B32]">
                          {order.order_number}
                        </p>
                        <p className="text-[11px] text-[#747B74]">
                          {formatOrderDateTime(order.created_at)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-[#252A25]">{order.customer_name}</p>
                        {order.customer_phone && (
                          <p className="text-xs tabular-nums text-[#747B74]">
                            {order.customer_phone}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-[#252A25]">
                          {PAYMENT_METHOD_LABELS[order.payment_method] || order.payment_method}
                        </p>
                        {order.payment_reference && (
                          <p className="text-xs text-[#747B74]">Ref: {order.payment_reference}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[#252A25]">
                        {formatPKR(order.total_amount)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${meta.bgClass} ${meta.borderClass} ${meta.textClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => void openReceiptPreview(order)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#D5E6D2] bg-[#F3F8F1] px-3 py-1.5 text-xs font-medium text-[#244B32] hover:bg-[#E9F2E5]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Review
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Receipt Preview & Verification Modal */}
      {previewOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#252A25]/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-heading text-lg font-semibold text-[#252A25]">
                  Verify Payment · {previewOrder.order_number}
                </h3>
                <p className="text-xs text-[#747B74]">
                  {previewOrder.customer_name} · {formatPKR(previewOrder.total_amount)} ·{' '}
                  {PAYMENT_METHOD_LABELS[previewOrder.payment_method]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOrder(null)}
                className="rounded-lg p-1.5 text-[#747B74] hover:bg-[#F3F8F1]"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {previewOrder.payment_reference && (
              <div className="mt-4 rounded-xl border border-[#E5EDE3] bg-[#F3F8F1]/60 px-4 py-2.5 text-sm">
                <span className="text-xs text-[#747B74]">Transaction Reference: </span>
                <strong className="font-semibold text-[#252A25]">
                  {previewOrder.payment_reference}
                </strong>
              </div>
            )}

            <div className="mt-4 overflow-hidden rounded-xl border border-[#E5EDE3] bg-[#F3F8F1]">
              {loadingUrl ? (
                <div className="flex h-56 items-center justify-center text-sm text-[#747B74]">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#548B55]" />
                  Loading private receipt...
                </div>
              ) : signedUrl ? (
                <img
                  src={signedUrl}
                  alt="Customer payment receipt"
                  className="max-h-80 w-full object-contain"
                />
              ) : (
                <div className="flex h-40 items-center justify-center px-4 text-center text-xs text-[#747B74]">
                  {previewOrder.payment_receipt_path
                    ? 'Unable to load screenshot.'
                    : 'No screenshot uploaded for this order.'}
                </div>
              )}
            </div>

            <div className="mt-4">
              <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                Rejection Note (optional, shown to customer if rejected)
              </label>
              <input
                type="text"
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="e.g. Amount mismatch or unreadable receipt"
                className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
              />
            </div>

            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                disabled={busyId === previewOrder.id}
                onClick={() => void handleDecision(previewOrder.id, 'rejected')}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#F3CACA] bg-[#FDF1F1] px-4 py-2.5 text-sm font-medium text-[#9F2B2B] hover:bg-[#FCE3E3] disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" />
                Reject
              </button>
              <button
                type="button"
                disabled={busyId === previewOrder.id}
                onClick={() => void handleDecision(previewOrder.id, 'paid')}
                className="btn-accent inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-medium"
              >
                <CheckCircle2 className="h-4 w-4" />
                Approve &amp; Mark Paid
              </button>
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}
