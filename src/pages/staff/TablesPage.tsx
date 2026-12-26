import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Pencil, Plus, Printer, Trash2, X, AlertTriangle } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { CardListSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import { deleteTable, fetchAllTables, saveTable } from '../../services/staffService';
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
            color: { dark: '#244B32', light: '#FFFFFF' },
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
      showToast(editing ? 'Table updated.' : 'Table created.', 'success');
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
    const safeSlug =
      restaurantName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
      'restaurant';
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${safeSlug}-table-${table.table_code}-qr.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteTable(deleteTarget.id);
      showToast('Table removed.', 'success');
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      showToast(getReadableError(err, 'Failed to remove table.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <StaffLayout
      title="Tables & QR Codes"
      subtitle="Generate, download, and print table-specific ordering QR codes"
      actions={
        <>
          {tables.length > 0 && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#252A25] hover:bg-[#F3F8F1]"
            >
              <Printer className="h-4 w-4 text-[#548B55]" />
              Print All
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={openCreate}
              className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
            >
              <Plus className="h-4 w-4" />
              Add Table
            </button>
          )}
        </>
      }
    >
      {usingLocalhost && (
        <div className="print:hidden mb-5 flex items-start gap-2.5 rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] px-4 py-3 text-sm text-[#8A5A10]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Set <code className="font-mono text-xs">VITE_APP_URL</code> to your deployed domain before printing QR codes.
          </span>
        </div>
      )}

      {error && (
        <div className="print:hidden mb-5 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] px-4 py-3 text-sm text-[#9F2B2B]">
          {error}
        </div>
      )}

      {loading ? (
        <CardListSkeleton rows={4} />
      ) : tables.length === 0 ? (
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-10 text-center">
          <h2 className="font-heading text-lg font-semibold text-[#252A25]">No tables added yet</h2>
          <p className="mt-1 text-sm text-[#747B74]">
            Add tables to generate scannable QR codes linked to your menu.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map((table) => {
            const targetUrl = buildTableMenuUrl(table.table_code);
            return (
              <div
                key={table.id}
                className="flex flex-col items-center rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 text-center shadow-xs break-inside-avoid"
              >
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#548B55]">
                  {restaurantName}
                </p>
                <h3 className="mt-1 font-heading text-2xl font-semibold text-[#244B32]">
                  {table.label}
                </h3>
                <p className="mt-0.5 text-xs text-[#747B74]">
                  Seats {table.capacity} ·{' '}
                  <span className={table.is_active ? 'text-[#548B55]' : 'text-[#9F2B2B]'}>
                    {table.is_active ? 'Active' : 'Inactive'}
                  </span>
                </p>

                {qrMap[table.id] ? (
                  <div className="mt-4 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] p-2.5">
                    <img
                      src={qrMap[table.id]}
                      alt={`QR code for ${table.label}`}
                      className="h-44 w-44"
                    />
                  </div>
                ) : (
                  <div className="mt-4 h-48 w-48 animate-pulse rounded-xl bg-[#F3F8F1]" />
                )}

                <p className="mt-3 max-w-full truncate text-[11px] text-[#747B74]">{targetUrl}</p>

                <div className="print:hidden mt-4 flex w-full items-center gap-2 border-t border-[#EEF3EC] pt-4">
                  <button
                    type="button"
                    onClick={() => handleDownloadQr(table)}
                    className="btn-accent inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium"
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
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5EDE3] text-[#5C635C] hover:bg-[#F3F8F1]"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(table)}
                        aria-label={`Delete ${table.label}`}
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F3CACA] text-[#9F2B2B] hover:bg-[#FDF1F1]"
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

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#252A25]/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5EDE3] px-6 py-4">
              <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                {editing ? 'Edit Table' : 'Add Table'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-[#747B74] hover:bg-[#F3F8F1]"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4 px-6 py-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                    Table Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={tableCode}
                    onChange={(e) => setTableCode(e.target.value)}
                    placeholder="01"
                    className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5C635C]">Capacity</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm tabular-nums text-[#252A25] focus:border-[#548B55] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Display Label *
                </label>
                <input
                  type="text"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Table 01"
                  className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-[#252A25]">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-[#C9D6C6] accent-[#548B55]"
                />
                Table active for QR ordering
              </label>
              <div className="flex justify-end gap-2 border-t border-[#E5EDE3] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-[#E5EDE3] px-4 py-2 text-sm font-medium text-[#252A25] hover:bg-[#F3F8F1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-accent rounded-xl px-5 py-2 text-sm font-medium"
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
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </StaffLayout>
  );
}
