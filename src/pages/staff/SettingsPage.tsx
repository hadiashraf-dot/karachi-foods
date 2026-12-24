import { useCallback, useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { TableRowsSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { fetchRestaurantSettings, updateRestaurantSettings } from '../../services/staffService';
import { uploadImageToStorage } from '../../services/storageService';
import { getReadableError } from '../../services/supabase';
import { sanitizeImageUrl } from '../../lib/validation';
import type { RestaurantSettings } from '../../types/database';

export function SettingsPage() {
  const { profile, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [form, setForm] = useState<RestaurantSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    if (!profile?.restaurant_id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchRestaurantSettings(profile.restaurant_id);
      setForm(data);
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
      showToast('Logo uploaded. Save settings to apply.');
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
      const updated = await updateRestaurantSettings(profile.restaurant_id, {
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
      });
      setForm(updated);
      showToast('Restaurant settings saved.');
    } catch (err) {
      showToast(getReadableError(err, 'Unable to save settings.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <StaffLayout
      title="Restaurant Settings"
      subtitle="Configure Karachi Foods branding, contact details, charges, and ordering controls"
    >
      {error && (
        <div className="mb-5 rounded-xl border border-[#EBCACA] bg-[#FDF2F2] px-4 py-3 text-sm text-[#9B2C2C]">
          {error}
        </div>
      )}

      {loading || !form ? (
        <TableRowsSkeleton rows={5} />
      ) : (
        <form onSubmit={handleSave} className="max-w-3xl space-y-6">
          {/* Branding & Contact */}
          <section className="rounded-2xl border border-[#E6DDD1] bg-white p-6">
            <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
              Identity & Contact
            </h2>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-[#2C1C14]">
                  Restaurant Name *
                </label>
                <input
                  type="text"
                  required
                  disabled={!isAdmin}
                  value={form.restaurant_name}
                  onChange={(e) => setForm({ ...form, restaurant_name: e.target.value })}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none disabled:opacity-60"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-[#2C1C14]">
                  Restaurant Logo
                </label>
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  {sanitizeImageUrl(form.logo_url) && (
                    <img
                      src={sanitizeImageUrl(form.logo_url)!}
                      alt={form.restaurant_name}
                      referrerPolicy="no-referrer"
                      className="h-12 w-12 rounded-xl border border-[#E6DDD1] object-cover"
                    />
                  )}
                  <input
                    type="url"
                    disabled={!isAdmin}
                    value={form.logo_url || ''}
                    onChange={(e) => setForm({ ...form, logo_url: e.target.value })}
                    placeholder="https://... or upload logo"
                    className="min-h-[44px] min-w-[200px] flex-1 rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none disabled:opacity-60"
                  />
                  {isAdmin && (
                    <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#E6DDD1] bg-white px-4 text-xs font-medium text-[#2C1C14] hover:bg-[#F3EDE3]">
                      <Upload className="h-4 w-4 text-[#79523D]" />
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

              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">Contact Number</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm tabular-nums focus:border-[#79523D] focus:bg-white focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">Opening Hours</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={form.opening_hours}
                  onChange={(e) => setForm({ ...form, opening_hours: e.target.value })}
                  placeholder="12:30 PM – 12:30 AM"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none disabled:opacity-60"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-[#2C1C14]">Address</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none disabled:opacity-60"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-[#2C1C14]">Description</label>
                <textarea
                  rows={3}
                  disabled={!isAdmin}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 py-2.5 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>
          </section>

          {/* Currency & Charges */}
          <section className="rounded-2xl border border-[#E6DDD1] bg-white p-6">
            <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
              Currency & Charges
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">Currency</label>
                <input
                  type="text"
                  readOnly
                  value="PKR (Rs.)"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E6DDD1] bg-[#F3EDE3] px-3.5 text-sm font-medium text-[#6B584C]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">Tax (%)</label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  step="0.5"
                  disabled={!isAdmin}
                  value={form.tax_percent}
                  onChange={(e) => setForm({ ...form, tax_percent: Number(e.target.value) })}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm tabular-nums focus:border-[#79523D] focus:bg-white focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">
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
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm tabular-nums focus:border-[#79523D] focus:bg-white focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>
          </section>

          {/* Ordering Availability */}
          <section className="rounded-2xl border border-[#E6DDD1] bg-white p-6">
            <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
              Ordering Controls
            </h2>
            <div className="mt-4 space-y-3">
              <label className="flex items-center justify-between gap-4 rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-4 py-3">
                <div>
                  <span className="block text-sm font-medium text-[#2C1C14]">
                    Accepting Online Orders
                  </span>
                  <span className="text-xs text-[#6B584C]">
                    Pause all customer QR ordering temporarily when turned off.
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={form.is_accepting_orders}
                  onChange={(e) => setForm({ ...form, is_accepting_orders: e.target.checked })}
                  className="h-5 w-5 rounded border-[#C5A88E] text-[#79523D]"
                />
              </label>

              <label className="flex items-center justify-between gap-4 rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-4 py-3">
                <div>
                  <span className="block text-sm font-medium text-[#2C1C14]">
                    Dine-In Ordering Enabled
                  </span>
                  <span className="text-xs text-[#6B584C]">
                    Allow guests scanning table QR codes to order to their table.
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={form.dine_in_enabled}
                  onChange={(e) => setForm({ ...form, dine_in_enabled: e.target.checked })}
                  className="h-5 w-5 rounded border-[#C5A88E] text-[#79523D]"
                />
              </label>

              <label className="flex items-center justify-between gap-4 rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-4 py-3">
                <div>
                  <span className="block text-sm font-medium text-[#2C1C14]">
                    Takeaway Ordering Enabled
                  </span>
                  <span className="text-xs text-[#6B584C]">
                    Allow counter pickup orders with phone verification.
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={form.takeaway_enabled}
                  onChange={(e) => setForm({ ...form, takeaway_enabled: e.target.checked })}
                  className="h-5 w-5 rounded border-[#C5A88E] text-[#79523D]"
                />
              </label>
            </div>
          </section>

          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || uploading}
                className="min-h-[48px] rounded-xl bg-[#79523D] px-7 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#664432] disabled:opacity-60"
              >
                {saving ? 'Saving Settings...' : 'Save Settings'}
              </button>
            </div>
          )}
        </form>
      )}
    </StaffLayout>
  );
}
