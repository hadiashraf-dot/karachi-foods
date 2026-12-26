import React, { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Check,
  Loader2,
  Clock,
  UtensilsCrossed,
} from 'lucide-react';
import { fetchOrderByCode } from '../services/orderService';
import { saveActiveDineInOrder } from '../services/featureService';
import { isSupabaseConfigured } from '../services/supabase';
import { DEFAULT_RESTAURANT_SLUG, formatPKR } from '../lib/format';
import { useToast } from '../context/ToastContext';
import { CallWaiterButton } from '../components/customer/CallWaiterButton';
import { DigitalInvoice } from '../components/customer/DigitalInvoice';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import type { PlaceOrderResponse, PublicTrackedOrder } from '../types/database';

export function OrderConfirmationPage() {
  const { trackingCode } = useParams<{ trackingCode: string }>();
  const location = useLocation();
  const { showToast } = useToast();
  const stateConf = (location.state as { confirmation?: PlaceOrderResponse } | null)?.confirmation;

  const [order, setOrder] = useState<PublicTrackedOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!trackingCode) {
        setLoading(false);
        return;
      }
      try {
        const fetched = await fetchOrderByCode(trackingCode);
        if (active && fetched) {
          setOrder(fetched);
          if (fetched.order_type === 'dine_in' && fetched.table_code_snapshot) {
            saveActiveDineInOrder({
              orderId: fetched.id,
              orderNumber: fetched.order_number,
              trackingCode: fetched.tracking_code,
              tableCode: fetched.table_code_snapshot,
            });
          }
        }
      } catch {
        // Fallback summary from router state remains visible
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [trackingCode]);

  const codeToShow = order?.tracking_code || trackingCode || stateConf?.tracking_code || '';
  const orderNumber = order?.order_number || stateConf?.order_number || '';
  const isOnlinePending =
    (order?.payment_status || stateConf?.payment_status) === 'pending_verification';

  const handleCopyCode = async () => {
    if (!codeToShow) return;
    try {
      await navigator.clipboard.writeText(codeToShow);
      setCopied(true);
      showToast('Tracking code copied', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast('Unable to copy automatically.', 'error');
    }
  };

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen bg-[#F3F8F1]/60 px-4 py-10">
        <SupabaseNotice
          title="Order lookup unavailable"
          description="Database-backed ordering and digital receipts are disabled until VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured."
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F3F8F1]/60 px-4 py-10 text-[#252A25] sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6">
        {/* Confirmation Banner */}
        <div className="print:hidden rounded-2xl border border-[#C8DFC6] bg-[#FFFFFF] p-6 text-center shadow-sm sm:p-8">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E6F4E7] text-[#244B32]">
            <CheckCircle2 className="h-7 w-7 text-[#548B55]" />
          </div>
          <h1 className="font-heading text-2xl font-semibold text-[#252A25] sm:text-3xl">
            Thank you for your order
          </h1>
          <p className="mt-2 text-sm text-[#5C635C]">
            {orderNumber ? `Order ${orderNumber} has been received by the kitchen.` : 'Your order has been received.'}
          </p>

          {isOnlinePending && (
            <div className="mx-auto mt-4 inline-flex items-center gap-2 rounded-xl border border-[#F3DFB1] bg-[#FEF7E6] px-4 py-2 text-xs font-medium text-[#8A5A10]">
              <Clock className="h-4 w-4" />
              Payment screenshot / reference received — pending verification by our team.
            </div>
          )}

          {codeToShow && (
            <div className="mx-auto mt-5 flex max-w-md items-center justify-between gap-3 rounded-xl border border-[#E5EDE3] bg-[#F3F8F1] px-4 py-3">
              <div className="text-left">
                <p className="text-[11px] font-medium uppercase tracking-wider text-[#747B74]">
                  Tracking Code
                </p>
                <p className="font-heading text-base font-semibold tabular-nums text-[#244B32]">
                  {codeToShow}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D5E6D2] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#244B32] transition hover:bg-[#E9F2E5]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#548B55]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={`/track?code=${encodeURIComponent(codeToShow)}`}
              className="btn-accent inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium"
            >
              Track Order Live
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to={
                order?.order_type === 'dine_in' && order.table_code_snapshot
                  ? `/menu/${DEFAULT_RESTAURANT_SLUG}?table=${encodeURIComponent(order.table_code_snapshot)}`
                  : `/menu/${DEFAULT_RESTAURANT_SLUG}`
              }
              className="inline-flex items-center gap-2 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-5 py-2.5 text-sm font-medium text-[#252A25] transition hover:bg-[#F3F8F1]"
            >
              <UtensilsCrossed className="h-4 w-4 text-[#548B55]" />
              Back to Menu
            </Link>
          </div>
        </div>

        {/* Prominent Call Waiter banner for Dine-In Orders (Hidden for Takeaway) */}
        {order?.order_type === 'dine_in' &&
          order.table_code_snapshot &&
          order.waiter_calls_enabled !== false &&
          order.status !== 'completed' &&
          order.status !== 'cancelled' && (
            <div className="print:hidden">
              <CallWaiterButton
                tableCode={order.table_code_snapshot}
                orderId={order.id}
                orderNumber={order.order_number}
                trackingCode={order.tracking_code}
                variant="banner"
              />
            </div>
          )}

        {/* Full Printable Digital Invoice */}
        {loading ? (
          <div className="flex items-center justify-center rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-12 text-sm text-[#747B74]">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#548B55]" />
            Generating your digital bill...
          </div>
        ) : order ? (
          <DigitalInvoice order={order} />
        ) : stateConf ? (
          <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#747B74]">Order Number</span>
              <span className="font-semibold text-[#252A25]">{stateConf.order_number}</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-sm">
              <span className="text-[#747B74]">Total Payable</span>
              <span className="font-heading text-lg font-semibold tabular-nums text-[#244B32]">
                {formatPKR(stateConf.total_amount)}
              </span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
