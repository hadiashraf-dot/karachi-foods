import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Pencil, Plus, Printer, Trash2, X, AlertTriangle } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { TableRowsSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import {
  deleteTable,
  fetchAllTables,
  saveTable,
} from '../../services/staffService';
import { getReadableError } from '../../services/supabase';
import {
  buildTableMenuUrl,
  getPublicAppOrigin,
  isLocalhostOrigin,
} from '../../lib/format';
import type { RestaurantTable } from '../../types/database';

export function TablesPage() {
  const { profile, isAdmin } = useAuth();
  const { branding } = useBranding();
  const { showToast } = useToast();

  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RestaurantTable | null>(null);
  const [tableCode, setTableCode] = useState('');
  const [label, setLabel] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<RestaurantTable | null>(null);
  const [deleting, setDeleting] = useState(false);

  const publicOrigin = getPublicAppOrigin();
  const usingLocalhost = isLocalhostOrigin(publicOrigin);
  const restaurantName = branding.restaurantName;

  const loadData = useCallback(async () => {
    if (!profile?.restaurant_id) return;
    setLoading(true);
    setError(null);
    try {
      const rows = await fetchAllTables(profile.restaurant_id);
      setTables(rows);

      const generated: Record<string, string> = {};
      await Promise.all(
        rows.map(async (t) => {
          const url = buildTableMenuUrl(t.table_code);
          generated[t.id] = await QRCode.toDataURL(url, {
            width: 512,
            margin: 2,
            color: { dark: '#111111', light: '#FFFFFF' },
          });
        })
      );
      setQrMap(generated);
    } catch (err) {
      setError(getReadableError(err, 'Unable to load tables.'));
    } finally {
      setLoading(false);
    }
  }, [profile?.restaurant_id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreate = () => {
    const nextNum = String(tables.length + 1).padStart(2, '0');
    setEditing(null);
    setTableCode(nextNum);
    setLabel(`Table ${nextNum}`);
    setCapacity('4');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (table: RestaurantTable) => {
    setEditing(table);
    setTableCode(table.table_code);
    setLabel(table.label);
    setCapacity(String(table.capacity));
    setIsActive(table.is_active);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.restaurant_id || !tableCode.trim() || !label.trim()) return;
    setSaving(true);
    try {
      await saveTable(
        {
          restaurant_id: profile.restaurant_id,
          table_code: tableCode.trim(),
          label: label.trim(),
          capacity: Math.max(1, Number(capacity) || 4),
          is_active: isActive,
        },
        editing?.id
      );
      showToast(editing ? 'Table updated.' : 'Table created.');
      setModalOpen(false);
      await loadData();
    } catch (err) {
      showToast(getReadableError(err, 'Unable to save table.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadQr = (table: RestaurantTable) => {
    const dataUrl = qrMap[table.id];
    if (!dataUrl) return;
    const safeSlug = restaurantName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'restaurant';
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${safeSlug}-table-${table.table_code}-qr.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteTable(deleteTarget.id);
      showToast('Table removed.');
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      showToast(getReadableError(err, 'Failed to remove table.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const inputClass =
    'ring-accent mt-1.5 min-h-[42px] w-full rounded-xl border border-[#2D2A2E] bg-[#111112] px-3.5 text-sm text-[#F5F0E8] placeholder:text-[#7D7672] focus:outline-none';

  return (
    <StaffLayout
      title="Tables & QR Codes"
      subtitle="Generate, download, and print table-specific ordering QR codes"
      actions={
        <>
          {tables.length > 0 && (
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] px-4 py-2 text-sm font-medium text-[#F5F0E8] transition-colors hover:border-[#3F393D] hover:bg-[#242225] whitespace-nowrap"
            >
              <Printer className="h-4 w-4 text-copper" />
              <span className="hidden sm:inline">Print All</span>
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={openCreate}
              className="bg-accent inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-accent-ink transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Add Table
            </button>
          )}
        </>
      }
    >
      {usingLocalhost && (
        <div className="no-print mb-5 flex items-start gap-2.5 rounded-xl border border-copper-soft bg-copper-soft px-4 py-3 text-sm text-[#F5F0E8]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-copper" />
          <span>
            Set <code className="font-mono text-xs text-copper">VITE_APP_URL</code> to your deployed domain before printing QR codes so customers are not routed to localhost.
          </span>
        </div>
      )}

      {error && (
        <div className="no-print mb-5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <TableRowsSkeleton rows={6} />
      ) : tables.length === 0 ? (
        <div className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-10 text-center">
          <h2 className="font-display text-lg font-semibold text-[#F5F0E8]">No tables added yet</h2>
          <p className="mt-1 text-sm text-[#AAA4A0]">
            Add Tables 01–10 (or run <code className="font-mono text-xs text-copper">supabase/seed.sql</code>) to generate printable QR codes.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map((table) => {
            const targetUrl = buildTableMenuUrl(table.table_code);
            return (
              <div
                key={table.id}
                className="print-card flex flex-col items-center rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-5 text-center break-inside-avoid transition-colors hover:border-[#3F393D]"
              >
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-copper">
                  {restaurantName}
                </p>
                <h3 className="mt-1 font-display text-2xl font-semibold text-[#F5F0E8]">
                  {table.label}
                </h3>
                <p className="mt-0.5 text-xs text-[#AAA4A0]">
                  Seats {table.capacity} ·{' '}
                  <span className={table.is_active ? 'text-emerald-400' : 'text-rose-400'}>
                    {table.is_active ? 'Active' : 'Inactive'}
                  </span>
                </p>

                {qrMap[table.id] ? (
                  <div className="mt-4 rounded-xl bg-white p-2.5 shadow-sm ring-1 ring-black/10">
                    <img
                      src={qrMap[table.id]}
                      alt={`QR code for ${table.label}`}
                      className="h-44 w-44"
                    />
                  </div>
                ) : (
                  <div className="mt-4 h-48 w-48 animate-pulse rounded-xl bg-[#242225]" />
                )}

                <p className="mt-3 max-w-full truncate font-mono text-[11px] text-[#7D7672]">
                  {targetUrl}
                </p>

                <div className="no-print mt-4 flex w-full items-center justify-center gap-2 border-t border-[#2D2A2E] pt-4">
                  <button
                    type="button"
                    onClick={() => handleDownloadQr(table)}
                    className="bg-accent inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-accent-ink transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download PNG
                  </button>
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(table)}
                        aria-label={`Edit ${table.label}`}
                        className="flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-[#2D2A2E] bg-[#161517] text-[#AAA4A0] transition-colors hover:border-[#3F393D] hover:text-[#F5F0E8]"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(table)}
                        aria-label={`Delete ${table.label}`}
                        className="flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-[#2D2A2E] bg-[#161517] text-[#AAA4A0] transition-colors hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Table Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#2D2A2E] px-6 py-4">
              <h2 className="font-display text-xl font-semibold text-[#F5F0E8]">
                {editing ? 'Edit Table' : 'Add Table'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-[#AAA4A0] transition-colors hover:bg-[#242225] hover:text-[#F5F0E8]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4 px-6 py-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#F5F0E8]">Table Code *</label>
                  <input
                    type="text"
                    required
                    value={tableCode}
                    onChange={(e) => setTableCode(e.target.value)}
                    placeholder="01"
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#F5F0E8]">Capacity</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-[#F5F0E8]">Display Label *</label>
                <input
                  type="text"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Table 01"
                  className={inputClass}
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-[#F5F0E8]">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-[#3F393D] bg-[#111112] accent-[var(--accent)]"
                />
                Table active for QR ordering
              </label>
              <div className="flex justify-end gap-2.5 border-t border-[#2D2A2E] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[42px] rounded-xl border border-[#3F393D] bg-[#242225] px-4 text-sm font-medium text-[#F5F0E8] transition-colors hover:bg-[#2C292D]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-accent min-h-[42px] rounded-xl px-5 text-sm font-semibold text-accent-ink transition-colors disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Table'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove table?"
        description={`Existing QR codes for "${deleteTarget?.label || ''}" will stop accepting dine-in orders.`}
        confirmLabel="Remove Table"
        destructive
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </StaffLayout>
  );
}
