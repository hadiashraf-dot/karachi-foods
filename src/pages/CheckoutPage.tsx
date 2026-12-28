import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Banknote,
  Building2,
  Check,
  Copy,
  KeyRound,
  Loader2,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Upload,
  AlertCircle,
  X,
} from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { useBranding } from '../context/BrandingContext';
import { fetchPublicSettings } from '../services/menuService';
import {
  attachOrderPaymentDetails,
  recordOrderMarketingConsent,
  submitCustomerOrder,
} from '../services/orderService';
import { uploadPaymentReceipt } from '../services/storageService';
import { saveActiveDineInOrder } from '../services/featureService';
import { isSupabaseConfigured } from '../services/supabase';
import { DEFAULT_RESTAURANT_SLUG, formatPKR } from '../lib/format';
import { formatPkPhoneE164, normalizePkPhoneForCrm } from '../services/crmService';
import { generateIdempotencyKey } from '../lib/validation';
import { FoodImage } from '../components/ui/FoodImage';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import type { OrderType, PaymentMethod, RestaurantSettings } from '../types/database';

function isValidFlexiblePkPhone(raw: string): boolean {
  const norm = normalizePkPhoneForCrm(raw);
  return Boolean(norm && /^03[0-9]{9}$/.test(norm));
}

export function CheckoutPage() {
  const navigate = useNavigate();
  const { items, tableCode, subtotal, clearCart } = useCart();
  const restaurantSlug = DEFAULT_RESTAURANT_SLUG;
  const { showToast } = useToast();
  const { branding, applySettings } = useBranding();

  const [settings, setSettings] = useState<RestaurantSettings | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [orderType, setOrderType] = useState<OrderType>(tableCode ? 'dine_in' : 'takeaway');
  const [manualTableCode, setManualTableCode] = useState(tableCode || '');
  const [tablePin, setTablePin] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [marketingOptIn, setMarketingOptIn] = useState(false);

  // Payment state
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentReference, setPaymentReference] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Honeypot + dwell-time anti-spam
  const [honeypot, setHoneypot] = useState('');
  const loadedAtRef = useRef<number>(Date.now());
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!isSupabaseConfigured) {
        setLoadingSettings(false);
        return;
      }
      try {
        const s = await fetchPublicSettings(restaurantSlug || DEFAULT_RESTAURANT_SLUG);
        if (!active) return;
        setSettings(s);
        applySettings(s);
        if (tableCode && s.dine_in_enabled) {
          setOrderType('dine_in');
        } else if (!s.dine_in_enabled && s.takeaway_enabled) {
          setOrderType('takeaway');
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load checkout settings.');
      } finally {
        if (active) setLoadingSettings(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [restaurantSlug, tableCode, applySettings]);

  useEffect(() => {
    return () => {
      if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    };
  }, [receiptPreview]);

  const taxPercent = Number(settings?.tax_percent ?? branding.taxPercent) || 0;
  const servicePercent = Number(settings?.service_charge_percent ?? branding.serviceChargePercent) || 0;
  const taxAmount = Math.round(subtotal * (taxPercent / 100));
  const serviceAmount = Math.round(subtotal * (servicePercent / 100));
  const total = subtotal + taxAmount + serviceAmount;

  const onlinePaymentsEnabled = settings?.online_payments_enabled !== false && branding.onlinePaymentsEnabled;
  const hasEasypaisaDetails = Boolean(
    settings?.easypaisa_account_number || branding.easypaisaAccountNumber
  );
  const hasBankDetails = Boolean(
    settings?.bank_account_number || settings?.bank_iban || branding.bankAccountNumber || branding.bankIban
  );

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      showToast(`${label} copied`, 'success');
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      showToast('Copy failed. Please select and copy manually.', 'error');
    }
  };

  const handleReceiptSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please upload a receipt screenshot in JPG, PNG, or WebP format.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Receipt screenshot must be smaller than 5 MB.');
      return;
    }
    setError(null);
    if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    setReceiptFile(file);
    setReceiptPreview(URL.createObjectURL(file));
  };

  const clearReceipt = () => {
    if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    setReceiptFile(null);
    setReceiptPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (honeypot.trim() !== '') {
      setError('Order could not be processed. Please try again.');
      return;
    }

    if (Date.now() - loadedAtRef.current < 1500) {
      setError('Please take a moment to review your order before submitting.');
      return;
    }

    if (items.length === 0) {
      setError('Your cart is empty.');
      return;
    }

    if (settings && !settings.is_accepting_orders) {
      setError('The restaurant is not accepting online orders right now.');
      return;
    }

    const effectiveTable = orderType === 'dine_in' ? (tableCode || manualTableCode).trim() : null;
    if (orderType === 'dine_in' && !effectiveTable) {
      setError('Please enter your table number for dine-in orders.');
      return;
    }

    if (orderType === 'dine_in' && settings?.require_table_pin && tablePin.trim().length < 4) {
      setError('Please enter the dine-in verification PIN provided by your server.');
      return;
    }

    const cleanName = customerName.trim();
    const rawPhone = customerPhone.trim();

    if (orderType === 'takeaway' && cleanName.length < 2) {
      setError('Please enter your full name for takeaway orders.');
      return;
    }

    if (orderType === 'takeaway' && !isValidFlexiblePkPhone(rawPhone)) {
      setError('Please enter a valid Pakistani WhatsApp/mobile number (e.g. 03001234567 or +923001234567).');
      return;
    }

    if (rawPhone && !isValidFlexiblePkPhone(rawPhone)) {
      setError('Please enter a valid Pakistani mobile number (03XXXXXXXXX or +923XXXXXXXXX).');
      return;
    }

    if (paymentMethod !== 'cash') {
      if (!onlinePaymentsEnabled) {
        setError('Online payments are currently disabled. Please choose Cash / Pay at Restaurant.');
        return;
      }
      if (!paymentReference.trim() && !receiptFile) {
        setError('Please enter your transaction/reference ID or upload your payment screenshot.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const normalizedPhone = rawPhone ? normalizePkPhoneForCrm(rawPhone) : null;
      const trimmedRef = paymentMethod === 'cash' ? null : paymentReference.trim() || null;

      // Step 1: Create the order FIRST so receipt storage policies can validate it.
      const response = await submitCustomerOrder({
        restaurantSlug: restaurantSlug || DEFAULT_RESTAURANT_SLUG,
        orderType,
        tableCode: effectiveTable,
        tablePin: orderType === 'dine_in' ? tablePin.trim() || null : null,
        customerName: cleanName || 'Guest',
        customerPhone: normalizedPhone,
        specialInstructions: specialInstructions.trim() || null,
        paymentMethod,
        paymentReference: trimmedRef,
        paymentReceiptPath: null,
        items,
        idempotencyKey: idempotencyKeyRef.current,
      });

      let finalResponse = response;

      // Step 2: Upload optional receipt under receipts/<restaurant_id>/<tracking_code>/<file>
      // and attach reference/receipt via submit_order_payment_details().
      if (paymentMethod !== 'cash' && (receiptFile || trimmedRef)) {
        try {
          let receiptPath: string | null = null;
          if (receiptFile) {
            if (!response.restaurant_id) {
              throw new Error(
                'Receipt upload requires the latest database migration. Please share your receipt with staff.'
              );
            }
            receiptPath = await uploadPaymentReceipt(
              receiptFile,
              response.restaurant_id,
              response.tracking_code
            );
          }
          const updatedPayment = await attachOrderPaymentDetails({
            trackingCode: response.tracking_code,
            paymentMethod,
            paymentReference: trimmedRef,
            receiptPath,
          });
          finalResponse = {
            ...response,
            payment_status: updatedPayment.payment_status as typeof response.payment_status,
          };
        } catch (uploadErr) {
          const msg = uploadErr instanceof Error ? uploadErr.message : 'Payment proof submission failed.';
          showToast(
            `Order ${response.order_number} was placed, but payment proof failed: ${msg}`,
            'error'
          );
        }
      }

      if (marketingOptIn && normalizedPhone) {
        await recordOrderMarketingConsent(finalResponse.tracking_code, true);
      }

      if (orderType === 'dine_in' && effectiveTable) {
        saveActiveDineInOrder({
          orderId: finalResponse.order_id,
          orderNumber: finalResponse.order_number,
          trackingCode: finalResponse.tracking_code,
          tableCode: effectiveTable,
        });
      }

      clearCart();
      showToast(`Order ${finalResponse.order_number} placed successfully!`, 'success');
      navigate(`/order-confirmation/${encodeURIComponent(finalResponse.tracking_code)}`, {
        replace: true,
        state: { confirmation: finalResponse },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place your order.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen bg-[#F3F8F1]/60 px-4 py-10">
        <SupabaseNotice
          title="Ordering temporarily unavailable"
          description="Database-backed checkout cannot place orders until VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured in your environment."
        />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F8F1] px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3F8F1] text-[#548B55]">
            <ShoppingBag className="h-6 w-6" />
          </div>
          <h1 className="font-heading text-xl font-semibold text-[#252A25]">Your cart is empty</h1>
          <p className="mt-2 text-sm text-[#747B74]">
            Add freshly prepared dishes from our menu before checking out.
          </p>
          <Link
            to={`/menu/${restaurantSlug || DEFAULT_RESTAURANT_SLUG}${tableCode ? `?table=${encodeURIComponent(tableCode)}` : ''}`}
            className="btn-accent mt-6 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium"
          >
            <ArrowLeft className="h-4 w-4" />
            Return to Menu
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F3F8F1]/60 pb-16 text-[#252A25]">
      <header className="sticky top-0 z-20 border-b border-[#E5EDE3] bg-[#FFFFFF]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            to={`/menu/${restaurantSlug || DEFAULT_RESTAURANT_SLUG}${tableCode ? `?table=${encodeURIComponent(tableCode)}` : ''}`}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#5C635C] transition hover:text-[#244B32]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Menu
          </Link>
          <span className="font-heading text-base font-semibold text-[#252A25]">Checkout</span>
          <div className="w-20" />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {loadingSettings ? (
          <div className="flex items-center justify-center py-20 text-sm text-[#747B74]">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#548B55]" />
            Loading checkout options...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Hidden honeypot field */}
            <input
              type="text"
              name="website_url"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              className="hidden"
              aria-hidden="true"
            />

            <div className="space-y-6 lg:col-span-7">
              {error && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] p-4 text-sm text-[#9F2B2B]">
                  <AlertCircle className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Order Type */}
              <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs sm:p-6">
                <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                  Order Type
                </h2>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={settings ? !settings.dine_in_enabled : false}
                    onClick={() => setOrderType('dine_in')}
                    className={`rounded-xl border px-4 py-3 text-left text-sm font-medium transition ${
                      orderType === 'dine_in'
                        ? 'border-[#548B55] bg-[#F3F8F1] text-[#244B32]'
                        : 'border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C] hover:bg-[#F3F8F1]/50'
                    } disabled:cursor-not-allowed disabled:opacity-45`}
                  >
                    Dine-In
                    <span className="mt-0.5 block text-xs font-normal text-[#747B74]">
                      Served to your table
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={settings ? !settings.takeaway_enabled : false}
                    onClick={() => setOrderType('takeaway')}
                    className={`rounded-xl border px-4 py-3 text-left text-sm font-medium transition ${
                      orderType === 'takeaway'
                        ? 'border-[#548B55] bg-[#F3F8F1] text-[#244B32]'
                        : 'border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C] hover:bg-[#F3F8F1]/50'
                    } disabled:cursor-not-allowed disabled:opacity-45`}
                  >
                    Takeaway
                    <span className="mt-0.5 block text-xs font-normal text-[#747B74]">
                      Pickup at counter
                    </span>
                  </button>
                </div>

                {orderType === 'dine_in' && (
                  <div className="mt-4 space-y-3">
                    {tableCode ? (
                      <div className="flex items-center gap-2 rounded-xl border border-[#C8DFC6] bg-[#F3F8F1] px-3.5 py-2.5 text-sm font-medium text-[#244B32]">
                        <MapPin className="h-4 w-4 text-[#548B55]" />
                        Ordering for Table {tableCode}
                      </div>
                    ) : (
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[#5C635C]">
                          Table Number *
                        </label>
                        <input
                          type="text"
                          value={manualTableCode}
                          onChange={(e) => setManualTableCode(e.target.value)}
                          placeholder="e.g. 01 or T1"
                          className="w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
                        />
                      </div>
                    )}

                    {settings?.require_table_pin && (
                      <div>
                        <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#5C635C]">
                          <KeyRound className="h-3.5 w-3.5 text-[#548B55]" />
                          Dine-In Verification PIN *
                        </label>
                        <input
                          type="text"
                          value={tablePin}
                          onChange={(e) => setTablePin(e.target.value.toUpperCase())}
                          placeholder="Ask your server for today's PIN"
                          maxLength={12}
                          className="w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm tracking-widest text-[#252A25] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
                        />
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Customer Details */}
              <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs sm:p-6">
                <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                  Your Details
                </h2>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#5C635C]">
                      Full Name {orderType === 'takeaway' ? '*' : '(optional)'}
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Ayesha Khan"
                      className="w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#5C635C]">
                      WhatsApp / Mobile Number {orderType === 'takeaway' ? '*' : '(optional)'}
                    </label>
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="03001234567 or +923001234567"
                      className="w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
                    />
                    {customerPhone && isValidFlexiblePkPhone(customerPhone) && (
                      <p className="mt-1 text-[11px] text-[#548B55]">
                        Saved as {formatPkPhoneE164(customerPhone)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4">
                  <label className="mb-1.5 block text-xs font-medium text-[#5C635C]">
                    Order Notes (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={specialInstructions}
                    onChange={(e) => setSpecialInstructions(e.target.value)}
                    placeholder="Spice preference, allergies, or pickup notes..."
                    className="w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
                  />
                </div>

                {/* Separate, explicitly un-prechecked marketing consent */}
                <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E5EDE3] bg-[#F3F8F1]/60 p-3.5 text-xs leading-relaxed text-[#5C635C]">
                  <input
                    type="checkbox"
                    checked={marketingOptIn}
                    onChange={(e) => setMarketingOptIn(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#BFCDBB] text-[#548B55] focus:ring-[#548B55]"
                  />
                  <span>
                    {settings?.marketing_consent_label || branding.marketingConsentLabel}
                  </span>
                </label>
              </section>

              {/* Payment Method */}
              <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs sm:p-6">
                <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                  Payment Method
                </h2>
                <p className="mt-1 text-xs text-[#747B74]">
                  Online transfers are reviewed and confirmed by our team before being marked Paid.
                </p>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cash')}
                    className={`flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition ${
                      paymentMethod === 'cash'
                        ? 'border-[#548B55] bg-[#F3F8F1] text-[#244B32]'
                        : 'border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C] hover:bg-[#F3F8F1]/50'
                    }`}
                  >
                    <Banknote className="h-5 w-5 text-[#548B55]" />
                    <span className="text-sm font-medium text-[#252A25]">Cash</span>
                    <span className="text-[11px] text-[#747B74]">Pay at restaurant</span>
                  </button>

                  {onlinePaymentsEnabled && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('easypaisa')}
                        className={`flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition ${
                          paymentMethod === 'easypaisa'
                            ? 'border-[#548B55] bg-[#F3F8F1] text-[#244B32]'
                            : 'border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C] hover:bg-[#F3F8F1]/50'
                        }`}
                      >
                        <Smartphone className="h-5 w-5 text-[#548B55]" />
                        <span className="text-sm font-medium text-[#252A25]">Easypaisa</span>
                        <span className="text-[11px] text-[#747B74]">Mobile wallet transfer</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPaymentMethod('bank_transfer')}
                        className={`flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition ${
                          paymentMethod === 'bank_transfer'
                            ? 'border-[#548B55] bg-[#F3F8F1] text-[#244B32]'
                            : 'border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C] hover:bg-[#F3F8F1]/50'
                        }`}
                      >
                        <Building2 className="h-5 w-5 text-[#548B55]" />
                        <span className="text-sm font-medium text-[#252A25]">Bank Transfer</span>
                        <span className="text-[11px] text-[#747B74]">Direct / IBAN transfer</span>
                      </button>
                    </>
                  )}
                </div>

                {paymentMethod !== 'cash' && (
                  <div className="mt-5 space-y-4 rounded-2xl border border-[#D5E6D2] bg-[#F3F8F1]/70 p-4 sm:p-5">
                    <div className="flex items-center justify-between border-b border-[#DCE8D9] pb-3">
                      <span className="text-xs font-medium text-[#5C635C]">Exact Total to Send</span>
                      <span className="font-heading text-lg font-semibold tabular-nums text-[#244B32]">
                        {formatPKR(total)}
                      </span>
                    </div>

                    {paymentMethod === 'easypaisa' && (
                      <div className="space-y-2 text-sm">
                        {hasEasypaisaDetails ? (
                          <>
                            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#FFFFFF] px-3.5 py-2.5 border border-[#E5EDE3]">
                              <div>
                                <p className="text-[11px] text-[#747B74]">Account Title</p>
                                <p className="font-medium text-[#252A25]">
                                  {settings?.easypaisa_account_title || branding.easypaisaAccountTitle || '—'}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#FFFFFF] px-3.5 py-2.5 border border-[#E5EDE3]">
                              <div>
                                <p className="text-[11px] text-[#747B74]">Easypaisa Number</p>
                                <p className="font-medium tabular-nums text-[#252A25]">
                                  {settings?.easypaisa_account_number || branding.easypaisaAccountNumber}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopy(
                                    'Easypaisa Number',
                                    settings?.easypaisa_account_number || branding.easypaisaAccountNumber
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E5EDE3] px-2.5 py-1.5 text-xs font-medium text-[#244B32] hover:bg-[#F3F8F1]"
                              >
                                {copiedField === 'Easypaisa Number' ? (
                                  <Check className="h-3.5 w-3.5 text-[#548B55]" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                                Copy
                              </button>
                            </div>
                          </>
                        ) : (
                          <p className="rounded-xl border border-[#F3DFB1] bg-[#FEF7E6] p-3 text-xs text-[#8A5A10]">
                            Easypaisa account details have not been configured in Admin Settings yet.
                            Please ask staff or choose Cash / Pay at Restaurant.
                          </p>
                        )}
                      </div>
                    )}

                    {paymentMethod === 'bank_transfer' && (
                      <div className="space-y-2 text-sm">
                        {hasBankDetails ? (
                          <>
                            {(settings?.bank_name || branding.bankName) && (
                              <div className="rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5">
                                <p className="text-[11px] text-[#747B74]">Bank Name</p>
                                <p className="font-medium text-[#252A25]">
                                  {settings?.bank_name || branding.bankName}
                                </p>
                              </div>
                            )}
                            {(settings?.bank_account_title || branding.bankAccountTitle) && (
                              <div className="rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5">
                                <p className="text-[11px] text-[#747B74]">Account Title</p>
                                <p className="font-medium text-[#252A25]">
                                  {settings?.bank_account_title || branding.bankAccountTitle}
                                </p>
                              </div>
                            )}
                            {(settings?.bank_account_number || branding.bankAccountNumber) && (
                              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5">
                                <div>
                                  <p className="text-[11px] text-[#747B74]">Account Number</p>
                                  <p className="font-medium tabular-nums text-[#252A25]">
                                    {settings?.bank_account_number || branding.bankAccountNumber}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopy(
                                      'Account Number',
                                      settings?.bank_account_number || branding.bankAccountNumber
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5EDE3] px-2.5 py-1.5 text-xs font-medium text-[#244B32] hover:bg-[#F3F8F1]"
                                >
                                  {copiedField === 'Account Number' ? (
                                    <Check className="h-3.5 w-3.5 text-[#548B55]" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  Copy
                                </button>
                              </div>
                            )}
                            {(settings?.bank_iban || branding.bankIban) && (
                              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5">
                                <div className="min-w-0">
                                  <p className="text-[11px] text-[#747B74]">IBAN</p>
                                  <p className="truncate font-medium tabular-nums text-[#252A25]">
                                    {settings?.bank_iban || branding.bankIban}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopy(
                                      'IBAN',
                                      settings?.bank_iban || branding.bankIban
                                    )
                                  }
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5EDE3] px-2.5 py-1.5 text-xs font-medium text-[#244B32] hover:bg-[#F3F8F1]"
                                >
                                  {copiedField === 'IBAN' ? (
                                    <Check className="h-3.5 w-3.5 text-[#548B55]" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  Copy
                                </button>
                              </div>
                            )}
                          </>
                        ) : (
                          <p className="rounded-xl border border-[#F3DFB1] bg-[#FEF7E6] p-3 text-xs text-[#8A5A10]">
                            Bank transfer details have not been configured in Admin Settings yet.
                            Please ask staff or choose Cash / Pay at Restaurant.
                          </p>
                        )}
                      </div>
                    )}

                    <p className="text-xs leading-relaxed text-[#5C635C]">
                      {settings?.payment_instructions || branding.paymentInstructions}
                    </p>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#252A25]">
                        Transaction / Reference ID
                      </label>
                      <input
                        type="text"
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder="e.g. TXN1234567890"
                        maxLength={120}
                        className="w-full rounded-xl border border-[#D5E6D2] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#252A25]">
                        Upload Payment Receipt Screenshot
                      </label>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleReceiptSelect}
                        className="hidden"
                      />
                      {receiptPreview ? (
                        <div className="relative overflow-hidden rounded-xl border border-[#D5E6D2] bg-[#FFFFFF] p-2">
                          <img
                            src={receiptPreview}
                            alt="Receipt preview"
                            className="max-h-48 w-full rounded-lg object-contain bg-[#F3F8F1]"
                          />
                          <button
                            type="button"
                            onClick={clearReceipt}
                            className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full bg-[#252A25]/80 text-white hover:bg-[#252A25]"
                            aria-label="Remove receipt screenshot"
                          >
                            <X className="h-4 w-4" />
                          </button>
                          <p className="mt-2 truncate px-1 text-xs text-[#5C635C]">
                            {receiptFile?.name}
                          </p>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#B7CBB5] bg-[#FFFFFF] px-4 py-5 text-sm font-medium text-[#244B32] transition hover:bg-[#F3F8F1]"
                        >
                          <Upload className="h-4 w-4 text-[#548B55]" />
                          Choose screenshot (JPG, PNG, WebP · max 5 MB)
                        </button>
                      )}
                      <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#747B74]">
                        <ShieldCheck className="h-3.5 w-3.5 text-[#548B55]" />
                        Stored privately — viewable only by authorized restaurant admins.
                      </p>
                    </div>
                  </div>
                )}
              </section>
            </div>

            {/* Order Summary Column */}
            <aside className="lg:col-span-5">
              <div className="sticky top-24 rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs sm:p-6">
                <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                  Order Summary
                </h2>
                <div className="mt-4 max-h-80 space-y-3 overflow-y-auto pr-1">
                  {items.map((item) => (
                    <div key={item.cart_key} className="flex items-start gap-3">
                      <FoodImage
                        src={item.image_url}
                        alt={item.name}
                        className="h-12 w-12 shrink-0 rounded-xl border border-[#E5EDE3]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[#252A25]">
                          {item.quantity}x {item.name}
                        </p>
                        {item.selected_options.length > 0 && (
                          <p className="truncate text-xs text-[#747B74]">
                            {item.selected_options.map((o) => o.label).join(' · ')}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-sm font-medium tabular-nums text-[#252A25]">
                        {formatPKR((item.unit_price + item.options_price_delta) * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-5 space-y-2 border-t border-[#E5EDE3] pt-4 text-sm">
                  <div className="flex justify-between text-[#5C635C]">
                    <span>Subtotal</span>
                    <span className="tabular-nums">{formatPKR(subtotal)}</span>
                  </div>
                  {taxAmount > 0 && (
                    <div className="flex justify-between text-[#5C635C]">
                      <span>Tax ({taxPercent}%)</span>
                      <span className="tabular-nums">{formatPKR(taxAmount)}</span>
                    </div>
                  )}
                  {serviceAmount > 0 && (
                    <div className="flex justify-between text-[#5C635C]">
                      <span>Service Charge ({servicePercent}%)</span>
                      <span className="tabular-nums">{formatPKR(serviceAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-[#E5EDE3] pt-3 font-heading text-base font-semibold text-[#244B32]">
                    <span>Total Payable</span>
                    <span className="tabular-nums">{formatPKR(total)}</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || (settings ? !settings.is_accepting_orders : false)}
                  className="btn-accent mt-5 flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-sm font-medium shadow-sm"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Placing Order...
                    </>
                  ) : paymentMethod === 'cash' ? (
                    `Place Order · ${formatPKR(total)}`
                  ) : (
                    `Submit Order & Payment Proof · ${formatPKR(total)}`
                  )}
                </button>
              </div>
            </aside>
          </form>
        )}
      </main>
    </div>
  );
}
