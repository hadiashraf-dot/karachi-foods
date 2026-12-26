import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Trash2, Upload, X, Star } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { FoodImage } from '../../components/ui/FoodImage';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { CardListSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  deleteMenuItem,
  fetchAllCategories,
  fetchAllMenuItems,
  saveMenuItem,
  toggleMenuItemFlag,
} from '../../services/staffService';
import { uploadImageToStorage } from '../../services/storageService';
import { getReadableError } from '../../services/supabase';
import { formatPKR } from '../../lib/format';
import type { Category, MenuItem, MenuOptionGroup } from '../../types/database';

interface ItemFormState {
  name: string;
  description: string;
  category_id: string;
  price: string;
  image_url: string;
  is_available: boolean;
  is_popular: boolean;
  display_order: string;
  options_text: string;
}

const EMPTY_FORM: ItemFormState = {
  name: '',
  description: '',
  category_id: '',
  price: '',
  image_url: '',
  is_available: true,
  is_popular: false,
  display_order: '0',
  options_text: '[]',
};

export function MenuManagementPage() {
  const { profile, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [items, setItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [form, setForm] = useState<ItemFormState>(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingItem, setDeletingItem] = useState<MenuItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    if (!profile?.restaurant_id) return;
    setLoading(true);
    setError(null);
    try {
      const [cats, menuItems] = await Promise.all([
        fetchAllCategories(profile.restaurant_id),
        fetchAllMenuItems(profile.restaurant_id),
      ]);
      setCategories(cats);
      setItems(menuItems);
    } catch (err) {
      setError(getReadableError(err, 'Unable to load menu items.'));
    } finally {
      setLoading(false);
    }
  }, [profile?.restaurant_id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const filteredItems = useMemo(() => {
    if (categoryFilter === 'all') return items;
    return items.filter((item) => item.category_id === categoryFilter);
  }, [items, categoryFilter]);

  const openCreateModal = () => {
    setEditingItem(null);
    setForm({
      ...EMPTY_FORM,
      category_id: categories[0]?.id || '',
      display_order: String(items.length + 1),
    });
    setModalOpen(true);
  };

  const openEditModal = (item: MenuItem) => {
    setEditingItem(item);
    setForm({
      name: item.name,
      description: item.description,
      category_id: item.category_id,
      price: String(item.price),
      image_url: item.image_url || '',
      is_available: item.is_available,
      is_popular: item.is_popular,
      display_order: String(item.display_order),
      options_text: JSON.stringify(item.options_json || [], null, 2),
    });
    setModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImageToStorage(file, 'menu');
      setForm((prev) => ({ ...prev, image_url: url }));
      showToast('Image uploaded to storage.', 'success');
    } catch (err) {
      showToast(getReadableError(err, 'Image upload failed.'), 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.restaurant_id) return;
    const priceNum = Number(form.price);
    if (!form.name.trim() || !form.category_id || !Number.isFinite(priceNum) || priceNum < 0) {
      showToast('Please enter a valid item name, category, and PKR price.', 'error');
      return;
    }

    let parsedOptions: MenuOptionGroup[] = [];
    try {
      const raw = JSON.parse(form.options_text.trim() || '[]');
      if (!Array.isArray(raw)) throw new Error('Must be a JSON array');
      parsedOptions = raw as MenuOptionGroup[];
    } catch {
      showToast('Customizations must be a valid JSON array.', 'error');
      return;
    }

    setSaving(true);
    try {
      await saveMenuItem(
        {
          restaurant_id: profile.restaurant_id,
          category_id: form.category_id,
          name: form.name.trim(),
          description: form.description.trim(),
          price: priceNum,
          image_url: form.image_url.trim() || null,
          is_available: form.is_available,
          is_popular: form.is_popular,
          display_order: Number(form.display_order) || 0,
          options_json: parsedOptions,
        },
        editingItem?.id
      );
      showToast(editingItem ? 'Menu item updated.' : 'Menu item created.', 'success');
      setModalOpen(false);
      await loadData();
    } catch (err) {
      showToast(getReadableError(err, 'Unable to save menu item.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (item: MenuItem, field: 'is_available' | 'is_popular') => {
    try {
      await toggleMenuItemFlag(item.id, { [field]: !item[field] });
      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, [field]: !item[field] } : row))
      );
      showToast('Menu item updated.', 'success');
    } catch (err) {
      showToast(getReadableError(err, 'Failed to update item.'), 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setDeleting(true);
    try {
      await deleteMenuItem(deletingItem.id);
      showToast('Menu item deleted.', 'success');
      setDeletingItem(null);
      await loadData();
    } catch (err) {
      showToast(getReadableError(err, 'Failed to delete menu item.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <StaffLayout
      title="Menu Items"
      subtitle="Update dishes, PKR pricing, photography, and live availability"
      actions={
        isAdmin ? (
          <button
            type="button"
            disabled={categories.length === 0}
            onClick={openCreateModal}
            className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
          >
            <Plus className="h-4 w-4" />
            Add Item
          </button>
        ) : undefined
      }
    >
      <div className="no-scrollbar mb-6 flex items-center gap-5 overflow-x-auto border-b border-[#E5EDE3]">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`shrink-0 border-b-2 pb-2.5 text-xs font-medium transition ${
            categoryFilter === 'all'
              ? 'border-[#548B55] text-[#244B32]'
              : 'border-transparent text-[#747B74] hover:text-[#252A25]'
          }`}
        >
          All ({items.length})
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategoryFilter(cat.id)}
            className={`shrink-0 border-b-2 pb-2.5 text-xs font-medium transition ${
              categoryFilter === cat.id
                ? 'border-[#548B55] text-[#244B32]'
                : 'border-transparent text-[#747B74] hover:text-[#252A25]'
            }`}
          >
            {cat.name}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-5 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] px-4 py-3 text-sm text-[#9F2B2B]">
          {error}
        </div>
      )}

      {loading ? (
        <CardListSkeleton rows={5} />
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-10 text-center">
          <p className="font-heading text-base font-semibold text-[#252A25]">No items found</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((item) => (
            <article
              key={item.id}
              className="flex flex-col overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-xs"
            >
              <div className="flex gap-3.5 p-4">
                <FoodImage
                  src={item.image_url}
                  alt={item.name}
                  className="h-20 w-20 shrink-0 rounded-xl border border-[#E5EDE3]"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-[#548B55]">
                    {categoryMap.get(item.category_id)?.name || 'Uncategorized'}
                  </p>
                  <h3 className="truncate font-heading text-base font-semibold text-[#252A25]">
                    {item.name}
                  </h3>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#244B32]">
                    {formatPKR(item.price)}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-[#EEF3EC] bg-[#FAFDF9] px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggle(item, 'is_available')}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      item.is_available
                        ? 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]'
                        : 'border-[#F3CACA] bg-[#FDF1F1] text-[#9F2B2B]'
                    }`}
                  >
                    {item.is_available ? 'In Stock' : 'Sold Out'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggle(item, 'is_popular')}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      item.is_popular
                        ? 'border-[#C8DFC6] bg-[#F3F8F1] text-[#244B32]'
                        : 'border-[#E5EDE3] bg-[#FFFFFF] text-[#747B74]'
                    }`}
                  >
                    <Star
                      className={`h-3 w-3 ${item.is_popular ? 'fill-[#548B55] text-[#548B55]' : ''}`}
                    />
                    Popular
                  </button>
                </div>

                {isAdmin && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="rounded-lg p-1.5 text-[#5C635C] hover:bg-[#E8F1E5]"
                      aria-label={`Edit ${item.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingItem(item)}
                      className="rounded-lg p-1.5 text-[#9F2B2B] hover:bg-[#FDF1F1]"
                      aria-label={`Delete ${item.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#252A25]/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-2xl">
            <div className="sticky top-0 flex items-center justify-between border-b border-[#E5EDE3] bg-[#FFFFFF] px-6 py-4">
              <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                {editingItem ? 'Edit Menu Item' : 'Add Menu Item'}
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
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">Item Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5C635C]">Category *</label>
                  <select
                    required
                    value={form.category_id}
                    onChange={(e) => setForm((p) => ({ ...p, category_id: e.target.value }))}
                    className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                    Price (PKR) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={form.price}
                    onChange={(e) => setForm((p) => ({ ...p, price: e.target.value }))}
                    className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm tabular-nums text-[#252A25] focus:border-[#548B55] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">Description</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">Image URL</label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={form.image_url}
                    onChange={(e) => setForm((p) => ({ ...p, image_url: e.target.value }))}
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

              <div className="flex flex-wrap items-center gap-5">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-[#252A25]">
                  <input
                    type="checkbox"
                    checked={form.is_available}
                    onChange={(e) => setForm((p) => ({ ...p, is_available: e.target.checked }))}
                    className="h-4 w-4 rounded border-[#C9D6C6] accent-[#548B55]"
                  />
                  Available
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm text-[#252A25]">
                  <input
                    type="checkbox"
                    checked={form.is_popular}
                    onChange={(e) => setForm((p) => ({ ...p, is_popular: e.target.checked }))}
                    className="h-4 w-4 rounded border-[#C9D6C6] accent-[#548B55]"
                  />
                  Popular / Featured
                </label>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                  Options JSON (optional)
                </label>
                <textarea
                  rows={4}
                  value={form.options_text}
                  onChange={(e) => setForm((p) => ({ ...p, options_text: e.target.value }))}
                  className="w-full rounded-xl border border-[#E5EDE3] bg-[#FAFDF9] px-3 py-2 font-mono text-xs text-[#252A25] focus:border-[#548B55] focus:outline-none"
                />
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
                  {saving ? 'Saving...' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingItem)}
        title="Delete menu item?"
        description={`"${deletingItem?.name || ''}" will be removed from the menu. Past orders remain unaffected.`}
        confirmLabel="Delete Item"
        destructive
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeletingItem(null)}
      />
    </StaffLayout>
  );
}
