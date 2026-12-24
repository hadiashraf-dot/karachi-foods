import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, CheckCircle2, Copy, ArrowLeft, Compass, Printer } from 'lucide-react';
import { CustomerHeader } from '../components/customer/CustomerHeader';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import { useBranding } from '../context/BrandingContext';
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
  const { branding } = useBranding();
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

  const restaurantName = order?.restaurant_name || branding.restaurantName;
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
    <div className="min-h-screen bg-[#0B0B0D] pb-16 text-[#F5F5F4]">
      <CustomerHeader
        restaurantName={restaurantName}
        logoUrl={branding.logoUrl}
        showCartButton={false}
      />

      <main className="mx-auto max-w-2xl px-4 pt-8 sm:px-6 sm:pt-12">
        {!isSupabaseConfigured ? (
          <SupabaseNotice audience="customer" />
        ) : !code ? (
          <div className="rounded-2xl border border-[#27272E] bg-[#141417] p-8 text-center">
            <h1 className="font-display text-2xl font-bold text-[#F5F5F4]">
              Missing order code
            </h1>
            <p className="mt-2 text-sm text-[#A1A1AA]">
              Return to the menu to place an order or open your tracking link.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
                className="inline-flex min-h-[44px] items-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink"
              >
                Back to Menu
              </Link>
              <Link
                to="/track"
                className="inline-flex min-h-[44px] items-center rounded-xl border border-[#35353E] bg-[#1C1C21] px-5 py-2.5 text-sm font-medium text-[#F5F5F4] hover:bg-[#222228]"
              >
                Track Your Order
              </Link>
            </div>
          </div>
        ) : loading ? (
          <div className="space-y-4 rounded-2xl border border-[#27272E] bg-[#141417] p-8">
            <div className="mx-auto h-14 w-14 animate-pulse rounded-full bg-[#1C1C21]" />
            <div className="mx-auto h-7 w-48 animate-pulse rounded bg-[#222228]" />
            <div className="mx-auto h-4 w-64 animate-pulse rounded bg-[#1C1C21]" />
            <div className="mt-6 space-y-3 pt-4">
              <div className="h-5 w-full animate-pulse rounded bg-[#1C1C21]" />
              <div className="h-5 w-5/6 animate-pulse rounded bg-[#1C1C21]" />
            </div>
          </div>
        ) : error || !order ? (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-8 text-center">
            <h1 className="font-display text-2xl font-bold text-rose-200">
              Order not found
            </h1>
            <p className="mt-2 text-sm text-rose-200/80">{error}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                to="/track"
                className="inline-flex min-h-[44px] items-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink"
              >
                Track Another Order
              </Link>
              <Link
                to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-[#35353E] bg-[#141417] px-5 py-2.5 text-sm font-medium text-[#F5F5F4]"
              >
                Back to Menu
              </Link>
            </div>
          </div>
        ) : (
          <div className="print-card overflow-hidden rounded-3xl border border-[#27272E] bg-[#141417]">
            {/* Confirmation Header */}
            <div className="border-b border-[#27272E] bg-[#111114] px-6 py-8 text-center sm:px-8 print:bg-white">
              {branding.logoUrl ? (
                <img
                  src={branding.logoUrl}
                  alt={restaurantName}
                  referrerPolicy="no-referrer"
                  className="mx-auto mb-3 h-12 w-12 rounded-xl border border-[#27272E] object-cover"
                />
              ) : null}
              <div className="no-print mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
                <CheckCircle2 className="h-7 w-7 stroke-[1.75]" />
              </div>
              <h1 className="mt-3 font-display text-3xl font-bold text-[#F5F5F4] print:text-black">
                Order Placed
              </h1>
              <p className="mt-1 text-sm text-[#A1A1AA] print:text-zinc-600">
                Thank you for ordering from {restaurantName}.
              </p>

              <div className="mt-5 inline-flex flex-col items-center gap-1 rounded-2xl border border-accent-soft bg-accent-soft px-7 py-3 print:border-zinc-300 print:bg-zinc-50">
                <span className="text-[11px] font-semibold tracking-wider text-[#A1A1AA] uppercase print:text-zinc-600">
                  Order Number
                </span>
                <span className="font-mono text-2xl font-bold tracking-tight text-accent tabular-nums print:text-black">
                  {order.order_number}
                </span>
              </div>
            </div>

            {/* Order Metadata */}
            <div className="px-6 py-6 sm:px-8">
              <dl className="grid grid-cols-1 gap-4 border-b border-[#27272E] pb-5 text-sm sm:grid-cols-2 print:border-zinc-200">
                <div>
                  <dt className="text-xs text-[#71717A] print:text-zinc-500">Restaurant</dt>
                  <dd className="mt-0.5 font-medium text-[#F5F5F4] print:text-black">
                    {order.restaurant_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#71717A] print:text-zinc-500">Date & Time</dt>
                  <dd className="mt-0.5 font-medium text-[#F5F5F4] tabular-nums print:text-black">
                    {formatOrderDateTime(order.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#71717A] print:text-zinc-500">Order Type</dt>
                  <dd className="mt-0.5 font-medium text-[#F5F5F4] print:text-black">
                    {order.order_type === 'dine_in' ? 'Dine In' : 'Takeaway'}
                    {order.table_code_snapshot ? ` · Table ${order.table_code_snapshot}` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#71717A] print:text-zinc-500">Payment Method</dt>
                  <dd className="mt-0.5 font-medium capitalize text-[#F5F5F4] print:text-black">
                    {order.payment_method}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-[#71717A] print:text-zinc-500">
                    Private Tracking Code (keep this to check live status)
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-sm font-semibold text-accent print:text-black">
                    {order.tracking_code}
                  </dd>
                </div>
              </dl>

              {/* Ordered Items */}
              <div className="mt-5">
                <h2 className="font-display text-base font-bold text-[#F5F5F4] print:text-black">
                  Ordered Items
                </h2>
                <ul className="mt-3 divide-y divide-[#27272E] print:divide-zinc-200">
                  {order.items.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-[#F5F5F4] print:text-black">
                          <span className="tabular-nums text-accent print:text-black">
                            {item.quantity}×
                          </span>{' '}
                          {item.item_name_snapshot}
                        </p>
                        {(item.selected_options_json || []).length > 0 && (
                          <p className="mt-0.5 text-xs text-[#A1A1AA] print:text-zinc-600">
                            {item.selected_options_json.map((o) => o.label).join(' · ')}
                          </p>
                        )}
                        {item.special_instructions && (
                          <p className="mt-0.5 text-xs italic text-[#71717A] print:text-zinc-500">
                            “{item.special_instructions}”
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-medium text-[#F5F5F4] tabular-nums print:text-black">
                        {formatPKR(item.line_total)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Totals */}
              <div className="mt-4 space-y-1.5 border-t border-[#27272E] pt-4 text-sm print:border-zinc-200">
                <div className="flex justify-between text-[#A1A1AA] print:text-zinc-600">
                  <span>Subtotal</span>
                  <span className="tabular-nums text-[#F5F5F4] print:text-black">
                    {formatPKR(order.subtotal)}
                  </span>
                </div>
                {order.tax_amount > 0 && (
                  <div className="flex justify-between text-[#A1A1AA] print:text-zinc-600">
                    <span>Tax</span>
                    <span className="tabular-nums text-[#F5F5F4] print:text-black">
                      {formatPKR(order.tax_amount)}
                    </span>
                  </div>
                )}
                {order.service_charge_amount > 0 && (
                  <div className="flex justify-between text-[#A1A1AA] print:text-zinc-600">
                    <span>Service Charge</span>
                    <span className="tabular-nums text-[#F5F5F4] print:text-black">
                      {formatPKR(order.service_charge_amount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-[#27272E] pt-2.5 text-base font-bold text-[#F5F5F4] print:border-zinc-200 print:text-black">
                  <span>Total Amount</span>
                  <span className="tabular-nums text-accent print:text-black">
                    {formatPKR(order.total_amount)}
                  </span>
                </div>
              </div>

              {/* Receipt Footer Info */}
              {(order.restaurant_address || order.restaurant_phone) && (
                <p className="mt-5 border-t border-[#27272E] pt-4 text-center text-xs text-[#71717A] print:border-zinc-200 print:text-zinc-500">
                  {[order.restaurant_address, order.restaurant_phone].filter(Boolean).join(' · ')}
                </p>
              )}

              {/* Primary Actions */}
              <div className="no-print mt-6 flex flex-col gap-2.5 sm:flex-row">
                <Link
                  to={`/track?code=${encodeURIComponent(order.tracking_code)}`}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-bold text-accent-ink transition-colors whitespace-nowrap"
                >
                  <Compass className="h-4 w-4" />
                  Track Order Live
                </Link>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#35353E] bg-[#1C1C21] px-4 py-3 text-sm font-medium text-[#F5F5F4] transition-colors hover:bg-[#222228] whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      Copy Link
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#35353E] bg-[#1C1C21] px-4 py-3 text-sm font-medium text-[#F5F5F4] transition-colors hover:bg-[#222228] whitespace-nowrap"
                >
                  <Printer className="h-4 w-4" />
                  Print
                </button>
              </div>

              <div className="no-print mt-4 text-center">
                <Link
                  to={backToMenuUrl}
                  className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[#A1A1AA] transition-colors hover:text-[#F5F5F4]"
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
