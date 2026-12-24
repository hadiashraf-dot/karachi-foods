import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, RefreshCw, Search, XCircle } from 'lucide-react';
import { CustomerHeader } from '../components/customer/CustomerHeader';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import { useBranding } from '../context/BrandingContext';
import { fetchOrderByCode, subscribeToOrderTracking } from '../services/orderService';
import { getReadableError, isSupabaseConfigured } from '../services/supabase';
import {
  DEFAULT_RESTAURANT_SLUG,
  formatOrderDateTime,
  formatPKR,
  ORDER_STATUS_META,
  ORDER_TRACKING_STEPS,
} from '../lib/format';
import type { PublicTrackedOrder } from '../types/database';

const POLL_INTERVAL_MS = 6000;

export function TrackOrderPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { branding } = useBranding();
  const initialCode = searchParams.get('code')?.trim() || '';

  const [codeInput, setCodeInput] = useState(initialCode);
  const [order, setOrder] = useState<PublicTrackedOrder | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured && Boolean(initialCode));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOrder = useCallback(async (targetCode: string, silent = false) => {
    if (!isSupabaseConfigured || !targetCode.trim()) return;
    if (!silent) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    setError(null);

    try {
      const result = await fetchOrderByCode(targetCode);
      if (!result) {
        setOrder(null);
        setError(
          'No order found with that tracking code. Please enter the complete tracking code from your confirmation screen (e.g. DF-1001-A9B2C3).'
        );
      } else {
        setOrder(result);
      }
    } catch (err) {
      setError(getReadableError(err, 'Unable to fetch order status right now.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    setCodeInput(initialCode);
    if (initialCode && isSupabaseConfigured) {
      void loadOrder(initialCode, false);
    } else {
      setOrder(null);
      setError(null);
      setLoading(false);
    }
  }, [initialCode, loadOrder]);

  useEffect(() => {
    if (!isSupabaseConfigured || !order?.tracking_code) return;
    if (order.status === 'completed' || order.status === 'cancelled') return;

    const unsubscribe = subscribeToOrderTracking(order.tracking_code, () => {
      void loadOrder(order.tracking_code, true);
    });

    const interval = window.setInterval(() => {
      void loadOrder(order.tracking_code, true);
    }, POLL_INTERVAL_MS);

    return () => {
      unsubscribe();
      window.clearInterval(interval);
    };
  }, [order?.tracking_code, order?.status, loadOrder]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = codeInput.trim();
    if (!trimmed) return;
    if (/^DF-\d+$/i.test(trimmed)) {
      setOrder(null);
      setError(
        'For your privacy, please enter the full tracking code including the 6-character suffix (e.g. DF-1001-A9B2C3).'
      );
      return;
    }
    navigate(`/track?code=${encodeURIComponent(trimmed)}`);
  };

  const handleTrackAnother = () => {
    setCodeInput('');
    setOrder(null);
    setError(null);
    navigate('/track');
  };

  const currentStepIndex = order ? ORDER_TRACKING_STEPS.indexOf(order.status) : -1;
  const backToMenuUrl = order?.table_code_snapshot
    ? `/menu/${DEFAULT_RESTAURANT_SLUG}?table=${encodeURIComponent(order.table_code_snapshot)}`
    : `/menu/${DEFAULT_RESTAURANT_SLUG}`;

  const historyTimestampByStatus = new Map<string, string>();
  if (order) {
    for (const h of order.history) {
      historyTimestampByStatus.set(h.new_status, h.created_at);
    }
  }

  return (
    <div className="min-h-screen bg-[#111112] pb-16 text-[#F5F0E8]">
      <CustomerHeader
        restaurantName={order?.restaurant_name || branding.restaurantName}
        logoUrl={branding.logoUrl}
        showCartButton={false}
      />

      <main className="mx-auto max-w-2xl px-4 pt-8 sm:px-6 sm:pt-12">
        <div className="flex items-center justify-between gap-4">
          <Link
            to={backToMenuUrl}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[#AAA4A0] transition-colors hover:text-[#F5F0E8]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Menu
          </Link>
          {order && (
            <button
              type="button"
              onClick={handleTrackAnother}
              className="text-sm font-medium text-[#C58B68] hover:underline whitespace-nowrap"
            >
              Track Another Order
            </button>
          )}
        </div>

        <h1 className="mt-4 font-display text-3xl font-semibold tracking-tight text-[#F5F0E8] sm:text-4xl">
          Live Order Status
        </h1>
        <p className="mt-1.5 text-sm text-[#AAA4A0]">
          Enter your full private tracking code to follow your dishes from our kitchen to your table.
        </p>

        {!isSupabaseConfigured ? (
          <div className="mt-6">
            <SupabaseNotice audience="customer" />
          </div>
        ) : (
          <>
            <form onSubmit={handleLookupSubmit} className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7D7672]" />
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="e.g. DF-1001-A9B2C3"
                  aria-label="Order tracking code"
                  className="ring-accent min-h-[48px] w-full rounded-lg border border-[#2D2A2E] bg-[#1C1B1D] pl-10 pr-4 font-mono text-sm text-[#F5F0E8] placeholder:font-sans placeholder:text-[#7D7672] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="bg-accent min-h-[48px] shrink-0 rounded-lg px-6 py-3 text-sm font-semibold text-accent-ink transition-colors whitespace-nowrap"
              >
                Track Order
              </button>
            </form>

            {loading ? (
              <div className="mt-6 space-y-4 rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] p-6">
                <div className="h-6 w-40 animate-pulse rounded bg-[#2C292D]" />
                <div className="h-4 w-64 animate-pulse rounded bg-[#242225]" />
              </div>
            ) : error ? (
              <div className="mt-6 rounded-xl border border-[#7A263A]/50 bg-[#1C1B1D] p-6 text-center">
                <p className="text-sm font-medium text-rose-200">{error}</p>
              </div>
            ) : order ? (
              <div className="mt-7 overflow-hidden rounded-xl border border-[#2D2A2E] bg-[#1C1B1D]">
                <div className="flex flex-col gap-4 border-b border-[#2D2A2E] bg-[#161517] px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs text-[#7D7672]">{order.restaurant_name}</p>
                    <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
                      <h2 className="font-mono text-2xl font-semibold text-[#C58B68] tabular-nums">
                        {order.order_number}
                      </h2>
                      <span
                        className={`text-sm font-medium ${ORDER_STATUS_META[order.status].textClass}`}
                      >
                        {ORDER_STATUS_META[order.status].customerLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#AAA4A0]">
                      {order.order_type === 'dine_in' ? 'Dine In' : 'Takeaway'}
                      {order.table_code_snapshot ? ` · Table ${order.table_code_snapshot}` : ''}
                      {' · '}
                      <span className="font-mono tabular-nums">{formatOrderDateTime(order.created_at)}</span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void loadOrder(order.tracking_code, true)}
                    disabled={refreshing}
                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 self-start rounded-lg border border-[#3F393D] bg-[#111112] px-3.5 py-2 text-xs font-medium text-[#F5F0E8] transition-colors hover:bg-[#242225] disabled:opacity-60 sm:self-center whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>

                <div className="px-6 py-6 sm:px-8">
                  {order.status === 'cancelled' ? (
                    <div className="flex items-start gap-3 rounded-lg border border-[#7A263A]/60 bg-[#7A263A]/15 p-5">
                      <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-rose-300" />
                      <div>
                        <h3 className="font-display text-lg font-semibold text-[#F5F0E8]">
                          Order Cancelled
                        </h3>
                        <p className="mt-1 text-sm text-[#AAA4A0]">
                          This order has been cancelled. Please speak with restaurant staff if you have questions.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <ol className="relative space-y-5" aria-label="Order progress timeline">
                      {ORDER_TRACKING_STEPS.map((step, index) => {
                        const completed = index <= currentStepIndex;
                        const isCurrent = index === currentStepIndex;
                        const stepTime = historyTimestampByStatus.get(step);
                        const isLast = index === ORDER_TRACKING_STEPS.length - 1;

                        return (
                          <li key={step} className="relative flex items-start gap-4">
                            {!isLast && (
                              <span
                                aria-hidden="true"
                                className={`absolute left-[15px] top-8 h-[calc(100%+4px)] w-[2px] ${
                                  index < currentStepIndex ? 'bg-[#7A263A]' : 'bg-[#2D2A2E]'
                                }`}
                              />
                            )}
                            <span
                              className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-semibold transition-colors ${
                                completed
                                  ? 'border-[#C58B68]/60 bg-[#7A263A] text-[#F5F0E8]'
                                  : 'border-[#3F393D] bg-[#111112] text-[#7D7672]'
                              }`}
                            >
                              {completed ? <Check className="h-4 w-4 stroke-[2.25]" /> : index + 1}
                            </span>
                            <div className="pt-0.5">
                              <p
                                className={`text-sm font-semibold ${
                                  completed ? 'text-[#F5F0E8]' : 'text-[#7D7672]'
                                }`}
                              >
                                {ORDER_STATUS_META[step].customerLabel}
                                {isCurrent && order.status !== 'completed' && (
                                  <span className="ml-2 text-xs font-medium text-[#C58B68]">
                                    In progress
                                  </span>
                                )}
                              </p>
                              <p className="mt-0.5 font-mono text-xs text-[#AAA4A0] tabular-nums">
                                {stepTime
                                  ? formatOrderDateTime(stepTime)
                                  : completed
                                    ? 'Completed'
                                    : 'Pending'}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}

                  <div className="mt-8 border-t border-[#2D2A2E] pt-6">
                    <h3 className="font-display text-lg font-semibold text-[#F5F0E8]">
                      Order Details
                    </h3>
                    <ul className="mt-3 divide-y divide-[#2D2A2E]">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-start justify-between gap-4 py-2.5 text-sm"
                        >
                          <div>
                            <span className="font-medium text-[#F5F0E8]">
                              <span className="font-mono text-[#C58B68] tabular-nums">{item.quantity}×</span>{' '}
                              {item.item_name_snapshot}
                            </span>
                            {(item.selected_options_json || []).length > 0 && (
                              <p className="text-xs text-[#AAA4A0]">
                                {item.selected_options_json.map((o) => o.label).join(' · ')}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 font-mono font-medium text-[#F5F0E8] tabular-nums">
                            {formatPKR(item.line_total)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 flex items-center justify-between border-t border-[#2D2A2E] pt-3 text-base font-semibold text-[#F5F0E8]">
                      <span className="font-display text-lg capitalize">Total ({order.payment_method})</span>
                      <span className="font-mono text-[#C58B68] tabular-nums">{formatPKR(order.total_amount)}</span>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
