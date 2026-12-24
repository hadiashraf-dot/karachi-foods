import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  AlertCircle,
  Banknote,
  KeyRound,
  ShieldCheck,
  ShoppingBag,
  UtensilsCrossed,
} from 'lucide-react';
import { CustomerHeader } from '../components/customer/CustomerHeader';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import { useBranding } from '../context/BrandingContext';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { fetchPublicSettings } from '../services/menuService';
import {
  getClientFingerprint,
  recordOrderMarketingConsent,
  submitCustomerOrder,
} from '../services/orderService';
import { getReadableError, isSupabaseConfigured } from '../services/supabase';
import { DEFAULT_RESTAURANT_SLUG, formatPKR } from '../lib/format';
import {
  generateIdempotencyKey,
  isValidPakistaniPhone,
  normalizePakistaniPhone,
} from '../lib/validation';
import type { OrderType, RestaurantSettings } from '../types/database';

const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || '';

interface TurnstileWindow extends Window {
  turnstile?: {
    render: (container: HTMLElement, options: Record<string, unknown>) => string;
    reset: (widgetId: string) => void;
    remove: (widgetId: string) => void;
  };
}

export function CheckoutPage() {
  const navigate = useNavigate();
  const { items, subtotal, tableCode, clearCart } = useCart();
  const { branding, applySettings } = useBranding();
  const { showToast } = useToast();

  const [settings, setSettings] = useState<RestaurantSettings | null>(null);
  const [loadingSettings, setLoadingSettings] = useState<boolean>(isSupabaseConfigured);
  const [orderType, setOrderType] = useState<OrderType>(tableCode ? 'dine_in' : 'takeaway');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [tablePin, setTablePin] = useState('');
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const inFlightRef = useRef<boolean>(false);
  const mountedAtRef = useRef<number>(Date.now());
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoadingSettings(false);
      return;
    }
    let active = true;
    fetchPublicSettings(DEFAULT_RESTAURANT_SLUG)
      .then((data) => {
        if (!active) return;
        setSettings(data);
        applySettings(data);
        if (orderType === 'dine_in' && !data.dine_in_enabled && data.takeaway_enabled) {
          setOrderType('takeaway');
        } else if (orderType === 'takeaway' && !data.takeaway_enabled && data.dine_in_enabled) {
          setOrderType('dine_in');
        }
      })
      .catch(() => {
        // Handled cleanly on submit
      })
      .finally(() => {
        if (active) setLoadingSettings(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Optional real Cloudflare Turnstile integration when VITE_TURNSTILE_SITE_KEY is configured
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || items.length === 0 || !turnstileContainerRef.current) return;

    const win = window as TurnstileWindow;
    const renderWidget = () => {
      if (!win.turnstile || !turnstileContainerRef.current) return;
      if (turnstileWidgetIdRef.current) {
        try {
          win.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // Ignore cleanup errors
        }
      }
      turnstileWidgetIdRef.current = win.turnstile.render(turnstileContainerRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        theme: 'dark',
        callback: (token: string) => setCaptchaToken(token),
        'expired-callback': () => setCaptchaToken(''),
        'error-callback': () => setCaptchaToken(''),
      });
    };

    if (win.turnstile) {
      renderWidget();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>('script[data-turnstile="true"]');
      if (existingScript) {
        existingScript.addEventListener('load', renderWidget);
        return () => existingScript.removeEventListener('load', renderWidget);
      }
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.turnstile = 'true';
      script.addEventListener('load', renderWidget);
      document.head.appendChild(script);
    }

    return () => {
      if (turnstileWidgetIdRef.current && win.turnstile) {
        try {
          win.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // Ignore cleanup errors
        }
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [items.length]);

  const taxPercent = Number(settings?.tax_percent) || 0;
  const servicePercent = Number(settings?.service_charge_percent) || 0;
  const requireTablePin = Boolean(settings?.require_table_pin);

  const totals = useMemo(() => {
    const taxAmount = Math.round(subtotal * (taxPercent / 100));
    const serviceAmount = Math.round(subtotal * (servicePercent / 100));
    return {
      taxAmount,
      serviceAmount,
      grandTotal: subtotal + taxAmount + serviceAmount,
    };
  }, [subtotal, taxPercent, servicePercent]);

  const restaurantName = settings?.restaurant_name || branding.restaurantName;
  const backMenuUrl = tableCode
    ? `/menu/${DEFAULT_RESTAURANT_SLUG}?table=${encodeURIComponent(tableCode)}`
    : `/menu/${DEFAULT_RESTAURANT_SLUG}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || submitting) return;
    setErrorMessage(null);

    // Anti-bot honeypot & instant-submission guard
    if (honeypot.trim().length > 0) {
      setErrorMessage('Submission could not be verified. Please refresh and try again.');
      return;
    }
    if (Date.now() - mountedAtRef.current < 1500) {
      setErrorMessage('Please take a moment to review your order before submitting.');
      return;
    }

    if (!isSupabaseConfigured) {
      setErrorMessage('Database is not connected yet. Orders cannot be placed until Supabase is configured.');
      return;
    }
    if (items.length === 0) {
      setErrorMessage('Your cart is empty. Please add items from the menu.');
      return;
    }
    if (items.some((i) => !i.is_available)) {
      setErrorMessage('Please remove unavailable items from your cart before placing the order.');
      return;
    }
    if (settings && !settings.is_accepting_orders) {
      setErrorMessage('The restaurant is not accepting orders right now.');
      return;
    }
    if (orderType === 'dine_in' && !tableCode) {
      setErrorMessage('Please scan your table QR code to place a dine-in order, or choose Takeaway.');
      return;
    }
    if (orderType === 'dine_in' && requireTablePin && tablePin.trim().length < 4) {
      setErrorMessage('Please enter the dine-in table verification PIN provided by your server.');
      return;
    }
    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setErrorMessage('Please complete the security verification check before placing your order.');
      return;
    }

    const cleanName = customerName.trim();
    const cleanPhone = normalizePakistaniPhone(customerPhone);

    if (orderType === 'takeaway') {
      if (cleanName.length < 2) {
        setErrorMessage('Please enter your full name for takeaway orders.');
        return;
      }
      if (!isValidPakistaniPhone(cleanPhone)) {
        setErrorMessage('Please enter a valid Pakistani mobile number (format: 03XXXXXXXXX).');
        return;
      }
    } else if (cleanPhone && !isValidPakistaniPhone(cleanPhone)) {
      setErrorMessage('If providing a phone number, please use format 03XXXXXXXXX.');
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);

    try {
      const response = await submitCustomerOrder({
        restaurantSlug: DEFAULT_RESTAURANT_SLUG,
        orderType,
        tableCode: orderType === 'dine_in' ? tableCode : null,
        tablePin: orderType === 'dine_in' && requireTablePin ? tablePin.trim() : null,
        customerName: cleanName || 'Guest',
        customerPhone: cleanPhone || null,
        specialInstructions: specialInstructions.trim() || null,
        items,
        idempotencyKey: idempotencyKeyRef.current,
        clientFingerprint: getClientFingerprint(),
      });

      if (marketingOptIn && cleanPhone) {
        void recordOrderMarketingConsent(response.tracking_code, true);
      }

      clearCart();
      showToast(`Order ${response.order_number} placed successfully.`);
      navigate(`/order-confirmation?code=${encodeURIComponent(response.tracking_code)}`, {
        replace: true,
      });
    } catch (err) {
      setErrorMessage(getReadableError(err, 'Failed to place order. Please try again.'));
      // Reset Turnstile token if present
      const win = window as TurnstileWindow;
      if (turnstileWidgetIdRef.current && win.turnstile) {
        try {
          win.turnstile.reset(turnstileWidgetIdRef.current);
          setCaptchaToken('');
        } catch {
          // Ignore reset errors
        }
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0B0D] pb-16 text-[#F5F5F4]">
      <CustomerHeader
        restaurantName={restaurantName}
        logoUrl={settings?.logo_url ?? branding.logoUrl}
        showCartButton={false}
      />

      <main className="mx-auto max-w-4xl px-4 pt-6 sm:px-6 sm:pt-8">
        <Link
          to={backMenuUrl}
          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[#A1A1AA] transition-colors hover:text-[#F5F5F4]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Menu
        </Link>

        <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-[#F5F5F4]">
          Checkout
        </h1>
        <p className="mt-1 text-sm text-[#A1A1AA]">
          Confirm your order details. Payment is collected in cash.
        </p>

        {!isSupabaseConfigured ? (
          <div className="mt-6">
            <SupabaseNotice audience="customer" />
          </div>
        ) : items.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-[#27272E] bg-[#141417] p-10 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <ShoppingBag className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-xl font-bold text-[#F5F5F4]">
              Your cart is empty
            </h2>
            <p className="mt-1 text-sm text-[#A1A1AA]">
              Add dishes from the menu before checking out.
            </p>
            <Link
              to={backMenuUrl}
              className="mt-6 inline-flex min-h-[44px] items-center rounded-xl bg-accent px-6 py-2.5 text-sm font-semibold text-accent-ink"
            >
              Browse Menu
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Hidden anti-bot honeypot field */}
            <div aria-hidden="true" className="hidden">
              <label htmlFor="website_url">Website</label>
              <input
                id="website_url"
                name="website_url"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            {/* Left Form Column */}
            <div className="space-y-5 lg:col-span-7">
              {/* Order Type */}
              <section className="rounded-2xl border border-[#27272E] bg-[#141417] p-5 sm:p-6">
                <h2 className="font-display text-base font-bold text-[#F5F5F4]">Order Type</h2>
                <div className="mt-3.5 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={settings ? !settings.dine_in_enabled : false}
                    onClick={() => setOrderType('dine_in')}
                    className={`flex min-h-[58px] flex-col items-start justify-center rounded-xl border px-4 py-2.5 text-left transition-colors disabled:opacity-45 ${
                      orderType === 'dine_in'
                        ? 'border-accent bg-accent-soft text-[#F5F5F4]'
                        : 'border-[#27272E] bg-[#0B0B0D] text-[#A1A1AA] hover:border-[#35353E]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                      <UtensilsCrossed className="h-4 w-4 text-accent" />
                      Dine In
                    </span>
                    <span className="mt-0.5 text-xs text-[#A1A1AA]">
                      {tableCode ? `Table ${tableCode}` : 'Requires table QR'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={settings ? !settings.takeaway_enabled : false}
                    onClick={() => setOrderType('takeaway')}
                    className={`flex min-h-[58px] flex-col items-start justify-center rounded-xl border px-4 py-2.5 text-left transition-colors disabled:opacity-45 ${
                      orderType === 'takeaway'
                        ? 'border-accent bg-accent-soft text-[#F5F5F4]'
                        : 'border-[#27272E] bg-[#0B0B0D] text-[#A1A1AA] hover:border-[#35353E]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                      <ShoppingBag className="h-4 w-4 text-accent" />
                      Takeaway
                    </span>
                    <span className="mt-0.5 text-xs text-[#A1A1AA]">Pick up at counter</span>
                  </button>
                </div>

                {orderType === 'dine_in' && (
                  <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-[#27272E] bg-[#0B0B0D] px-4 py-3 text-sm">
                      {tableCode ? (
                        <p className="text-[#D4D4D8]">
                          Assigned to <span className="font-semibold text-accent">Table {tableCode}</span> from your QR scan.
                        </p>
                      ) : (
                        <p className="text-rose-300">
                          No table QR code detected. Scan the QR code on your table or select Takeaway.
                        </p>
                      )}
                    </div>

                    {requireTablePin && (
                      <div className="rounded-xl border border-accent-soft bg-[#0B0B0D] p-4">
                        <label
                          htmlFor="table-pin"
                          className="flex items-center gap-2 text-sm font-semibold text-[#F5F5F4]"
                        >
                          <KeyRound className="h-4 w-4 text-accent" />
                          Table Verification PIN *
                        </label>
                        <p className="mt-1 text-xs text-[#A1A1AA]">
                          Ask your server for today&apos;s dine-in PIN to confirm you are seated at the restaurant.
                        </p>
                        <input
                          id="table-pin"
                          type="text"
                          inputMode="text"
                          required
                          minLength={4}
                          maxLength={12}
                          autoComplete="one-time-code"
                          value={tablePin}
                          onChange={(e) => setTablePin(e.target.value)}
                          placeholder="Enter server PIN"
                          className="ring-accent mt-2.5 min-h-[44px] w-full rounded-xl border border-[#27272E] bg-[#141417] px-3.5 font-mono text-sm tracking-widest text-[#F5F5F4] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#71717A] focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Customer Details */}
              <section className="rounded-2xl border border-[#27272E] bg-[#141417] p-5 sm:p-6">
                <h2 className="font-display text-base font-bold text-[#F5F5F4]">
                  Customer Information
                </h2>

                <div className="mt-4 space-y-4">
                  <div>
                    <label
                      htmlFor="checkout-name"
                      className="block text-sm font-medium text-[#D4D4D8]"
                    >
                      Full Name {orderType === 'takeaway' ? '*' : '(optional)'}
                    </label>
                    <input
                      id="checkout-name"
                      type="text"
                      required={orderType === 'takeaway'}
                      maxLength={120}
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Hamza Siddiqui"
                      className="ring-accent mt-1.5 min-h-[46px] w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 text-sm text-[#F5F5F4] placeholder:text-[#71717A] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="checkout-phone"
                      className="block text-sm font-medium text-[#D4D4D8]"
                    >
                      Mobile Number {orderType === 'takeaway' ? '*' : '(optional)'}
                    </label>
                    <input
                      id="checkout-phone"
                      type="tel"
                      inputMode="numeric"
                      required={orderType === 'takeaway'}
                      maxLength={13}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="03XXXXXXXXX"
                      className="ring-accent mt-1.5 min-h-[46px] w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 text-sm text-[#F5F5F4] placeholder:text-[#71717A] tabular-nums focus:outline-none"
                    />
                    <p className="mt-1 text-xs text-[#71717A]">
                      Pakistani mobile format: 11 digits starting with 03 (e.g. 03001234567).
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="checkout-notes"
                      className="block text-sm font-medium text-[#D4D4D8]"
                    >
                      Order Instructions (optional)
                    </label>
                    <textarea
                      id="checkout-notes"
                      rows={3}
                      maxLength={500}
                      value={specialInstructions}
                      onChange={(e) => setSpecialInstructions(e.target.value)}
                      placeholder="Allergies, serving preference, extra cutlery..."
                      className="ring-accent mt-1.5 w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 py-2.5 text-sm text-[#F5F5F4] placeholder:text-[#71717A] focus:outline-none"
                    />
                  </div>

                  {/* Separate Optional Marketing Consent Checkbox (never pre-checked) */}
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#27272E] bg-[#0B0B0D] px-4 py-3 text-xs leading-relaxed text-[#A1A1AA] transition-colors hover:border-[#35353E]">
                    <input
                      type="checkbox"
                      checked={marketingOptIn}
                      onChange={(e) => setMarketingOptIn(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#35353E] bg-[#141417] accent-[var(--accent)]"
                    />
                    <span>
                      <strong className="font-medium text-[#F5F5F4]">
                        Optional WhatsApp Updates:
                      </strong>{' '}
                      Send me occasional offers, new menu announcements, and festive greetings from{' '}
                      {restaurantName}. You can opt out anytime. Not required to place an order.
                    </span>
                  </label>
                </div>
              </section>

              {/* Payment Method */}
              <section className="rounded-2xl border border-[#27272E] bg-[#141417] p-5 sm:p-6">
                <h2 className="font-display text-base font-bold text-[#F5F5F4]">
                  Payment Method
                </h2>
                <div className="mt-3 flex items-center gap-3 rounded-xl border border-accent-soft bg-accent-soft px-4 py-3.5">
                  <Banknote className="h-5 w-5 text-accent" />
                  <div>
                    <p className="text-sm font-semibold text-[#F5F5F4]">Cash</p>
                    <p className="text-xs text-[#A1A1AA]">
                      {orderType === 'dine_in'
                        ? 'Pay your server at the table or counter.'
                        : 'Pay upon pickup at the counter.'}
                    </p>
                  </div>
                </div>
              </section>
            </div>

            {/* Right Summary Column */}
            <aside className="lg:col-span-5">
              <div className="sticky top-24 rounded-2xl border border-[#27272E] bg-[#141417] p-5 sm:p-6">
                <h2 className="font-display text-base font-bold text-[#F5F5F4]">
                  Order Summary
                </h2>

                <ul className="mt-4 divide-y divide-[#27272E]">
                  {items.map((item) => (
                    <li key={item.cart_key} className="py-3 first:pt-0">
                      <div className="flex items-start justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-[#F5F5F4]">
                            <span className="tabular-nums text-accent">{item.quantity}×</span>{' '}
                            {item.name}
                          </p>
                          {item.selected_options.length > 0 && (
                            <p className="mt-0.5 text-xs text-[#A1A1AA]">
                              {item.selected_options.map((o) => o.label).join(' · ')}
                            </p>
                          )}
                          {item.special_instructions && (
                            <p className="mt-0.5 text-xs italic text-[#71717A]">
                              “{item.special_instructions}”
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 font-medium text-[#F5F5F4] tabular-nums">
                          {formatPKR((item.unit_price + item.options_price_delta) * item.quantity)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="mt-4 space-y-2 border-t border-[#27272E] pt-4 text-sm">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Subtotal</span>
                    <span className="tabular-nums text-[#F5F5F4]">{formatPKR(subtotal)}</span>
                  </div>
                  {taxPercent > 0 && (
                    <div className="flex justify-between text-[#A1A1AA]">
                      <span>Tax ({taxPercent}%)</span>
                      <span className="tabular-nums text-[#F5F5F4]">{formatPKR(totals.taxAmount)}</span>
                    </div>
                  )}
                  {servicePercent > 0 && (
                    <div className="flex justify-between text-[#A1A1AA]">
                      <span>Service Charge ({servicePercent}%)</span>
                      <span className="tabular-nums text-[#F5F5F4]">{formatPKR(totals.serviceAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-[#27272E] pt-2.5 text-base font-bold text-[#F5F5F4]">
                    <span>Total Amount</span>
                    <span className="tabular-nums text-accent">{formatPKR(totals.grandTotal)}</span>
                  </div>
                </div>

                {/* Real Turnstile Widget slot when configured */}
                {TURNSTILE_SITE_KEY && (
                  <div className="mt-4 flex justify-center rounded-xl border border-[#27272E] bg-[#0B0B0D] p-3">
                    <div ref={turnstileContainerRef} />
                  </div>
                )}

                <div className="mt-3 flex items-start gap-2 text-xs text-[#71717A]">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                  <span>
                    Prices, taxes, table codes, and rate limits are verified securely by the server.
                  </span>
                </div>

                {errorMessage && (
                  <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-sm text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    loadingSettings ||
                    (orderType === 'dine_in' && !tableCode) ||
                    (settings ? !settings.is_accepting_orders : false)
                  }
                  className="mt-5 flex min-h-[50px] w-full items-center justify-center rounded-xl bg-accent px-5 py-3 text-sm font-bold text-accent-ink transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {submitting
                    ? 'Placing Order...'
                    : `Place Order · ${formatPKR(totals.grandTotal)}`}
                </button>
              </div>
            </aside>
          </form>
        )}
      </main>
    </div>
  );
}
