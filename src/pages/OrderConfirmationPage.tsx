import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, CheckCircle2, Copy, ArrowLeft, Compass } from 'lucide-react';
import { CustomerHeader } from '../components/customer/CustomerHeader';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import { useToast } from '../context/ToastContext';
import { fetchOrderByCode } from '../services/orderService';
import { getReadableError, isSupabaseConfigured } from '../services/supabase';
import {
  buildTrackingUrl,
  DEFAULT_RESTAURANT_SLUG,
  formatOrderDateTime,
  formatPKR,
} from '../lib/format';
import type { PublicTrackedOrder } from '../types/database';

export function OrderConfirmationPage() {
  const [searchParams] = useSearchParams();
  const code = searchParams.get('code')?.trim() || '';
  const { showToast } = useToast();

  const [order, setOrder] = useState<PublicTrackedOrder | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured && Boolean(code));
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured || !code) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchOrderByCode(code)
      .then((data) => {
        if (cancelled) return;
        if (!data) {
          setError('We could not find an order matching this confirmation code.');
        } else {
          setOrder(data);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(getReadableError(err, 'Unable to load order confirmation.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [code]);

  const trackingUrl = order ? buildTrackingUrl(order.tracking_code) : buildTrackingUrl(code);
  const backToMenuUrl = order?.table_code_snapshot
    ? `/menu/${DEFAULT_RESTAURANT_SLUG}?table=${encodeURIComponent(order.table_code_snapshot)}`
    : `/menu/${DEFAULT_RESTAURANT_SLUG}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(trackingUrl);
      setCopied(true);
      showToast('Tracking link copied.');
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      showToast('Could not copy automatically. Please copy the URL from the address bar.', 'info');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] pb-16">
      <CustomerHeader
        restaurantName={order?.restaurant_name || 'Karachi Foods'}
        showCartButton={false}
      />

      <main className="mx-auto max-w-2xl px-4 pt-8 sm:px-6 sm:pt-12">
        {!isSupabaseConfigured ? (
          <SupabaseNotice audience="customer" />
        ) : !code ? (
          <div className="rounded-2xl border border-[#E6DDD1] bg-white p-8 text-center">
            <h1 className="font-display text-2xl font-semibold text-[#2C1C14]">
              Missing order code
            </h1>
            <p className="mt-2 text-sm text-[#6B584C]">
              Return to the menu to place an order or open your tracking link.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
                className="inline-flex min-h-[44px] items-center rounded-xl bg-[#79523D] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#664432]"
              >
                Back to Menu
              </Link>
              <Link
                to="/track"
                className="inline-flex min-h-[44px] items-center rounded-xl border border-[#E6DDD1] bg-white px-5 py-2.5 text-sm font-medium text-[#2C1C14] hover:bg-[#F3EDE3]"
              >
                Track Your Order
              </Link>
            </div>
          </div>
        ) : loading ? (
          <div className="space-y-4 rounded-2xl border border-[#E6DDD1] bg-white p-8">
            <div className="mx-auto h-14 w-14 animate-pulse rounded-full bg-[#EFE6DB]" />
            <div className="mx-auto h-7 w-48 animate-pulse rounded bg-[#EFE6DB]" />
            <div className="mx-auto h-4 w-64 animate-pulse rounded bg-[#F3EDE3]" />
            <div className="mt-6 space-y-3 pt-4">
              <div className="h-5 w-full animate-pulse rounded bg-[#F3EDE3]" />
              <div className="h-5 w-5/6 animate-pulse rounded bg-[#F3EDE3]" />
            </div>
          </div>
        ) : error || !order ? (
          <div className="rounded-2xl border border-[#EBCACA] bg-[#FDF2F2] p-8 text-center">
            <h1 className="font-display text-2xl font-semibold text-[#7F1D1D]">
              Order not found
            </h1>
            <p className="mt-2 text-sm text-[#9B2C2C]">{error}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                to="/track"
                className="inline-flex min-h-[44px] items-center rounded-xl bg-[#79523D] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#664432]"
              >
                Track Another Order
              </Link>
              <Link
                to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-[#E6DDD1] bg-white px-5 py-2.5 text-sm font-medium text-[#2C1C14] hover:bg-[#F3EDE3]"
              >
                Back to Menu
              </Link>
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-3xl border border-[#E6DDD1] bg-white shadow-sm">
            {/* Clean Confirmation Header */}
            <div className="border-b border-[#E6DDD1] bg-[#FAF7F2] px-6 py-8 text-center sm:px-8">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#EAF5EF] text-[#1B5E40]">
                <CheckCircle2 className="h-8 w-8 stroke-[1.75]" />
              </div>
              <h1 className="mt-4 font-display text-3xl font-semibold text-[#2C1C14]">
                Order Placed!
              </h1>
              <p className="mt-1.5 text-sm text-[#6B584C]">
                Your order has been received successfully.
              </p>

              <div className="mt-5 inline-flex flex-col items-center gap-1 rounded-2xl border border-[#E6DDD1] bg-white px-6 py-3">
                <span className="text-xs font-medium text-[#6B584C]">Order Number</span>
                <span className="font-mono text-2xl font-semibold tracking-tight text-[#79523D] tabular-nums">
                  {order.order_number}
                </span>
              </div>
            </div>

            {/* Order Metadata */}
            <div className="px-6 py-6 sm:px-8">
              <dl className="grid grid-cols-1 gap-4 border-b border-[#E6DDD1] pb-5 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-[#6B584C]">Restaurant</dt>
                  <dd className="mt-0.5 font-medium text-[#2C1C14]">{order.restaurant_name}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B584C]">Date & Time</dt>
                  <dd className="mt-0.5 font-medium text-[#2C1C14] tabular-nums">
                    {formatOrderDateTime(order.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B584C]">Order Type</dt>
                  <dd className="mt-0.5 font-medium text-[#2C1C14]">
                    {order.order_type === 'dine_in' ? 'Dine In' : 'Takeaway'}
                    {order.table_code_snapshot ? ` · Table ${order.table_code_snapshot}` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#6B584C]">Payment Method</dt>
                  <dd className="mt-0.5 font-medium text-[#2C1C14] capitalize">
                    {order.payment_method}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-[#6B584C]">Tracking Code</dt>
                  <dd className="mt-0.5 font-mono text-sm font-medium text-[#2C1C14] break-all">
                    {order.tracking_code}
                  </dd>
                </div>
              </dl>

              {/* Ordered Items */}
              <div className="mt-5">
                <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
                  Ordered Items
                </h2>
                <ul className="mt-3 divide-y divide-[#F3EDE3]">
                  {order.items.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-[#2C1C14]">
                          <span className="tabular-nums text-[#79523D]">{item.quantity}×</span>{' '}
                          {item.item_name_snapshot}
                        </p>
                        {(item.selected_options_json || []).length > 0 && (
                          <p className="mt-0.5 text-xs text-[#6B584C]">
                            {item.selected_options_json.map((o) => o.label).join(' · ')}
                          </p>
                        )}
                        {item.special_instructions && (
                          <p className="mt-0.5 text-xs italic text-[#6B584C]">
                            “{item.special_instructions}”
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-medium text-[#2C1C14] tabular-nums">
                        {formatPKR(item.line_total)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Totals */}
              <div className="mt-4 space-y-1.5 border-t border-[#E6DDD1] pt-4 text-sm">
                <div className="flex justify-between text-[#6B584C]">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatPKR(order.subtotal)}</span>
                </div>
                {order.tax_amount > 0 && (
                  <div className="flex justify-between text-[#6B584C]">
                    <span>Tax</span>
                    <span className="tabular-nums">{formatPKR(order.tax_amount)}</span>
                  </div>
                )}
                {order.service_charge_amount > 0 && (
                  <div className="flex justify-between text-[#6B584C]">
                    <span>Service Charge</span>
                    <span className="tabular-nums">{formatPKR(order.service_charge_amount)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-[#E6DDD1] pt-2.5 text-base font-semibold text-[#2C1C14]">
                  <span>Total Amount</span>
                  <span className="tabular-nums">{formatPKR(order.total_amount)}</span>
                </div>
              </div>

              {/* Primary Actions */}
              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <Link
                  to={`/track?code=${encodeURIComponent(order.tracking_code)}`}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#79523D] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#664432] whitespace-nowrap"
                >
                  <Compass className="h-4 w-4" />
                  Track Your Order
                </Link>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#E6DDD1] bg-white px-5 py-3 text-sm font-medium text-[#2C1C14] transition-colors hover:bg-[#F3EDE3] whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4 text-[#1B5E40]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      Copy Tracking Link
                    </>
                  )}
                </button>
              </div>

              <div className="mt-4 text-center">
                <Link
                  to={backToMenuUrl}
                  className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[#6B584C] transition-colors hover:text-[#2C1C14]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to Menu
                </Link>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
