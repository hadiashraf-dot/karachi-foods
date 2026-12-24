import { useCallback, useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, Upload } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { TableRowsSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import {
  ACCENT_PRESETS,
  normalizeHexColor,
  useBranding,
} from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import {
  fetchRestaurantSettings,
  fetchTablePin,
  saveTablePin,
  updateRestaurantSettings,
} from '../../services/staffService';
import { uploadImageToStorage } from '../../services/storageService';
import { getReadableError } from '../../services/supabase';
import { sanitizeImageUrl } from '../../lib/validation';
import type { RestaurantSettings } from '../../types/database';

export function SettingsPage() {
  const { profile, isAdmin } = useAuth();
  const { applySettings } = useBranding();
  const { showToast } = useToast();

  const [form, setForm] = useState<RestaurantSettings | null>(null);
  const [pinSupported, setPinSupported] = useState(true);
  const [requirePin, setRequirePin] = useState(false);
  const [pinCode, setPinCode] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    if (!profile?.restaurant_id) return;
    setLoading(true);
    setError(null);
    try {
      const [data, pinRes] = await Promise.all([
        fetchRestaurantSettings(profile.restaurant_id),
        fetchTablePin(profile.restaurant_id),
      ]);
      setForm({
        ...data,
        tagline: data.tagline || '',
        accent_color: normalizeHexColor(data.accent_color),
      });
      setPinSupported(pinRes.supported);
      setRequirePin(pinRes.config.require_table_pin);
      setPinCode(pinRes.config.pin_code || '');
    } catch (err) {
      setError(getReadableError(err, 'Unable to load settings.'));
    } finally {
      setLoading(false);
    }
  }, [profile?.restaurant_id]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !form) return;
    setUploading(true);
    try {
      const url = await uploadImageToStorage(file, 'branding');
      setForm({ ...form, logo_url: url });
      showToast('Logo uploaded. Save settings to apply everywhere.');
    } catch (err) {
      showToast(getReadableError(err, 'Logo upload failed.'), 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.restaurant_id || !form || !isAdmin) return;

    setSaving(true);
    try {
      const corePatch = {
        restaurant_name: form.restaurant_name.trim(),
        logo_url: form.logo_url?.trim() || null,
        address: form.address.trim(),
        phone: form.phone.trim(),
        description: form.description.trim(),
        opening_hours: form.opening_hours.trim(),
        tax_percent: Math.max(0, Math.min(50, Number(form.tax_percent) || 0)),
        service_charge_percent: Math.max(0, Math.min(30, Number(form.service_charge_percent) || 0)),
        is_accepting_orders: form.is_accepting_orders,
        dine_in_enabled: form.dine_in_enabled,
        takeaway_enabled: form.takeaway_enabled,
      };

      const extendedPatch = {
        ...corePatch,
        tagline: (form.tagline || '').trim() || null,
        accent_color: normalizeHexColor(form.accent_color),
      };

      let updated: RestaurantSettings;
      try {
        updated = await updateRestaurantSettings(profile.restaurant_id, extendedPatch);
      } catch (innerErr) {
        const msg = innerErr instanceof Error ? innerErr.message : '';
        // Backwards compatible if tagline/accent_color migration has not been run yet
        if (/tagline|accent_color|column .* does not exist/i.test(msg)) {
          updated = await updateRestaurantSettings(profile.restaurant_id, corePatch);
          showToast('Core settings saved. Run the branding migration to persist tagline & accent color.', 'info');
        } else {
          throw innerErr;
        }
      }

      setForm({
        ...updated,
        tagline: updated.tagline ?? form.tagline ?? '',
        accent_color: normalizeHexColor(updated.accent_color ?? form.accent_color),
      });
      // Immediately push updated name, logo, tagline, accent, title & favicon across entire app
      applySettings({
        ...updated,
        tagline: updated.tagline ?? form.tagline ?? '',
        accent_color: normalizeHexColor(updated.accent_color ?? form.accent_color),
      });
      showToast('Restaurant branding and settings updated live.');
    } catch (err) {
      showToast(getReadableError(err, 'Unable to save settings.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePin = async () => {
    if (!profile?.restaurant_id || !isAdmin) return;
    if (requirePin && pinCode.trim().length < 4) {
      showToast('Table verification PIN must be at least 4 characters.', 'error');
      return;
    }
    setSavingPin(true);
    try {
      const next = await saveTablePin(
        profile.restaurant_id,
        requirePin,
        pinCode.trim() || null
      );
      setRequirePin(next.require_table_pin);
      setPinCode(next.pin_code || '');
      if (form) {
        const updatedForm = { ...form, require_table_pin: next.require_table_pin };
        setForm(updatedForm);
        applySettings(updatedForm);
      }
      showToast(
        next.require_table_pin
          ? 'Dine-in table verification PIN enabled.'
          : 'Dine-in table verification PIN disabled.'
      );
    } catch (err) {
      showToast(getReadableError(err, 'Failed to update table verification PIN.'), 'error');
    } finally {
      setSavingPin(false);
    }
  };

  return (
    <StaffLayout
      title="Settings & Branding"
      subtitle="Central source for restaurant identity, logo, colors, charges, and anti-spam security"
    >
      {error && (
        <div className="mb-5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading || !form ? (
        <TableRowsSkeleton rows={5} />
      ) : (
        <div className="max-w-3xl space-y-6">
          <form onSubmit={handleSave} className="space-y-6">
            {/* Restaurant Branding */}
            <section className="rounded-2xl border border-[#27272E] bg-[#141417] p-6">
              <h2 className="font-display text-base font-bold text-[#F5F5F4]">
                Restaurant Branding
              </h2>
              <p className="mt-1 text-xs text-[#71717A]">
                Changes sync automatically to the admin sidebar, customer menu, receipts, order tracking, browser tab title, and favicon.
              </p>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#D4D4D8]">
                    Restaurant Name *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={form.restaurant_name}
                    onChange={(e) => setForm({ ...form, restaurant_name: e.target.value })}
                    className="ring-accent mt-1.5 min-h-[44px] w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 text-sm text-[#F5F5F4] focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#D4D4D8]">
                    Tagline
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={form.tagline || ''}
                    onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                    placeholder="Authentic charcoal BBQ, karahi & freshly baked naan."
                    className="ring-accent mt-1.5 min-h-[44px] w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 text-sm text-[#F5F5F4] placeholder:text-[#71717A] focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#D4D4D8]">
                    Restaurant Logo
                  </label>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3">
                    {sanitizeImageUrl(form.logo_url) && (
                      <img
                        src={sanitizeImageUrl(form.logo_url)!}
                        alt={form.restaurant_name}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 rounded-xl border border-[#35353E] bg-[#0B0B0D] object-cover"
                      />
                    )}
                    <input
                      type="url"
                      disabled={!isAdmin}
                      value={form.logo_url || ''}
                      onChange={(e) => setForm({ ...form, logo_url: e.target.value })}
                      placeholder="https://... or upload logo"
                      className="ring-accent min-h-[44px] min-w-[200px] flex-1 rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 text-sm text-[#F5F5F4] placeholder:text-[#71717A] focus:outline-none disabled:opacity-60"
                    />
                    {isAdmin && (
                      <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#35353E] bg-[#1C1C21] px-4 text-xs font-semibold text-[#F5F5F4] hover:bg-[#222228]">
                        <Upload className="h-4 w-4 text-accent" />
                        <span>{uploading ? 'Uploading...' : 'Upload Logo'}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          onChange={handleLogoUpload}
                          disabled={uploading}
                          className="sr-only"
                        />
                      </label>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#D4D4D8]">
                    Accent Color
                  </label>
                  <div className="mt-2 flex flex-wrap items-center gap-2.5">
                    {ACCENT_PRESETS.map((preset) => {
                      const active = normalizeHexColor(form.accent_color) === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          disabled={!isAdmin}
                          onClick={() => setForm({ ...form, accent_color: preset.value })}
                          className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors ${
                            active
                              ? 'border-[#F5F5F4] bg-[#1C1C21] text-[#F5F5F4]'
                              : 'border-[#27272E] bg-[#0B0B0D] text-[#A1A1AA] hover:border-[#35353E]'
                          }`}
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-white/20"
                            style={{ backgroundColor: preset.value }}
                          />
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                    <input
                      type="color"
                      aria-label="Custom accent color"
                      disabled={!isAdmin}
                      value={normalizeHexColor(form.accent_color)}
                      onChange={(e) => setForm({ ...form, accent_color: e.target.value })}
                      className="h-9 w-11 cursor-pointer rounded-lg border border-[#35353E] bg-[#0B0B0D] p-0.5"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#D4D4D8]">Contact Number</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="ring-accent mt-1.5 min-h-[44px] w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 text-sm text-[#F5F5F4] tabular-nums focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#D4D4D8]">Opening Hours</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={form.opening_hours}
                    onChange={(e) => setForm({ ...form, opening_hours: e.target.value })}
                    placeholder="12:30 PM – 12:30 AM"
                    className="ring-accent mt-1.5 min-h-[44px] w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 text-sm text-[#F5F5F4] focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#D4D4D8]">Address</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="ring-accent mt-1.5 min-h-[44px] w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 text-sm text-[#F5F5F4] focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#D4D4D8]">Description</label>
                  <textarea
                    rows={3}
                    disabled={!isAdmin}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    className="ring-accent mt-1.5 w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 py-2.5 text-sm text-[#F5F5F4] focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>
            </section>

            {/* Currency & Charges */}
            <section className="rounded-2xl border border-[#27272E] bg-[#141417] p-6">
              <h2 className="font-display text-base font-bold text-[#F5F5F4]">
                Currency &amp; Charges
              </h2>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-sm font-medium text-[#D4D4D8]">Currency</label>
                  <input
                    type="text"
                    readOnly
                    value="PKR (Rs.)"
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#27272E] bg-[#1C1C21] px-3.5 text-sm font-medium text-[#A1A1AA]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#D4D4D8]">Tax (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="50"
                    step="0.5"
                    disabled={!isAdmin}
                    value={form.tax_percent}
                    onChange={(e) => setForm({ ...form, tax_percent: Number(e.target.value) })}
                    className="ring-accent mt-1.5 min-h-[44px] w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 text-sm text-[#F5F5F4] tabular-nums focus:outline-none disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#D4D4D8]">
                    Service Charge (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="30"
                    step="0.5"
                    disabled={!isAdmin}
                    value={form.service_charge_percent}
                    onChange={(e) =>
                      setForm({ ...form, service_charge_percent: Number(e.target.value) })
                    }
                    className="ring-accent mt-1.5 min-h-[44px] w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 text-sm text-[#F5F5F4] tabular-nums focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>
            </section>

            {/* Ordering Controls */}
            <section className="rounded-2xl border border-[#27272E] bg-[#141417] p-6">
              <h2 className="font-display text-base font-bold text-[#F5F5F4]">
                Ordering Controls
              </h2>
              <div className="mt-4 space-y-3">
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#27272E] bg-[#0B0B0D] px-4 py-3.5">
                  <div>
                    <span className="block text-sm font-medium text-[#F5F5F4]">
                      Accepting Online Orders
                    </span>
                    <span className="text-xs text-[#71717A]">
                      Pause all customer QR ordering temporarily when turned off.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={form.is_accepting_orders}
                    onChange={(e) => setForm({ ...form, is_accepting_orders: e.target.checked })}
                    className="h-5 w-5 rounded border-[#35353E] accent-[var(--accent)]"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#27272E] bg-[#0B0B0D] px-4 py-3.5">
                  <div>
                    <span className="block text-sm font-medium text-[#F5F5F4]">
                      Dine-In Ordering Enabled
                    </span>
                    <span className="text-xs text-[#71717A]">
                      Allow guests scanning table QR codes to order to their table.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={form.dine_in_enabled}
                    onChange={(e) => setForm({ ...form, dine_in_enabled: e.target.checked })}
                    className="h-5 w-5 rounded border-[#35353E] accent-[var(--accent)]"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#27272E] bg-[#0B0B0D] px-4 py-3.5">
                  <div>
                    <span className="block text-sm font-medium text-[#F5F5F4]">
                      Takeaway Ordering Enabled
                    </span>
                    <span className="text-xs text-[#71717A]">
                      Allow counter pickup orders with phone verification.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={form.takeaway_enabled}
                    onChange={(e) => setForm({ ...form, takeaway_enabled: e.target.checked })}
                    className="h-5 w-5 rounded border-[#35353E] accent-[var(--accent)]"
                  />
                </label>
              </div>
            </section>

            {isAdmin && (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className="min-h-[46px] rounded-xl bg-accent px-7 py-3 text-sm font-bold text-accent-ink transition-colors disabled:opacity-50"
                >
                  {saving ? 'Saving Settings...' : 'Save Branding & Settings'}
                </button>
              </div>
            )}
          </form>

          {/* Dine-In Table Verification PIN (stored privately via RLS RPCs) */}
          <section className="rounded-2xl border border-[#27272E] bg-[#141417] p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <KeyRound className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base font-bold text-[#F5F5F4]">
                  Dine-In Table Verification PIN
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
                  Helps prevent remote fake orders from publicly shared QR codes. When enabled, dine-in guests must enter this PIN (takeaway orders bypass it). The PIN is stored privately and never exposed in public settings.
                </p>
              </div>
            </div>

            {!pinSupported ? (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Run <code className="font-mono">supabase/migrations/20261224_kds_branding_antispam.sql</code> in Supabase SQL Editor to enable private server-side table PIN verification and rate limiting.
                </span>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#27272E] bg-[#0B0B0D] px-4 py-3.5">
                  <div>
                    <span className="block text-sm font-medium text-[#F5F5F4]">
                      Require PIN for Dine-In Orders
                    </span>
                    <span className="text-xs text-[#71717A]">
                      Staff share the current PIN with seated guests.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={requirePin}
                    onChange={(e) => setRequirePin(e.target.checked)}
                    className="h-5 w-5 rounded border-[#35353E] accent-[var(--accent)]"
                  />
                </label>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label className="block text-sm font-medium text-[#D4D4D8]">
                      Active Table PIN (4–12 characters)
                    </label>
                    <input
                      type="text"
                      maxLength={12}
                      disabled={!isAdmin}
                      value={pinCode}
                      onChange={(e) => setPinCode(e.target.value)}
                      placeholder="e.g. 4829"
                      className="ring-accent mt-1.5 min-h-[44px] w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 font-mono text-sm tracking-widest text-[#F5F5F4] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#71717A] focus:outline-none disabled:opacity-60"
                    />
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={savingPin}
                      onClick={() => void handleSavePin()}
                      className="min-h-[44px] rounded-xl border border-accent-soft bg-accent-soft px-5 text-xs font-bold text-accent transition-colors hover:border-accent disabled:opacity-50 whitespace-nowrap"
                    >
                      {savingPin ? 'Saving PIN...' : 'Update PIN Policy'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </StaffLayout>
  );
}
