import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { CardListSkeleton } from '../../components/ui/LoadingSkeleton';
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
  const [reassignId, setReassignId] = useState('');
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
      showToast('Category image uploaded.', 'success');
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
        showToast('Category updated.', 'success');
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
        showToast('Category created.', 'success');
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
      showToast('Category deleted safely.', 'success');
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
            className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
          >
            <Plus className="h-4 w-4" />
            Add Category
          </button>
        ) : undefined
      }
    >
      {error && (
        <div className="mb-5 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] px-4 py-3 text-sm text-[#9F2B2B]">
          {error}
        </div>
      )}

      {loading ? (
        <CardListSkeleton rows={5} />
      ) : categories.length === 0 ? (
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-10 text-center">
          <h2 className="font-heading text-lg font-semibold text-[#252A25]">No categories yet</h2>
          <p className="mt-1 text-sm text-[#747B74]">
            Add categories such as BBQ &amp; Tikka, Karahi, Biryani, Naan, Drinks, and Desserts.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#EEF3EC] overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-xs">
          {categories.map((cat, idx) => {
            const count = itemCountByCat.get(cat.id) || 0;
            return (
              <div
                key={cat.id}
                className="flex flex-col gap-3 px-5 py-4 hover:bg-[#FAFDF9] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-xs font-semibold tabular-nums text-[#548B55]">
                      {String(cat.display_order).padStart(2, '0')}
                    </span>
                    <h3 className="font-heading text-base font-semibold text-[#252A25]">
                      {cat.name}
                    </h3>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        cat.is_active
                          ? 'bg-[#E6F4E7] text-[#244B32]'
                          : 'bg-[#F3F5F3] text-[#747B74]'
                      }`}
                    >
                      {cat.is_active ? 'Active' : 'Hidden'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#747B74]">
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
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5EDE3] text-[#5C635C] hover:bg-[#F3F8F1] disabled:opacity-40"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === categories.length - 1}
                      onClick={() => void handleReorder(idx, 1)}
                      aria-label={`Move ${cat.name} down`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5EDE3] text-[#5C635C] hover:bg-[#F3F8F1] disabled:opacity-40"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(cat)}
                      aria-label={`Edit ${cat.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5EDE3] text-[#5C635C] hover:bg-[#F3F8F1]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteTarget(cat);
                        setReassignId(categories.find((c) => c.id !== cat.id)?.id || '');
                      }}
                      aria-label={`Delete ${cat.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#F3CACA] text-[#9F2B2B] hover:bg-[#FDF1F1]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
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
                {editing ? 'Edit Category' : 'Add Category'}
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
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Category Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Image (optional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://..."
                    className="flex-1 rounded-xl border border-[#E5EDE3] px-3.5 py-2 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D5E6D2] bg-[#F3F8F1] px-3 py-2 text-xs font-medium text-[#244B32]">
                    <Upload className="h-3.5 w-3.5" />
                    {uploading ? '...' : 'Upload'}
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
                  <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                    Display Order
                  </label>
                  <input
                    type="number"
                    value={displayOrder}
                    onChange={(e) => setDisplayOrder(e.target.value)}
                    className="w-24 rounded-xl border border-[#E5EDE3] px-3 py-2 text-sm tabular-nums text-[#252A25] focus:border-[#548B55] focus:outline-none"
                  />
                </div>
                <label className="mt-5 flex cursor-pointer items-center gap-2 text-sm text-[#252A25]">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded border-[#C9D6C6] accent-[#548B55]"
                  />
                  Visible on menu
                </label>
              </div>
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
                  disabled={saving || uploading}
                  className="btn-accent rounded-xl px-5 py-2 text-sm font-medium"
                >
                  {saving ? 'Saving...' : 'Save Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#252A25]/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-2xl">
            <h3 className="font-heading text-lg font-semibold text-[#252A25]">
              Delete &ldquo;{deleteTarget.name}&rdquo;?
            </h3>
            {(itemCountByCat.get(deleteTarget.id) || 0) > 0 ? (
              <div className="mt-3 space-y-3">
                <p className="text-sm text-[#5C635C]">
                  This category contains{' '}
                  <strong>{itemCountByCat.get(deleteTarget.id)} menu item(s)</strong>. Select a
                  replacement category to reassign them safely.
                </p>
                {categories.filter((c) => c.id !== deleteTarget.id).length > 0 ? (
                  <select
                    value={reassignId}
                    onChange={(e) => setReassignId(e.target.value)}
                    className="w-full rounded-xl border border-[#E5EDE3] px-3 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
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
                  <p className="text-xs font-medium text-[#9F2B2B]">
                    Create another category first before deleting this one.
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-2 text-sm text-[#5C635C]">
                This category is empty and can be safely removed.
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="rounded-xl border border-[#E5EDE3] px-4 py-2 text-sm font-medium text-[#252A25] hover:bg-[#F3F8F1]"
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
                className="rounded-xl bg-[#B43C3C] px-5 py-2 text-sm font-medium text-white hover:bg-[#9B3030] disabled:opacity-50"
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
