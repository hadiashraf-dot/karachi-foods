import React, { useEffect, useState } from 'react';
import { Loader2, Save, ShieldCheck, Upload } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { useAuth } from '../../context/AuthContext';
import { ACCENT_PRESETS, useBranding } from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import {
  fetchRestaurantSettings,
  fetchTablePin,
  saveTablePin,
  updateRestaurantSettings,
} from '../../services/staffService';
import { uploadImageToStorage } from '../../services/storageService';

export function SettingsPage() {
  const { profile, isAdmin } = useAuth();
  const { applySettings } = useBranding();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // Core branding
  const [restaurantName, setRestaurantName] = useState('');
  const [tagline, setTagline] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [accentColor, setAccentColor] = useState('#548B55');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [description, setDescription] = useState('');
  const [openingHours, setOpeningHours] = useState('');
  const [taxPercent, setTaxPercent] = useState('0');
  const [serviceChargePercent, setServiceChargePercent] = useState('0');
  const [isAcceptingOrders, setIsAcceptingOrders] = useState(true);
  const [dineInEnabled, setDineInEnabled] = useState(true);
  const [takeawayEnabled, setTakeawayEnabled] = useState(true);

  // Table PIN
  const [pinSupported, setPinSupported] = useState(false);
  const [requireTablePin, setRequireTablePin] = useState(false);
  const [tablePinCode, setTablePinCode] = useState('');

  // Extended settings
  const [googleReviewUrl, setGoogleReviewUrl] = useState('');
  const [easypaisaTitle, setEasypaisaTitle] = useState('');
  const [easypaisaNumber, setEasypaisaNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankTitle, setBankTitle] = useState('');
  const [bankNumber, setBankNumber] = useState('');
  const [bankIban, setBankIban] = useState('');
  const [paymentInstructions, setPaymentInstructions] = useState('');
  const [onlinePaymentsEnabled, setOnlinePaymentsEnabled] = useState(true);
  const [reviewsEnabled, setReviewsEnabled] = useState(true);
  const [waiterCallsEnabled, setWaiterCallsEnabled] = useState(true);
  const [marketingConsentLabel, setMarketingConsentLabel] = useState('');

  useEffect(() => {
    if (!profile?.restaurant_id) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const [s, pinRes] = await Promise.all([
          fetchRestaurantSettings(profile.restaurant_id),
          fetchTablePin(profile.restaurant_id),
        ]);
        if (!active) return;
        setRestaurantName(s.restaurant_name || '');
        setTagline(s.tagline || '');
        setLogoUrl(s.logo_url || '');
        setAccentColor(s.accent_color || '#548B55');
        setAddress(s.address || '');
        setPhone(s.phone || '');
        setDescription(s.description || '');
        setOpeningHours(s.opening_hours || '');
        setTaxPercent(String(s.tax_percent ?? 0));
        setServiceChargePercent(String(s.service_charge_percent ?? 0));
        setIsAcceptingOrders(s.is_accepting_orders !== false);
        setDineInEnabled(s.dine_in_enabled !== false);
        setTakeawayEnabled(s.takeaway_enabled !== false);

        setPinSupported(pinRes.supported);
        setRequireTablePin(pinRes.config.require_table_pin);
        setTablePinCode(pinRes.config.pin_code || '');

        setGoogleReviewUrl(s.google_review_url || '');
        setEasypaisaTitle(s.easypaisa_account_title || '');
        setEasypaisaNumber(s.easypaisa_account_number || '');
        setBankName(s.bank_name || '');
        setBankTitle(s.bank_account_title || '');
        setBankNumber(s.bank_account_number || '');
        setBankIban(s.bank_iban || '');
        setPaymentInstructions(s.payment_instructions || '');
        setOnlinePaymentsEnabled(s.online_payments_enabled !== false);
        setReviewsEnabled(s.reviews_enabled !== false);
        setWaiterCallsEnabled(s.waiter_calls_enabled !== false);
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
    try {
      const url = await uploadImageToStorage(file, 'branding');
      setLogoUrl(url);
      showToast('Logo uploaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Logo upload failed.', 'error');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.restaurant_id || !isAdmin) return;
    setSaving(true);
    try {
      const updated = await updateRestaurantSettings(profile.restaurant_id, {
        restaurant_name: restaurantName.trim(),
        tagline: tagline.trim() || null,
        logo_url: logoUrl.trim() || null,
        accent_color: accentColor,
        address: address.trim(),
        phone: phone.trim(),
        description: description.trim(),
        opening_hours: openingHours.trim(),
        tax_percent: Math.max(0, Number(taxPercent) || 0),
        service_charge_percent: Math.max(0, Number(serviceChargePercent) || 0),
        is_accepting_orders: isAcceptingOrders,
        dine_in_enabled: dineInEnabled,
        takeaway_enabled: takeawayEnabled,
        google_review_url: googleReviewUrl.trim() || null,
        easypaisa_account_title: easypaisaTitle.trim() || null,
        easypaisa_account_number: easypaisaNumber.trim() || null,
        bank_name: bankName.trim() || null,
        bank_account_title: bankTitle.trim() || null,
        bank_account_number: bankNumber.trim() || null,
        bank_iban: bankIban.trim() || null,
        payment_instructions: paymentInstructions.trim() || null,
        online_payments_enabled: onlinePaymentsEnabled,
        reviews_enabled: reviewsEnabled,
        waiter_calls_enabled: waiterCallsEnabled,
        marketing_consent_label: marketingConsentLabel.trim() || null,
      });

      if (pinSupported) {
        await saveTablePin(profile.restaurant_id, requireTablePin, tablePinCode || null);
      }

      applySettings(updated);
      showToast('Settings saved successfully.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15 disabled:bg-[#F3F8F1]/60';

  return (
    <StaffLayout
      title="Settings"
      subtitle="Branding, online payments, Google reviews, waiter calls, and ordering controls"
    >
      {loading ? (
        <div className="flex items-center justify-center py-20 text-sm text-[#747B74]">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#548B55]" />
          Loading settings...
        </div>
      ) : (
        <form onSubmit={handleSave} className="mx-auto max-w-4xl space-y-6">
          {!isAdmin && (
            <div className="rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] px-4 py-3 text-xs text-[#8A5A10]">
              You are viewing settings in read-only mode. Only administrators can save changes.
            </div>
          )}

          {/* Branding & Info */}
          <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs">
            <h2 className="font-heading text-lg font-semibold text-[#252A25]">
              Restaurant Branding
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Restaurant Name
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={restaurantName}
                  onChange={(e) => setRestaurantName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">Phone</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">Tagline</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">Address</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Opening Hours
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={openingHours}
                  onChange={(e) => setOpeningHours(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">Logo URL</label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    disabled={!isAdmin}
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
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
                      onClick={() => setAccentColor(preset.value)}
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
          </section>

          {/* Ordering & Features Toggles */}
          <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs">
            <h2 className="font-heading text-lg font-semibold text-[#252A25]">
              Ordering &amp; Feature Controls
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">Tax (%)</label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  disabled={!isAdmin}
                  value={taxPercent}
                  onChange={(e) => setTaxPercent(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Service Charge (%)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  disabled={!isAdmin}
                  value={serviceChargePercent}
                  onChange={(e) => setServiceChargePercent(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                ['Accepting Online Orders', isAcceptingOrders, setIsAcceptingOrders],
                ['Dine-In Ordering Enabled', dineInEnabled, setDineInEnabled],
                ['Takeaway Ordering Enabled', takeawayEnabled, setTakeawayEnabled],
                ['Online Payments (Easypaisa / Bank)', onlinePaymentsEnabled, setOnlinePaymentsEnabled],
                ['Customer Reviews Enabled', reviewsEnabled, setReviewsEnabled],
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
                    onChange={(e) =>
                      (setter as React.Dispatch<React.SetStateAction<boolean>>)(e.target.checked)
                    }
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
                    onChange={(e) => setRequireTablePin(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#548B55]"
                  />
                  Require Dine-In Verification PIN
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={tablePinCode}
                  onChange={(e) => setTablePinCode(e.target.value.toUpperCase())}
                  placeholder="4–12 char PIN"
                  maxLength={12}
                  className={inputClass}
                />
              </div>
            )}
          </section>

          {/* Payment Account Details */}
          <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs">
            <h2 className="font-heading text-lg font-semibold text-[#252A25]">
              Online Payment Accounts
            </h2>
            <p className="mt-1 text-xs text-[#747B74]">
              Displayed at checkout when customers select Easypaisa or Bank Transfer.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Easypaisa Account Title
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={easypaisaTitle}
                  onChange={(e) => setEasypaisaTitle(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Easypaisa Mobile Number
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={easypaisaNumber}
                  onChange={(e) => setEasypaisaNumber(e.target.value)}
                  placeholder="03XXXXXXXXX"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">Bank Name</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. Meezan Bank"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Bank Account Title
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={bankTitle}
                  onChange={(e) => setBankTitle(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Bank Account Number
                </label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={bankNumber}
                  onChange={(e) => setBankNumber(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">IBAN</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={bankIban}
                  onChange={(e) => setBankIban(e.target.value)}
                  placeholder="PK..."
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Payment Instructions
                </label>
                <textarea
                  rows={2}
                  disabled={!isAdmin}
                  value={paymentInstructions}
                  onChange={(e) => setPaymentInstructions(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          {/* Google Reviews & WhatsApp */}
          <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs">
            <h2 className="font-heading text-lg font-semibold text-[#252A25]">
              Google Reviews &amp; WhatsApp Consent
            </h2>
            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Google Business Review URL
                </label>
                <input
                  type="url"
                  disabled={!isAdmin}
                  value={googleReviewUrl}
                  onChange={(e) => setGoogleReviewUrl(e.target.value)}
                  placeholder="https://g.page/r/..."
                  className={inputClass}
                />
                <p className="mt-1 text-[11px] text-[#747B74]">
                  Shown as a separate &ldquo;Review us on Google&rdquo; button equally to all guests.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Checkout Marketing Consent Text
                </label>
                <textarea
                  rows={2}
                  disabled={!isAdmin}
                  value={marketingConsentLabel}
                  onChange={(e) => setMarketingConsentLabel(e.target.value)}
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
          </section>

          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="btn-accent inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-medium shadow-sm"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save Settings
              </button>
            </div>
          )}
        </form>
      )}
    </StaffLayout>
  );
}
