import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import { CustomerHeader } from '../components/customer/CustomerHeader';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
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

  // Realtime broadcast subscription + reliable polling fallback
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
    <div className="min-h-screen bg-[#FAF7F2] pb-16">
      <CustomerHeader
        restaurantName={order?.restaurant_name || 'Karachi Foods'}
        showCartButton={false}
      />

      <main className="mx-auto max-w-2xl px-4 pt-8 sm:px-6 sm:pt-10">
        <div className="flex items-center justify-between gap-4">
          <Link
            to={backToMenuUrl}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[#6B584C] hover:text-[#2C1C14]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Menu
          </Link>
          {order && (
            <button
              type="button"
              onClick={handleTrackAnother}
              className="text-sm font-medium text-[#79523D] hover:underline whitespace-nowrap"
            >
              Track Another Order
            </button>
          )}
        </div>

        <h1 className="mt-4 font-display text-3xl font-semibold text-[#2C1C14]">
          Live Order Tracking
        </h1>
        <p className="mt-1 text-sm text-[#6B584C]">
          Enter your full tracking code from your confirmation screen or tracking link to check live kitchen progress.
        </p>

        {!isSupabaseConfigured ? (
          <div className="mt-6">
            <SupabaseNotice audience="customer" />
          </div>
        ) : (
          <>
            {/* Code Search Form */}
            <form onSubmit={handleLookupSubmit} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E7C70]" />
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="e.g. DF-1001-A9B2C3"
                  aria-label="Order tracking code"
                  className="min-h-[48px] w-full rounded-xl border border-[#E6DDD1] bg-white pl-10 pr-4 font-mono text-sm text-[#2C1C14] placeholder:font-sans placeholder:text-[#8E7C70] focus:border-[#79523D] focus:outline-none focus:ring-2 focus:ring-[#79523D]/15"
                />
              </div>
              <button
                type="submit"
                className="min-h-[48px] shrink-0 rounded-xl bg-[#79523D] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#664432] whitespace-nowrap"
              >
                Track Order
              </button>
            </form>

            {loading ? (
              <div className="mt-6 space-y-4 rounded-2xl border border-[#E6DDD1] bg-white p-6">
                <div className="h-6 w-40 animate-pulse rounded bg-[#EFE6DB]" />
                <div className="h-4 w-64 animate-pulse rounded bg-[#F3EDE3]" />
                <div className="space-y-4 pt-4">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <div className="h-8 w-8 animate-pulse rounded-full bg-[#EFE6DB]" />
                      <div className="h-4 w-44 animate-pulse rounded bg-[#F3EDE3]" />
                    </div>
                  ))}
                </div>
              </div>
            ) : error ? (
              <div className="mt-6 rounded-2xl border border-[#EBCACA] bg-[#FDF2F2] p-6 text-center">
                <p className="text-sm font-medium text-[#9B2C2C]">{error}</p>
              </div>
            ) : order ? (
              <div className="mt-6 overflow-hidden rounded-3xl border border-[#E6DDD1] bg-white shadow-sm">
                {/* Summary Header */}
                <div className="flex flex-col gap-4 border-b border-[#E6DDD1] bg-[#FAF7F2] px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs text-[#6B584C]">{order.restaurant_name}</p>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-2.5">
                      <h2 className="font-mono text-2xl font-semibold text-[#2C1C14] tabular-nums">
                        {order.order_number}
                      </h2>
                      <span
                        className={`text-sm font-semibold ${ORDER_STATUS_META[order.status].textClass}`}
                      >
                        {ORDER_STATUS_META[order.status].customerLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#6B584C]">
                      {order.order_type === 'dine_in' ? 'Dine In' : 'Takeaway'}
                      {order.table_code_snapshot ? ` · Table ${order.table_code_snapshot}` : ''}
                      {' · '}
                      <span className="tabular-nums">{formatOrderDateTime(order.created_at)}</span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void loadOrder(order.tracking_code, true)}
                    disabled={refreshing}
                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 self-start rounded-xl border border-[#E6DDD1] bg-white px-3.5 py-2 text-xs font-medium text-[#2C1C14] transition-colors hover:bg-[#F3EDE3] disabled:opacity-60 sm:self-center whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>

                {/* Progress Timeline or Cancelled State */}
                <div className="px-6 py-6 sm:px-8">
                  {order.status === 'cancelled' ? (
                    <div className="flex items-start gap-3 rounded-2xl border border-[#EBCACA] bg-[#FDF2F2] p-5">
                      <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-[#9B2C2C]" />
                      <div>
                        <h3 className="font-display text-lg font-semibold text-[#7F1D1D]">
                          Order Cancelled
                        </h3>
                        <p className="mt-1 text-sm text-[#9B2C2C]">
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
                                  index < currentStepIndex ? 'bg-[#79523D]' : 'bg-[#E6DDD1]'
                                }`}
                              />
                            )}
                            <span
                              className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold transition-colors ${
                                completed
                                  ? 'border-[#79523D] bg-[#79523D] text-white'
                                  : 'border-[#E6DDD1] bg-white text-[#8E7C70]'
                              }`}
                            >
                              {completed ? <Check className="h-4 w-4 stroke-[2.5]" /> : index + 1}
                            </span>
                            <div className="pt-0.5">
                              <p
                                className={`text-sm font-semibold ${
                                  completed ? 'text-[#2C1C14]' : 'text-[#8E7C70]'
                                }`}
                              >
                                {ORDER_STATUS_META[step].customerLabel}
                                {isCurrent && order.status !== 'completed' && (
                                  <span className="ml-2 text-xs font-normal text-[#79523D]">
                                    Current stage
                                  </span>
                                )}
                              </p>
                              <p className="mt-0.5 text-xs text-[#6B584C] tabular-nums">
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

                  {/* Order Items Summary */}
                  <div className="mt-8 border-t border-[#E6DDD1] pt-6">
                    <h3 className="font-display text-lg font-semibold text-[#2C1C14]">
                      Order Details
                    </h3>
                    <ul className="mt-3 divide-y divide-[#F3EDE3]">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-start justify-between gap-4 py-2.5 text-sm"
                        >
                          <div>
                            <span className="font-medium text-[#2C1C14]">
                              <span className="tabular-nums text-[#79523D]">{item.quantity}×</span>{' '}
                              {item.item_name_snapshot}
                            </span>
                            {(item.selected_options_json || []).length > 0 && (
                              <p className="text-xs text-[#6B584C]">
                                {item.selected_options_json.map((o) => o.label).join(' · ')}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 font-medium text-[#2C1C14] tabular-nums">
                            {formatPKR(item.line_total)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 flex items-center justify-between border-t border-[#E6DDD1] pt-3 text-base font-semibold text-[#2C1C14]">
                      <span>Total Amount ({order.payment_method})</span>
                      <span className="tabular-nums">{formatPKR(order.total_amount)}</span>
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
