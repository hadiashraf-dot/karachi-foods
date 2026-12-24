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
    <div className="min-h-screen bg-[#111112] pb-16 text-[#F5F0E8]">
      <CustomerHeader
        restaurantName={restaurantName}
        logoUrl={branding.logoUrl}
        showCartButton={false}
      />

      <main className="mx-auto max-w-2xl px-4 pt-8 sm:px-6 sm:pt-12">
        {!isSupabaseConfigured ? (
          <SupabaseNotice audience="customer" />
        ) : !code ? (
          <div className="rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] p-8 text-center">
            <h1 className="font-display text-2xl font-semibold text-[#F5F0E8]">
              Missing order code
            </h1>
            <p className="mt-2 text-sm text-[#AAA4A0]">
              Return to the menu to place an order or open your tracking link.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
                className="bg-accent inline-flex min-h-[44px] items-center rounded-lg px-5 py-2.5 text-sm font-semibold text-accent-ink"
              >
                Back to Menu
              </Link>
              <Link
                to="/track"
                className="inline-flex min-h-[44px] items-center rounded-lg border border-[#3F393D] bg-[#111112] px-5 py-2.5 text-sm font-medium text-[#F5F0E8] hover:bg-[#242225]"
              >
                Track Your Order
              </Link>
            </div>
          </div>
        ) : loading ? (
          <div className="space-y-4 rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] p-8">
            <div className="mx-auto h-14 w-14 animate-pulse rounded-full bg-[#242225]" />
            <div className="mx-auto h-7 w-48 animate-pulse rounded bg-[#2C292D]" />
            <div className="mx-auto h-4 w-64 animate-pulse rounded bg-[#242225]" />
          </div>
        ) : error || !order ? (
          <div className="rounded-xl border border-[#7A263A]/50 bg-[#1C1B1D] p-8 text-center">
            <h1 className="font-display text-2xl font-semibold text-[#F5F0E8]">
              Order not found
            </h1>
            <p className="mt-2 text-sm text-[#AAA4A0]">{error}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                to="/track"
                className="bg-accent inline-flex min-h-[44px] items-center rounded-lg px-5 py-2.5 text-sm font-semibold text-accent-ink"
              >
                Track Another Order
              </Link>
              <Link
                to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
                className="inline-flex min-h-[44px] items-center rounded-lg border border-[#3F393D] bg-[#111112] px-5 py-2.5 text-sm font-medium text-[#F5F0E8]"
              >
                Back to Menu
              </Link>
            </div>
          </div>
        ) : (
          <div className="print-card overflow-hidden rounded-xl border border-[#2D2A2E] bg-[#1C1B1D]">
            {/* Header */}
            <div className="border-b border-[#2D2A2E] bg-[#161517] px-6 py-9 text-center sm:px-8 print:bg-white">
              {branding.logoUrl && (
                <img
                  src={branding.logoUrl}
                  alt={restaurantName}
                  referrerPolicy="no-referrer"
                  className="mx-auto mb-3 h-12 w-12 rounded-lg border border-[#3F393D] object-cover"
                />
              )}
              <div className="no-print mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#C58B68]/40 bg-[#C58B68]/12 text-[#C58B68]">
                <CheckCircle2 className="h-6 w-6 stroke-[1.75]" />
              </div>
              <h1 className="mt-4 font-display text-3xl font-semibold text-[#F5F0E8] print:text-black">
                Order Received
              </h1>
              <p className="mt-1.5 text-sm text-[#AAA4A0] print:text-zinc-600">
                Thank you for dining with {restaurantName}.
              </p>

              <div className="mt-6 inline-flex flex-col items-center gap-1 rounded-lg border border-[#C58B68]/35 bg-[#111112] px-8 py-3.5 print:border-zinc-300 print:bg-zinc-50">
                <span className="text-xs font-medium text-[#AAA4A0] print:text-zinc-600">
                  Order Number
                </span>
                <span className="font-mono text-2xl font-semibold tracking-tight text-[#C58B68] tabular-nums print:text-black">
                  {order.order_number}
                </span>
              </div>
            </div>

            {/* Receipt Details */}
            <div className="px-6 py-6 sm:px-8">
              <dl className="grid grid-cols-1 gap-4 border-b border-[#2D2A2E] pb-5 text-sm sm:grid-cols-2 print:border-zinc-200">
                <div>
                  <dt className="text-xs text-[#7D7672] print:text-zinc-500">Restaurant</dt>
                  <dd className="mt-0.5 font-medium text-[#F5F0E8] print:text-black">
                    {order.restaurant_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#7D7672] print:text-zinc-500">Date &amp; Time</dt>
                  <dd className="mt-0.5 font-mono text-xs text-[#F5F0E8] tabular-nums print:text-black">
                    {formatOrderDateTime(order.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#7D7672] print:text-zinc-500">Order Type</dt>
                  <dd className="mt-0.5 font-medium text-[#F5F0E8] print:text-black">
                    {order.order_type === 'dine_in' ? 'Dine In' : 'Takeaway'}
                    {order.table_code_snapshot ? ` · Table ${order.table_code_snapshot}` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#7D7672] print:text-zinc-500">Payment Method</dt>
                  <dd className="mt-0.5 font-medium capitalize text-[#F5F0E8] print:text-black">
                    {order.payment_method}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-[#7D7672] print:text-zinc-500">
                    Private Tracking Code (keep this to check live kitchen status)
                  </dt>
                  <dd className="mt-1 break-all font-mono text-sm font-semibold text-[#C58B68] print:text-black">
                    {order.tracking_code}
                  </dd>
                </div>
              </dl>

              <div className="mt-5">
                <h2 className="font-display text-lg font-semibold text-[#F5F0E8] print:text-black">
                  Ordered Dishes
                </h2>
                <ul className="mt-3 divide-y divide-[#2D2A2E] print:divide-zinc-200">
                  {order.items.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-[#F5F0E8] print:text-black">
                          <span className="font-mono text-[#C58B68] tabular-nums print:text-black">
                            {item.quantity}×
                          </span>{' '}
                          {item.item_name_snapshot}
                        </p>
                        {(item.selected_options_json || []).length > 0 && (
                          <p className="mt-0.5 text-xs text-[#AAA4A0] print:text-zinc-600">
                            {item.selected_options_json.map((o) => o.label).join(' · ')}
                          </p>
                        )}
                        {item.special_instructions && (
                          <p className="mt-0.5 text-xs italic text-[#7D7672] print:text-zinc-500">
                            “{item.special_instructions}”
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-mono font-medium text-[#F5F0E8] tabular-nums print:text-black">
                        {formatPKR(item.line_total)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-4 space-y-1.5 border-t border-[#2D2A2E] pt-4 text-sm print:border-zinc-200">
                <div className="flex justify-between text-[#AAA4A0] print:text-zinc-600">
                  <span>Subtotal</span>
                  <span className="font-mono text-[#F5F0E8] tabular-nums print:text-black">
                    {formatPKR(order.subtotal)}
                  </span>
                </div>
                {order.tax_amount > 0 && (
                  <div className="flex justify-between text-[#AAA4A0] print:text-zinc-600">
                    <span>Tax</span>
                    <span className="font-mono text-[#F5F0E8] tabular-nums print:text-black">
                      {formatPKR(order.tax_amount)}
                    </span>
                  </div>
                )}
                {order.service_charge_amount > 0 && (
                  <div className="flex justify-between text-[#AAA4A0] print:text-zinc-600">
                    <span>Service Charge</span>
                    <span className="font-mono text-[#F5F0E8] tabular-nums print:text-black">
                      {formatPKR(order.service_charge_amount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-[#2D2A2E] pt-3 text-base font-semibold text-[#F5F0E8] print:border-zinc-200 print:text-black">
                  <span className="font-display text-lg">Total Amount</span>
                  <span className="font-mono text-[#C58B68] tabular-nums print:text-black">
                    {formatPKR(order.total_amount)}
                  </span>
                </div>
              </div>

              {(order.restaurant_address || order.restaurant_phone) && (
                <p className="mt-5 border-t border-[#2D2A2E] pt-4 text-center text-xs text-[#7D7672] print:border-zinc-200 print:text-zinc-500">
                  {[order.restaurant_address, order.restaurant_phone].filter(Boolean).join(' · ')}
                </p>
              )}

              <div className="no-print mt-6 flex flex-col gap-2.5 sm:flex-row">
                <Link
                  to={`/track?code=${encodeURIComponent(order.tracking_code)}`}
                  className="bg-accent inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold text-accent-ink transition-colors whitespace-nowrap"
                >
                  <Compass className="h-4 w-4" />
                  Track Order Live
                </Link>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[#3F393D] bg-[#111112] px-4 py-3 text-sm font-medium text-[#F5F0E8] transition-colors hover:bg-[#242225] whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4 text-[#C58B68]" />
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
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[#3F393D] bg-[#111112] px-4 py-3 text-sm font-medium text-[#F5F0E8] transition-colors hover:bg-[#242225] whitespace-nowrap"
                >
                  <Printer className="h-4 w-4" />
                  Print
                </button>
              </div>

              <div className="no-print mt-5 text-center">
                <Link
                  to={backToMenuUrl}
                  className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[#AAA4A0] transition-colors hover:text-[#F5F0E8]"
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
