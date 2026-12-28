import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Loader2,
  Palette,
  Save,
  ShieldCheck,
  ShoppingBag,
  Star,
  Upload,
} from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { useAuth } from '../../context/AuthContext';
import { ACCENT_PRESETS, useBranding } from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import {
  fetchRestaurantIdentity,
  fetchRestaurantSettings,
  fetchTablePin,
  saveTablePin,
  updateRestaurantSettings,
} from '../../services/staffService';
import { uploadImageToStorage } from '../../services/storageService';

type SettingsSectionKey = 'branding' | 'orders' | 'payments' | 'reviews';

interface SectionStatus {
  type: 'success' | 'error';
  message: string;
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function SettingsPage() {
  const { profile, isAdmin } = useAuth();
  const { applySettings } = useBranding();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [restaurantIdentity, setRestaurantIdentity] = useState<{
    id: string;
    slug: string;
  } | null>(null);

  // Per-section saving & feedback state
  const [saving, setSaving] = useState<Record<SettingsSectionKey, boolean>>({
    branding: false,
    orders: false,
    payments: false,
    reviews: false,
  });
  const [status, setStatus] = useState<Record<SettingsSectionKey, SectionStatus | null>>({
    branding: null,
    orders: null,
    payments: null,
    reviews: null,
  });

  // 1. Restaurant Branding fields
  const [restaurantName, setRestaurantName] = useState('');
  const [tagline, setTagline] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [accentColor, setAccentColor] = useState('#548B55');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [openingHours, setOpeningHours] = useState('');

  // 2. Order Features fields
  const [taxPercent, setTaxPercent] = useState('0');
  const [serviceChargePercent, setServiceChargePercent] = useState('0');
  const [isAcceptingOrders, setIsAcceptingOrders] = useState(true);
  const [dineInEnabled, setDineInEnabled] = useState(true);
  const [takeawayEnabled, setTakeawayEnabled] = useState(true);
  const [waiterCallsEnabled, setWaiterCallsEnabled] = useState(true);
  const [pinSupported, setPinSupported] = useState(false);
  const [requireTablePin, setRequireTablePin] = useState(false);
  const [tablePinCode, setTablePinCode] = useState('');

  // 3. Online Payments fields
  const [onlinePaymentsEnabled, setOnlinePaymentsEnabled] = useState(true);
  const [easypaisaTitle, setEasypaisaTitle] = useState('');
  const [easypaisaNumber, setEasypaisaNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankTitle, setBankTitle] = useState('');
  const [bankNumber, setBankNumber] = useState('');
  const [bankIban, setBankIban] = useState('');
  const [paymentInstructions, setPaymentInstructions] = useState('');

  // 4. Google Reviews (& preserved marketing consent) fields
  const [reviewsEnabled, setReviewsEnabled] = useState(true);
  const [googleReviewUrl, setGoogleReviewUrl] = useState('');
  const [marketingConsentLabel, setMarketingConsentLabel] = useState('');

  const setSectionSaving = (key: SettingsSectionKey, value: boolean) => {
    setSaving((prev) => ({ ...prev, [key]: value }));
  };

  const setSectionStatus = (key: SettingsSectionKey, next: SectionStatus | null) => {
    setStatus((prev) => ({ ...prev, [key]: next }));
  };

  const clearSectionStatus = (key: SettingsSectionKey) => {
    setStatus((prev) => (prev[key] ? { ...prev, [key]: null } : prev));
  };

  useEffect(() => {
    if (!profile?.restaurant_id) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const [s, pinRes, identity] = await Promise.all([
          fetchRestaurantSettings(profile.restaurant_id),
          fetchTablePin(profile.restaurant_id),
          fetchRestaurantIdentity(profile.restaurant_id),
        ]);
        if (!active) return;

        if (identity) {
          setRestaurantIdentity({ id: identity.id, slug: identity.slug });
        } else {
          setRestaurantIdentity({ id: profile.restaurant_id, slug: '' });
        }

        // Branding
        setRestaurantName(s.restaurant_name || '');
        setTagline(s.tagline || '');
        setLogoUrl(s.logo_url || '');
        setAccentColor(s.accent_color || '#548B55');
        setAddress(s.address || '');
        setPhone(s.phone || '');
        setOpeningHours(s.opening_hours || '');

        // Order Features
        setTaxPercent(String(s.tax_percent ?? 0));
        setServiceChargePercent(String(s.service_charge_percent ?? 0));
        setIsAcceptingOrders(s.is_accepting_orders !== false);
        setDineInEnabled(s.dine_in_enabled !== false);
        setTakeawayEnabled(s.takeaway_enabled !== false);
        setWaiterCallsEnabled(s.waiter_calls_enabled !== false);
        setPinSupported(pinRes.supported);
        setRequireTablePin(pinRes.config.require_table_pin);
        setTablePinCode(pinRes.config.pin_code || '');

        // Online Payments
        setOnlinePaymentsEnabled(s.online_payments_enabled !== false);
        setEasypaisaTitle(s.easypaisa_account_title || '');
        setEasypaisaNumber(s.easypaisa_account_number || '');
        setBankName(s.bank_name || '');
        setBankTitle(s.bank_account_title || '');
        setBankNumber(s.bank_account_number || '');
        setBankIban(s.bank_iban || '');
        setPaymentInstructions(s.payment_instructions || '');

        // Google Reviews & preserved marketing consent
        setReviewsEnabled(s.reviews_enabled !== false);
        setGoogleReviewUrl(s.google_review_url || '');
        setMarketingConsentLabel(s.marketing_consent_label || '');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to load settings.', 'error');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [profile?.restaurant_id, showToast]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    clearSectionStatus('branding');
    try {
      const url = await uploadImageToStorage(file, 'branding');
      setLogoUrl(url);
      showToast('Logo uploaded. Click Save Branding to apply.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Logo upload failed.';
      setSectionStatus('branding', { type: 'error', message: msg });
      showToast(msg, 'error');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  // ---------------- 1. SAVE RESTAURANT BRANDING ----------------
  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.restaurant_id || !isAdmin) return;
    clearSectionStatus('branding');

    const trimmedName = restaurantName.trim();
    if (!trimmedName) {
      setSectionStatus('branding', {
        type: 'error',
        message: 'Restaurant Name is required.',
      });
      return;
    }
    if (trimmedName.length > 100) {
      setSectionStatus('branding', {
        type: 'error',
        message: 'Restaurant Name must be 100 characters or fewer.',
      });
      return;
    }

    const trimmedLogo = logoUrl.trim();
    if (trimmedLogo && !isValidHttpUrl(trimmedLogo)) {
      setSectionStatus('branding', {
        type: 'error',
        message: 'Logo URL must start with http:// or https://.',
      });
      return;
    }

    setSectionSaving('branding', true);
    try {
      const updated = await updateRestaurantSettings(profile.restaurant_id, {
        restaurant_name: trimmedName,
        tagline: tagline.trim() || null,
        logo_url: trimmedLogo || null,
        accent_color: accentColor,
        address: address.trim(),
        phone: phone.trim(),
        opening_hours: openingHours.trim(),
      });
      setRestaurantName(updated.restaurant_name || trimmedName);
      applySettings(updated);
      const msg = 'Restaurant branding saved and updated across the app.';
      setSectionStatus('branding', { type: 'success', message: msg });
      showToast(msg, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save restaurant branding.';
      setSectionStatus('branding', { type: 'error', message: msg });
      showToast(msg, 'error');
    } finally {
      setSectionSaving('branding', false);
    }
  };

  // ---------------- 2. SAVE ORDER FEATURES ----------------
  const handleSaveOrderFeatures = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.restaurant_id || !isAdmin) return;
    clearSectionStatus('orders');

    const parsedTax = Number(taxPercent);
    if (taxPercent.trim() === '' || !Number.isFinite(parsedTax) || parsedTax < 0 || parsedTax > 100) {
      setSectionStatus('orders', {
        type: 'error',
        message: 'Tax (%) must be a valid number between 0 and 100.',
      });
      return;
    }

    const parsedService = Number(serviceChargePercent);
    if (
      serviceChargePercent.trim() === '' ||
      !Number.isFinite(parsedService) ||
      parsedService < 0 ||
      parsedService > 100
    ) {
      setSectionStatus('orders', {
        type: 'error',
        message: 'Service Charge (%) must be a valid number between 0 and 100.',
      });
      return;
    }

    const trimmedPin = tablePinCode.trim();
    if (pinSupported && requireTablePin && (trimmedPin.length < 4 || trimmedPin.length > 12)) {
      setSectionStatus('orders', {
        type: 'error',
        message: 'Enter a 4–12 character verification PIN when Dine-In PIN is required.',
      });
      return;
    }

    setSectionSaving('orders', true);
    let settingsUpdated = false;
    try {
      const updated = await updateRestaurantSettings(profile.restaurant_id, {
        tax_percent: parsedTax,
        service_charge_percent: parsedService,
        is_accepting_orders: isAcceptingOrders,
        dine_in_enabled: dineInEnabled,
        takeaway_enabled: takeawayEnabled,
        waiter_calls_enabled: waiterCallsEnabled,
      });
      settingsUpdated = true;
      applySettings(updated);

      if (pinSupported) {
        const savedPin = await saveTablePin(
          profile.restaurant_id,
          requireTablePin,
          trimmedPin || null
        );
        setRequireTablePin(savedPin.require_table_pin);
        setTablePinCode(savedPin.pin_code || '');
      }

      const msg = 'Order features saved successfully.';
      setSectionStatus('orders', { type: 'success', message: msg });
      showToast(msg, 'success');
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to save order features.';
      const msg = settingsUpdated
        ? `Order settings saved, but Table PIN update failed: ${rawMsg}`
        : rawMsg;
      setSectionStatus('orders', { type: 'error', message: msg });
      showToast(msg, 'error');
    } finally {
      setSectionSaving('orders', false);
    }
  };

  // ---------------- 3. SAVE ONLINE PAYMENTS ----------------
  const handleSaveOnlinePayments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.restaurant_id || !isAdmin) return;
    clearSectionStatus('payments');

    const trimmedEpNumber = easypaisaNumber.trim();
    const trimmedBankNumber = bankNumber.trim();
    const trimmedIban = bankIban.trim();

    if (trimmedEpNumber) {
      const digitsOnly = trimmedEpNumber.replace(/[\s\-+]/g, '');
      if (!/^\d{10,15}$/.test(digitsOnly)) {
        setSectionStatus('payments', {
          type: 'error',
          message: 'Easypaisa mobile number must contain 10 to 15 digits.',
        });
        return;
      }
    }

    if (trimmedIban) {
      const compactIban = trimmedIban.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9]{15,34}$/.test(compactIban)) {
        setSectionStatus('payments', {
          type: 'error',
          message: 'IBAN must be 15 to 34 letters and numbers.',
        });
        return;
      }
    }

    if (onlinePaymentsEnabled && !trimmedEpNumber && !trimmedBankNumber) {
      setSectionStatus('payments', {
        type: 'error',
        message:
          'Add an Easypaisa mobile number or Bank account number before enabling Online Payments, or turn Online Payments off to save.',
      });
      return;
    }

    setSectionSaving('payments', true);
    try {
      const updated = await updateRestaurantSettings(profile.restaurant_id, {
        online_payments_enabled: onlinePaymentsEnabled,
        easypaisa_account_title: easypaisaTitle.trim() || null,
        easypaisa_account_number: trimmedEpNumber || null,
        bank_name: bankName.trim() || null,
        bank_account_title: bankTitle.trim() || null,
        bank_account_number: trimmedBankNumber || null,
        bank_iban: trimmedIban || null,
        payment_instructions: paymentInstructions.trim() || null,
      });
      applySettings(updated);
      const msg = 'Online payment settings saved successfully.';
      setSectionStatus('payments', { type: 'success', message: msg });
      showToast(msg, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save online payment settings.';
      setSectionStatus('payments', { type: 'error', message: msg });
      showToast(msg, 'error');
    } finally {
      setSectionSaving('payments', false);
    }
  };

  // ---------------- 4. SAVE GOOGLE REVIEWS ----------------
  const handleSaveReviews = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.restaurant_id || !isAdmin) return;
    clearSectionStatus('reviews');

    const trimmedUrl = googleReviewUrl.trim();
    if (trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      setSectionStatus('reviews', {
        type: 'error',
        message: 'Google Review URL must start with https:// or http://.',
      });
      return;
    }

    setSectionSaving('reviews', true);
    try {
      const updated = await updateRestaurantSettings(profile.restaurant_id, {
        reviews_enabled: reviewsEnabled,
        google_review_url: trimmedUrl || null,
        marketing_consent_label: marketingConsentLabel.trim() || null,
      });
      applySettings(updated);
      const msg = 'Google Reviews settings saved successfully.';
      setSectionStatus('reviews', { type: 'success', message: msg });
      showToast(msg, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save Google Reviews settings.';
      setSectionStatus('reviews', { type: 'error', message: msg });
      showToast(msg, 'error');
    } finally {
      setSectionSaving('reviews', false);
    }
  };

  const renderSectionFeedback = (key: SettingsSectionKey) => {
    const item = status[key];
    if (!item) return null;
    return (
      <div
        role={item.type === 'error' ? 'alert' : 'status'}
        className={`mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
          item.type === 'success'
            ? 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]'
            : 'border-[#F3CACA] bg-[#FDF1F1] text-[#9F2B2B]'
        }`}
      >
        {item.type === 'success' ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#548B55]" />
        ) : (
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <span>{item.message}</span>
      </div>
    );
  };

  const inputClass =
    'w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15 disabled:bg-[#F3F8F1]/60';

  const saveBtnClass =
    'btn-accent inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-medium shadow-xs disabled:opacity-60 sm:text-sm';

  return (
    <StaffLayout
      title="Settings"
      subtitle="Each section saves independently without affecting other settings"
    >
      {loading ? (
        <div className="flex items-center justify-center py-20 text-sm text-[#747B74]">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#548B55]" />
          Loading settings...
        </div>
      ) : (
        <div className="mx-auto max-w-4xl space-y-6">
          {!isAdmin && (
            <div className="rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] px-4 py-3 text-xs text-[#8A5A10]">
              You are viewing settings in read-only mode. Only administrators can save changes.
            </div>
          )}

          {/* 1. Restaurant Branding */}
          <form
            onSubmit={(e) => void handleSaveBranding(e)}
            noValidate
            className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F8F1] text-[#548B55]">
                  <Palette className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                    Restaurant Branding
                  </h2>
                  <p className="mt-0.5 text-xs text-[#747B74]">
                    Updates the display name, logo, and contact info across the entire app.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="setting-restaurant-name"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Restaurant Name *
                </label>
                <input
                  id="setting-restaurant-name"
                  type="text"
                  maxLength={100}
                  disabled={!isAdmin}
                  value={restaurantName}
                  onChange={(e) => {
                    setRestaurantName(e.target.value);
                    clearSectionStatus('branding');
                  }}
                  placeholder="Enter your restaurant name"
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor="setting-phone"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Phone
                </label>
                <input
                  id="setting-phone"
                  type="text"
                  disabled={!isAdmin}
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    clearSectionStatus('branding');
                  }}
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="setting-tagline"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Tagline
                </label>
                <input
                  id="setting-tagline"
                  type="text"
                  disabled={!isAdmin}
                  value={tagline}
                  onChange={(e) => {
                    setTagline(e.target.value);
                    clearSectionStatus('branding');
                  }}
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="setting-address"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Address
                </label>
                <input
                  id="setting-address"
                  type="text"
                  disabled={!isAdmin}
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    clearSectionStatus('branding');
                  }}
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor="setting-opening-hours"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Opening Hours
                </label>
                <input
                  id="setting-opening-hours"
                  type="text"
                  disabled={!isAdmin}
                  value={openingHours}
                  onChange={(e) => {
                    setOpeningHours(e.target.value);
                    clearSectionStatus('branding');
                  }}
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor="setting-logo-url"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Logo URL
                </label>
                <div className="flex gap-2">
                  <input
                    id="setting-logo-url"
                    type="url"
                    disabled={!isAdmin}
                    value={logoUrl}
                    onChange={(e) => {
                      setLogoUrl(e.target.value);
                      clearSectionStatus('branding');
                    }}
                    placeholder="https://..."
                    className={inputClass}
                  />
                  {isAdmin && (
                    <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-[#D5E6D2] bg-[#F3F8F1] px-3 py-2 text-xs font-medium text-[#244B32]">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingLogo ? '...' : 'Upload'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleLogoUpload}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-2 block text-xs font-medium text-[#5C635C]">
                  Accent Color
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_PRESETS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      disabled={!isAdmin}
                      onClick={() => {
                        setAccentColor(preset.value);
                        clearSectionStatus('branding');
                      }}
                      className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                        accentColor.toUpperCase() === preset.value.toUpperCase()
                          ? 'border-[#244B32] bg-[#F3F8F1] text-[#244B32]'
                          : 'border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C]'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full"
                        style={{ backgroundColor: preset.value }}
                      />
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {restaurantIdentity && (
              <div className="mt-4 rounded-xl border border-[#EEF3EC] bg-[#FAFDF9] px-3.5 py-2.5 text-[11px] text-[#5C635C]">
                Changing the display name preserves your existing URL slug
                {restaurantIdentity.slug ? (
                  <>
                    {' '}
                    (<code className="font-mono text-[#244B32]">{restaurantIdentity.slug}</code>)
                  </>
                ) : null}
                , restaurant ID, QR codes, and order history.
              </div>
            )}

            {renderSectionFeedback('branding')}

            {isAdmin && (
              <div className="mt-5 flex justify-end border-t border-[#EEF3EC] pt-4">
                <button
                  type="submit"
                  disabled={saving.branding || uploadingLogo}
                  className={saveBtnClass}
                >
                  {saving.branding ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save Branding
                </button>
              </div>
            )}
          </form>

          {/* 2. Order Features */}
          <form
            onSubmit={(e) => void handleSaveOrderFeatures(e)}
            noValidate
            className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F8F1] text-[#548B55]">
                <ShoppingBag className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                  Order Features
                </h2>
                <p className="mt-0.5 text-xs text-[#747B74]">
                  Control taxes, service charges, ordering channels, waiter calls, and table PIN verification.
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="setting-tax"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Tax (%)
                </label>
                <input
                  id="setting-tax"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  disabled={!isAdmin}
                  value={taxPercent}
                  onChange={(e) => {
                    setTaxPercent(e.target.value);
                    clearSectionStatus('orders');
                  }}
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor="setting-service-charge"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Service Charge (%)
                </label>
                <input
                  id="setting-service-charge"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  disabled={!isAdmin}
                  value={serviceChargePercent}
                  onChange={(e) => {
                    setServiceChargePercent(e.target.value);
                    clearSectionStatus('orders');
                  }}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                ['Accepting Online Orders', isAcceptingOrders, setIsAcceptingOrders],
                ['Dine-In Ordering Enabled', dineInEnabled, setDineInEnabled],
                ['Takeaway Ordering Enabled', takeawayEnabled, setTakeawayEnabled],
                ['One-Tap Waiter Calling Enabled', waiterCallsEnabled, setWaiterCallsEnabled],
              ].map(([label, val, setter]) => (
                <label
                  key={label as string}
                  className="flex cursor-pointer items-center justify-between rounded-xl border border-[#E5EDE3] bg-[#FAFDF9] px-4 py-3 text-sm text-[#252A25]"
                >
                  <span>{label as string}</span>
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={val as boolean}
                    onChange={(e) => {
                      (setter as React.Dispatch<React.SetStateAction<boolean>>)(e.target.checked);
                      clearSectionStatus('orders');
                    }}
                    className="h-4 w-4 rounded border-[#C9D6C6] accent-[#548B55]"
                  />
                </label>
              ))}
            </div>

            {pinSupported && (
              <div className="mt-5 grid grid-cols-1 gap-4 rounded-xl border border-[#E5EDE3] bg-[#F3F8F1]/60 p-4 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-[#252A25]">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={requireTablePin}
                    onChange={(e) => {
                      setRequireTablePin(e.target.checked);
                      clearSectionStatus('orders');
                    }}
                    className="h-4 w-4 rounded accent-[#548B55]"
                  />
                  Require Dine-In Verification PIN
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={tablePinCode}
                  onChange={(e) => {
                    setTablePinCode(e.target.value.toUpperCase());
                    clearSectionStatus('orders');
                  }}
                  placeholder="4–12 char PIN"
                  maxLength={12}
                  className={inputClass}
                />
              </div>
            )}

            {renderSectionFeedback('orders')}

            {isAdmin && (
              <div className="mt-5 flex justify-end border-t border-[#EEF3EC] pt-4">
                <button type="submit" disabled={saving.orders} className={saveBtnClass}>
                  {saving.orders ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save Order Features
                </button>
              </div>
            )}
          </form>

          {/* 3. Online Payments */}
          <form
            onSubmit={(e) => void handleSaveOnlinePayments(e)}
            noValidate
            className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F8F1] text-[#548B55]">
                <CreditCard className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                  Online Payments
                </h2>
                <p className="mt-0.5 text-xs text-[#747B74]">
                  Displayed at checkout when customers select Easypaisa or Bank Transfer.
                </p>
              </div>
            </div>

            <label className="mt-5 flex cursor-pointer items-center justify-between rounded-xl border border-[#E5EDE3] bg-[#FAFDF9] px-4 py-3 text-sm text-[#252A25]">
              <span>Online Payments Enabled (Easypaisa / Bank Transfer)</span>
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={onlinePaymentsEnabled}
                onChange={(e) => {
                  setOnlinePaymentsEnabled(e.target.checked);
                  clearSectionStatus('payments');
                }}
                className="h-4 w-4 rounded border-[#C9D6C6] accent-[#548B55]"
              />
            </label>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="setting-ep-title"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Easypaisa Account Title
                </label>
                <input
                  id="setting-ep-title"
                  type="text"
                  disabled={!isAdmin}
                  value={easypaisaTitle}
                  onChange={(e) => {
                    setEasypaisaTitle(e.target.value);
                    clearSectionStatus('payments');
                  }}
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor="setting-ep-number"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Easypaisa Mobile Number
                </label>
                <input
                  id="setting-ep-number"
                  type="text"
                  disabled={!isAdmin}
                  value={easypaisaNumber}
                  onChange={(e) => {
                    setEasypaisaNumber(e.target.value);
                    clearSectionStatus('payments');
                  }}
                  placeholder="03XXXXXXXXX"
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor="setting-bank-name"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Bank Name
                </label>
                <input
                  id="setting-bank-name"
                  type="text"
                  disabled={!isAdmin}
                  value={bankName}
                  onChange={(e) => {
                    setBankName(e.target.value);
                    clearSectionStatus('payments');
                  }}
                  placeholder="e.g. Meezan Bank"
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor="setting-bank-title"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Bank Account Title
                </label>
                <input
                  id="setting-bank-title"
                  type="text"
                  disabled={!isAdmin}
                  value={bankTitle}
                  onChange={(e) => {
                    setBankTitle(e.target.value);
                    clearSectionStatus('payments');
                  }}
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor="setting-bank-number"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Bank Account Number
                </label>
                <input
                  id="setting-bank-number"
                  type="text"
                  disabled={!isAdmin}
                  value={bankNumber}
                  onChange={(e) => {
                    setBankNumber(e.target.value);
                    clearSectionStatus('payments');
                  }}
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor="setting-bank-iban"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  IBAN
                </label>
                <input
                  id="setting-bank-iban"
                  type="text"
                  disabled={!isAdmin}
                  value={bankIban}
                  onChange={(e) => {
                    setBankIban(e.target.value);
                    clearSectionStatus('payments');
                  }}
                  placeholder="PK..."
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="setting-payment-instructions"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Payment Instructions
                </label>
                <textarea
                  id="setting-payment-instructions"
                  rows={2}
                  disabled={!isAdmin}
                  value={paymentInstructions}
                  onChange={(e) => {
                    setPaymentInstructions(e.target.value);
                    clearSectionStatus('payments');
                  }}
                  className={inputClass}
                />
              </div>
            </div>

            {renderSectionFeedback('payments')}

            {isAdmin && (
              <div className="mt-5 flex justify-end border-t border-[#EEF3EC] pt-4">
                <button type="submit" disabled={saving.payments} className={saveBtnClass}>
                  {saving.payments ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save Online Payments
                </button>
              </div>
            )}
          </form>

          {/* 4. Google Reviews */}
          <form
            onSubmit={(e) => void handleSaveReviews(e)}
            noValidate
            className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F8F1] text-[#548B55]">
                <Star className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                  Google Reviews
                </h2>
                <p className="mt-0.5 text-xs text-[#747B74]">
                  Manage customer feedback collection, your Google review link, and checkout WhatsApp consent text.
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[#E5EDE3] bg-[#FAFDF9] px-4 py-3 text-sm text-[#252A25]">
                <span>Customer Reviews Enabled</span>
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={reviewsEnabled}
                  onChange={(e) => {
                    setReviewsEnabled(e.target.checked);
                    clearSectionStatus('reviews');
                  }}
                  className="h-4 w-4 rounded border-[#C9D6C6] accent-[#548B55]"
                />
              </label>

              <div>
                <label
                  htmlFor="setting-google-review-url"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Google Business Review URL
                </label>
                <input
                  id="setting-google-review-url"
                  type="url"
                  disabled={!isAdmin}
                  value={googleReviewUrl}
                  onChange={(e) => {
                    setGoogleReviewUrl(e.target.value);
                    clearSectionStatus('reviews');
                  }}
                  placeholder="https://g.page/r/..."
                  className={inputClass}
                />
                <p className="mt-1 text-[11px] text-[#747B74]">
                  Shown as a separate &ldquo;Review us on Google&rdquo; button equally to all guests.
                </p>
              </div>

              <div>
                <label
                  htmlFor="setting-marketing-consent"
                  className="mb-1 block text-xs font-medium text-[#5C635C]"
                >
                  Checkout Marketing Consent Text
                </label>
                <textarea
                  id="setting-marketing-consent"
                  rows={2}
                  disabled={!isAdmin}
                  value={marketingConsentLabel}
                  onChange={(e) => {
                    setMarketingConsentLabel(e.target.value);
                    clearSectionStatus('reviews');
                  }}
                  className={inputClass}
                />
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-[#D5E6D2] bg-[#F3F8F1]/70 p-4 text-xs text-[#244B32]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#548B55]" />
                <div>
                  <p className="font-medium">Free Manual WhatsApp Web Campaigns Enabled</p>
                  <p className="mt-0.5 text-[#5C635C]">
                    Campaigns in Customers &amp; Marketing use official <code>wa.me</code>{' '}
                    click-to-chat links with your own WhatsApp Web browser session. No paid APIs,
                    messaging tokens, or server secrets are required.
                  </p>
                </div>
              </div>
            </div>

            {renderSectionFeedback('reviews')}

            {isAdmin && (
              <div className="mt-5 flex justify-end border-t border-[#EEF3EC] pt-4">
                <button type="submit" disabled={saving.reviews} className={saveBtnClass}>
                  {saving.reviews ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save Google Reviews
                </button>
              </div>
            )}
          </form>
        </div>
      )}
    </StaffLayout>
  );
}
