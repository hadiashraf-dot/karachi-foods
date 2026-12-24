import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { TableRowsSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  createCategory,
  deleteCategorySafely,
  fetchAllCategories,
  fetchAllMenuItems,
  updateCategory,
} from '../../services/staffService';
import { uploadImageToStorage } from '../../services/storageService';
import { getReadableError } from '../../services/supabase';
import { slugify } from '../../lib/format';
import type { Category, MenuItem } from '../../types/database';

export function CategoriesPage() {
  const { profile, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [categories, setCategories] = useState<Category[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [displayOrder, setDisplayOrder] = useState('1');
  const [isActive, setIsActive] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [reassignId, setReassignId] = useState<string>('');
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    if (!profile?.restaurant_id) return;
    setLoading(true);
    setError(null);
    try {
      const [cats, items] = await Promise.all([
        fetchAllCategories(profile.restaurant_id),
        fetchAllMenuItems(profile.restaurant_id),
      ]);
      setCategories(cats);
      setMenuItems(items);
    } catch (err) {
      setError(getReadableError(err, 'Unable to load categories.'));
    } finally {
      setLoading(false);
    }
  }, [profile?.restaurant_id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const itemCountByCat = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of menuItems) {
      map.set(item.category_id, (map.get(item.category_id) || 0) + 1);
    }
    return map;
  }, [menuItems]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setImageUrl('');
    setDisplayOrder(String(categories.length + 1));
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    setName(cat.name);
    setDescription(cat.description || '');
    setImageUrl(cat.image_url || '');
    setDisplayOrder(String(cat.display_order));
    setIsActive(cat.is_active);
    setModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImageToStorage(file, 'categories');
      setImageUrl(url);
      showToast('Category image uploaded.');
    } catch (err) {
      showToast(getReadableError(err, 'Upload failed.'), 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.restaurant_id || !name.trim()) return;
    setSaving(true);
    try {
      const slug = slugify(name);
      if (!slug) throw new Error('Please enter a valid category name.');

      if (editing) {
        await updateCategory(editing.id, {
          name: name.trim(),
          slug,
          description: description.trim() || null,
          image_url: imageUrl.trim() || null,
          display_order: Number(displayOrder) || 0,
          is_active: isActive,
        });
        showToast('Category updated.');
      } else {
        await createCategory({
          restaurant_id: profile.restaurant_id,
          name: name.trim(),
          slug,
          description: description.trim() || null,
          image_url: imageUrl.trim() || null,
          display_order: Number(displayOrder) || 0,
          is_active: isActive,
        });
        showToast('Category created.');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      showToast(getReadableError(err, 'Unable to save category.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReorder = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const current = categories[index];
    const neighbor = categories[targetIdx];
    try {
      await Promise.all([
        updateCategory(current.id, { display_order: neighbor.display_order }),
        updateCategory(neighbor.id, { display_order: current.display_order }),
      ]);
      await loadData();
    } catch (err) {
      showToast(getReadableError(err, 'Failed to reorder categories.'), 'error');
    }
  };

  const handleOpenDelete = (cat: Category) => {
    setDeleteTarget(cat);
    const other = categories.find((c) => c.id !== cat.id);
    setReassignId(other?.id || '');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const linkedCount = itemCountByCat.get(deleteTarget.id) || 0;
    if (linkedCount > 0 && !reassignId) {
      showToast('Select a replacement category for linked menu items.', 'error');
      return;
    }
    setDeleting(true);
    try {
      await deleteCategorySafely(deleteTarget.id, linkedCount > 0 ? reassignId : null);
      showToast('Category deleted safely.');
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      showToast(getReadableError(err, 'Unable to delete category.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <StaffLayout
      title="Categories"
      subtitle="Organize your menu sections and control display order"
      actions={
        isAdmin ? (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#79523D] px-4 py-2 text-sm font-medium text-white hover:bg-[#664432] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Add Category
          </button>
        ) : undefined
      }
    >
      {error && (
        <div className="mb-5 rounded-xl border border-[#EBCACA] bg-[#FDF2F2] px-4 py-3 text-sm text-[#9B2C2C]">
          {error}
        </div>
      )}

      {loading ? (
        <TableRowsSkeleton rows={6} />
      ) : categories.length === 0 ? (
        <div className="rounded-2xl border border-[#E6DDD1] bg-white p-10 text-center">
          <h2 className="font-display text-lg font-semibold text-[#2C1C14]">No categories yet</h2>
          <p className="mt-1 text-sm text-[#6B584C]">
            Create menu categories such as BBQ &amp; Tikka, Karahi, Rice, Naan &amp; Roti, Drinks, and Desserts.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#E6DDD1] overflow-hidden rounded-2xl border border-[#E6DDD1] bg-white">
          {categories.map((cat, idx) => {
            const count = itemCountByCat.get(cat.id) || 0;
            return (
              <div
                key={cat.id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className="font-mono text-xs text-[#8E7C70] tabular-nums">
                      #{cat.display_order}
                    </span>
                    <h3 className="font-display text-lg font-semibold text-[#2C1C14]">
                      {cat.name}
                    </h3>
                    <span
                      className={`text-xs font-medium ${
                        cat.is_active ? 'text-[#1B5E40]' : 'text-[#8E7C70]'
                      }`}
                    >
                      {cat.is_active ? 'Active' : 'Hidden'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#6B584C]">
                    {count} item{count === 1 ? '' : 's'}
                    {cat.description ? ` · ${cat.description}` : ''}
                  </p>
                </div>

                {isAdmin && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void handleReorder(idx, -1)}
                      aria-label={`Move ${cat.name} up`}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD1] text-[#6B584C] hover:bg-[#F3EDE3] disabled:opacity-40"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === categories.length - 1}
                      onClick={() => void handleReorder(idx, 1)}
                      aria-label={`Move ${cat.name} down`}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD1] text-[#6B584C] hover:bg-[#F3EDE3] disabled:opacity-40"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(cat)}
                      aria-label={`Edit ${cat.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD1] text-[#6B584C] hover:bg-[#F3EDE3]"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenDelete(cat)}
                      aria-label={`Delete ${cat.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD1] text-[#6B584C] hover:border-[#EBCACA] hover:bg-[#FDF2F2] hover:text-[#9B2C2C]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C1C14]/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E6DDD1] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E6DDD1] px-6 py-4">
              <h2 className="font-display text-xl font-semibold text-[#2C1C14]">
                {editing ? 'Edit Category' : 'Add Category'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-[#6B584C] hover:bg-[#F3EDE3]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4 px-6 py-5">
              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">Category Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">Image (optional)</label>
                <div className="mt-1 flex gap-2">
                  <input
                    type="url"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://..."
                    className="min-h-[42px] flex-1 rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none"
                  />
                  <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#E6DDD1] bg-white px-3 text-xs font-medium text-[#2C1C14] hover:bg-[#F3EDE3]">
                    <Upload className="h-4 w-4 text-[#79523D]" />
                    <span>{uploading ? '...' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      disabled={uploading}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#2C1C14]">Display Order</label>
                  <input
                    type="number"
                    value={displayOrder}
                    onChange={(e) => setDisplayOrder(e.target.value)}
                    className="mt-1 min-h-[42px] w-24 rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3 text-sm tabular-nums focus:border-[#79523D] focus:bg-white focus:outline-none"
                  />
                </div>
                <label className="mt-5 flex items-center gap-2 text-sm text-[#2C1C14]">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded border-[#C5A88E] text-[#79523D]"
                  />
                  Visible on menu
                </label>
              </div>
              <div className="flex justify-end gap-2.5 border-t border-[#E6DDD1] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[42px] rounded-xl border border-[#E6DDD1] bg-white px-4 text-sm font-medium text-[#2C1C14]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className="min-h-[42px] rounded-xl bg-[#79523D] px-5 text-sm font-semibold text-white hover:bg-[#664432] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Safe Delete Dialog with Reassignment */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C1C14]/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E6DDD1] bg-white p-6 shadow-2xl">
            <h3 className="font-display text-lg font-semibold text-[#2C1C14]">
              Delete “{deleteTarget.name}”?
            </h3>
            {(itemCountByCat.get(deleteTarget.id) || 0) > 0 ? (
              <div className="mt-3 space-y-3">
                <p className="text-sm text-[#6B584C]">
                  This category contains{' '}
                  <strong className="text-[#2C1C14]">
                    {itemCountByCat.get(deleteTarget.id)} menu item(s)
                  </strong>
                  . Choose another category to reassign them safely before deletion.
                </p>
                {categories.filter((c) => c.id !== deleteTarget.id).length > 0 ? (
                  <select
                    value={reassignId}
                    onChange={(e) => setReassignId(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3 text-sm"
                  >
                    {categories
                      .filter((c) => c.id !== deleteTarget.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          Move items to: {c.name}
                        </option>
                      ))}
                  </select>
                ) : (
                  <p className="text-sm font-medium text-[#9B2C2C]">
                    Create another category first so these items can be moved safely.
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-2 text-sm text-[#6B584C]">
                This category is empty and can be safely removed.
              </p>
            )}

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="min-h-[42px] rounded-xl border border-[#E6DDD1] bg-white px-4 text-sm font-medium text-[#2C1C14]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  deleting ||
                  ((itemCountByCat.get(deleteTarget.id) || 0) > 0 && !reassignId)
                }
                onClick={() => void handleConfirmDelete()}
                className="min-h-[42px] rounded-xl bg-[#9B2C2C] px-5 text-sm font-semibold text-white hover:bg-[#7F1D1D] disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete Safely'}
              </button>
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}
