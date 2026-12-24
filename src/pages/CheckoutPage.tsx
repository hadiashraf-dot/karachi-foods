import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, AlertCircle, Banknote, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import { CustomerHeader } from '../components/customer/CustomerHeader';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { fetchPublicSettings } from '../services/menuService';
import { submitCustomerOrder } from '../services/orderService';
import { getReadableError, isSupabaseConfigured } from '../services/supabase';
import { DEFAULT_RESTAURANT_SLUG, formatPKR } from '../lib/format';
import {
  generateIdempotencyKey,
  isValidPakistaniPhone,
  normalizePakistaniPhone,
} from '../lib/validation';
import type { OrderType, RestaurantSettings } from '../types/database';

export function CheckoutPage() {
  const navigate = useNavigate();
  const { items, subtotal, tableCode, clearCart } = useCart();
  const { showToast } = useToast();

  const [settings, setSettings] = useState<RestaurantSettings | null>(null);
  const [loadingSettings, setLoadingSettings] = useState<boolean>(isSupabaseConfigured);
  const [orderType, setOrderType] = useState<OrderType>(tableCode ? 'dine_in' : 'takeaway');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Stable idempotency key per checkout attempt prevents duplicate orders on rapid clicks
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const inFlightRef = useRef<boolean>(false);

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

  const taxPercent = Number(settings?.tax_percent) || 0;
  const servicePercent = Number(settings?.service_charge_percent) || 0;

  const totals = useMemo(() => {
    const taxAmount = Math.round(subtotal * (taxPercent / 100));
    const serviceAmount = Math.round(subtotal * (servicePercent / 100));
    return {
      taxAmount,
      serviceAmount,
      grandTotal: subtotal + taxAmount + serviceAmount,
    };
  }, [subtotal, taxPercent, servicePercent]);

  const restaurantName = settings?.restaurant_name || 'Karachi Foods';
  const backMenuUrl = tableCode
    ? `/menu/${DEFAULT_RESTAURANT_SLUG}?table=${encodeURIComponent(tableCode)}`
    : `/menu/${DEFAULT_RESTAURANT_SLUG}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || submitting) return;
    setErrorMessage(null);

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
        customerName: cleanName || 'Guest',
        customerPhone: cleanPhone || null,
        specialInstructions: specialInstructions.trim() || null,
        items,
        idempotencyKey: idempotencyKeyRef.current,
      });

      clearCart();
      showToast(`Order ${response.order_number} placed successfully.`);
      navigate(`/order-confirmation?code=${encodeURIComponent(response.tracking_code)}`, {
        replace: true,
      });
    } catch (err) {
      setErrorMessage(getReadableError(err, 'Failed to place order. Please try again.'));
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] pb-16">
      <CustomerHeader
        restaurantName={restaurantName}
        logoUrl={settings?.logo_url}
        showCartButton={false}
      />

      <main className="mx-auto max-w-4xl px-4 pt-6 sm:px-6 sm:pt-8">
        <Link
          to={backMenuUrl}
          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[#6B584C] transition-colors hover:text-[#2C1C14]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Menu
        </Link>

        <h1 className="mt-3 font-display text-3xl font-semibold text-[#2C1C14]">Checkout</h1>
        <p className="mt-1 text-sm text-[#6B584C]">
          Confirm your order details. Payment is collected in cash.
        </p>

        {!isSupabaseConfigured ? (
          <div className="mt-6">
            <SupabaseNotice audience="customer" />
          </div>
        ) : items.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-[#E6DDD1] bg-white p-10 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#F3EDE3] text-[#79523D]">
              <ShoppingBag className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-xl font-semibold text-[#2C1C14]">
              Your cart is empty
            </h2>
            <p className="mt-1 text-sm text-[#6B584C]">
              Add dishes from the menu before checking out.
            </p>
            <Link
              to={backMenuUrl}
              className="mt-6 inline-flex min-h-[44px] items-center rounded-xl bg-[#79523D] px-6 py-2.5 text-sm font-medium text-white hover:bg-[#664432]"
            >
              Browse Menu
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Form Column */}
            <div className="space-y-6 lg:col-span-7">
              {/* Order Type */}
              <section className="rounded-2xl border border-[#E6DDD1] bg-white p-5 sm:p-6">
                <h2 className="font-display text-lg font-semibold text-[#2C1C14]">Order Type</h2>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={settings ? !settings.dine_in_enabled : false}
                    onClick={() => setOrderType('dine_in')}
                    className={`flex min-h-[52px] flex-col items-start justify-center rounded-xl border px-4 py-2.5 text-left transition-colors disabled:opacity-50 ${
                      orderType === 'dine_in'
                        ? 'border-[#79523D] bg-[#F8F3EE] text-[#2C1C14]'
                        : 'border-[#E6DDD1] bg-white text-[#6B584C] hover:bg-[#FAF7F2]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                      <UtensilsCrossed className="h-4 w-4 text-[#79523D]" />
                      Dine In
                    </span>
                    <span className="mt-0.5 text-xs text-[#6B584C]">
                      {tableCode ? `Table ${tableCode}` : 'Requires table QR'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={settings ? !settings.takeaway_enabled : false}
                    onClick={() => setOrderType('takeaway')}
                    className={`flex min-h-[52px] flex-col items-start justify-center rounded-xl border px-4 py-2.5 text-left transition-colors disabled:opacity-50 ${
                      orderType === 'takeaway'
                        ? 'border-[#79523D] bg-[#F8F3EE] text-[#2C1C14]'
                        : 'border-[#E6DDD1] bg-white text-[#6B584C] hover:bg-[#FAF7F2]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                      <ShoppingBag className="h-4 w-4 text-[#79523D]" />
                      Takeaway
                    </span>
                    <span className="mt-0.5 text-xs text-[#6B584C]">Pick up at counter</span>
                  </button>
                </div>

                {orderType === 'dine_in' && (
                  <div className="mt-4 rounded-xl bg-[#FAF7F2] px-4 py-3 text-sm">
                    {tableCode ? (
                      <p className="text-[#2C1C14]">
                        Locked to <span className="font-semibold">Table {tableCode}</span> from your QR code.
                      </p>
                    ) : (
                      <p className="text-[#9B2C2C]">
                        No table QR code detected. Please scan the QR code on your table or select Takeaway.
                      </p>
                    )}
                  </div>
                )}
              </section>

              {/* Customer Details */}
              <section className="rounded-2xl border border-[#E6DDD1] bg-white p-5 sm:p-6">
                <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
                  Customer Information
                </h2>

                <div className="mt-4 space-y-4">
                  <div>
                    <label
                      htmlFor="checkout-name"
                      className="block text-sm font-medium text-[#2C1C14]"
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
                      className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm text-[#2C1C14] placeholder:text-[#8E7C70] focus:border-[#79523D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#79523D]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="checkout-phone"
                      className="block text-sm font-medium text-[#2C1C14]"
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
                      className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm text-[#2C1C14] placeholder:text-[#8E7C70] tabular-nums focus:border-[#79523D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#79523D]/15"
                    />
                    <p className="mt-1 text-xs text-[#6B584C]">
                      Pakistani mobile format: 11 digits starting with 03 (e.g. 03001234567).
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="checkout-notes"
                      className="block text-sm font-medium text-[#2C1C14]"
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
                      className="mt-1.5 w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#2C1C14] placeholder:text-[#8E7C70] focus:border-[#79523D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#79523D]/15"
                    />
                  </div>
                </div>
              </section>

              {/* Payment Method */}
              <section className="rounded-2xl border border-[#E6DDD1] bg-white p-5 sm:p-6">
                <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
                  Payment Method
                </h2>
                <div className="mt-3 flex items-center gap-3 rounded-xl border border-[#79523D] bg-[#F8F3EE] px-4 py-3.5">
                  <Banknote className="h-5 w-5 text-[#79523D]" />
                  <div>
                    <p className="text-sm font-semibold text-[#2C1C14]">Cash</p>
                    <p className="text-xs text-[#6B584C]">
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
              <div className="sticky top-22 rounded-2xl border border-[#E6DDD1] bg-white p-5 sm:p-6">
                <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
                  Order Summary
                </h2>

                <ul className="mt-4 divide-y divide-[#F3EDE3]">
                  {items.map((item) => (
                    <li key={item.cart_key} className="py-3 first:pt-0">
                      <div className="flex items-start justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-[#2C1C14]">
                            <span className="tabular-nums text-[#79523D]">{item.quantity}×</span>{' '}
                            {item.name}
                          </p>
                          {item.selected_options.length > 0 && (
                            <p className="mt-0.5 text-xs text-[#6B584C]">
                              {item.selected_options.map((o) => o.label).join(' · ')}
                            </p>
                          )}
                          {item.special_instructions && (
                            <p className="mt-0.5 text-xs italic text-[#6B584C]">
                              “{item.special_instructions}”
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 font-medium text-[#2C1C14] tabular-nums">
                          {formatPKR((item.unit_price + item.options_price_delta) * item.quantity)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="mt-4 space-y-2 border-t border-[#E6DDD1] pt-4 text-sm">
                  <div className="flex justify-between text-[#6B584C]">
                    <span>Subtotal</span>
                    <span className="tabular-nums">{formatPKR(subtotal)}</span>
                  </div>
                  {taxPercent > 0 && (
                    <div className="flex justify-between text-[#6B584C]">
                      <span>Tax ({taxPercent}%)</span>
                      <span className="tabular-nums">{formatPKR(totals.taxAmount)}</span>
                    </div>
                  )}
                  {servicePercent > 0 && (
                    <div className="flex justify-between text-[#6B584C]">
                      <span>Service Charge ({servicePercent}%)</span>
                      <span className="tabular-nums">{formatPKR(totals.serviceAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-[#E6DDD1] pt-2.5 text-base font-semibold text-[#2C1C14]">
                    <span>Total Amount</span>
                    <span className="tabular-nums">{formatPKR(totals.grandTotal)}</span>
                  </div>
                </div>

                <p className="mt-3 text-xs text-[#6B584C]">
                  Final prices and taxes are verified securely by the server when your order is placed.
                </p>

                {errorMessage && (
                  <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#EBCACA] bg-[#FDF2F2] p-3 text-sm text-[#9B2C2C]">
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
                  className="mt-5 flex min-h-[50px] w-full items-center justify-center rounded-xl bg-[#79523D] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#664432] disabled:cursor-not-allowed disabled:bg-[#C5A88E]"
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
