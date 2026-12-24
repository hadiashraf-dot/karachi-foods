import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { FoodImage } from '../../components/ui/FoodImage';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { TableRowsSkeleton } from '../../components/ui/LoadingSkeleton';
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
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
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

  const categoryMap = useMemo(() => {
    return new Map(categories.map((c) => [c.id, c]));
  }, [categories]);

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
      showToast('Image uploaded to storage.');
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
    if (!form.name.trim()) {
      showToast('Item name is required.', 'error');
      return;
    }
    if (!form.category_id) {
      showToast('Please select a category.', 'error');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      showToast('Please enter a valid price in PKR.', 'error');
      return;
    }

    let parsedOptions: MenuOptionGroup[] = [];
    try {
      const raw = JSON.parse(form.options_text.trim() || '[]');
      if (!Array.isArray(raw)) throw new Error('Must be a JSON array');
      parsedOptions = raw as MenuOptionGroup[];
    } catch {
      showToast('Customizations must be valid JSON array.', 'error');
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
      showToast(editingItem ? 'Menu item updated.' : 'Menu item created.');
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
      showToast('Menu item updated.');
    } catch (err) {
      showToast(getReadableError(err, 'Failed to update item.'), 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setDeleting(true);
    try {
      await deleteMenuItem(deletingItem.id);
      showToast('Menu item deleted.');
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
      subtitle="Add dishes, update PKR prices, upload photos, and toggle availability"
      actions={
        isAdmin ? (
          <button
            type="button"
            disabled={categories.length === 0}
            onClick={openCreateModal}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#79523D] px-4 py-2 text-sm font-medium text-white hover:bg-[#664432] disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Add Item
          </button>
        ) : undefined
      }
    >
      {/* Category Filter Bar */}
      <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`min-h-[38px] shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
            categoryFilter === 'all'
              ? 'bg-[#79523D] text-white'
              : 'bg-[#F3EDE3] text-[#2C1C14] hover:bg-[#EFE6DB]'
          }`}
        >
          All ({items.length})
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategoryFilter(cat.id)}
            className={`min-h-[38px] shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              categoryFilter === cat.id
                ? 'bg-[#79523D] text-white'
                : 'bg-[#F3EDE3] text-[#2C1C14] hover:bg-[#EFE6DB]'
            }`}
          >
            {cat.name}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-5 rounded-xl border border-[#EBCACA] bg-[#FDF2F2] px-4 py-3 text-sm text-[#9B2C2C]">
          {error}
        </div>
      )}

      <div className="mt-6">
        {loading ? (
          <TableRowsSkeleton rows={6} />
        ) : categories.length === 0 ? (
          <div className="rounded-2xl border border-[#E6DDD1] bg-white p-10 text-center">
            <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
              Create a category first
            </h2>
            <p className="mt-1 text-sm text-[#6B584C]">
              Menu items belong to categories. Add categories like BBQ &amp; Tikka or Karahi first.
            </p>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-[#E6DDD1] bg-white p-10 text-center">
            <h2 className="font-display text-lg font-semibold text-[#2C1C14]">No items yet</h2>
            <p className="mt-1 text-sm text-[#6B584C]">
              Add your first dish to display it on the Karachi Foods QR menu.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredItems.map((item) => {
              const cat = categoryMap.get(item.category_id);
              return (
                <div
                  key={item.id}
                  className="flex gap-4 rounded-2xl border border-[#E6DDD1] bg-white p-4"
                >
                  <FoodImage
                    src={item.image_url}
                    alt={item.name}
                    categoryHint={cat?.slug}
                    className="h-24 w-24 shrink-0 rounded-xl"
                  />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs text-[#6B584C]">
                          {cat?.name || 'Uncategorized'}
                          {item.is_popular ? ' · Popular' : ''}
                        </p>
                        <h3 className="truncate font-display text-base font-semibold text-[#2C1C14]">
                          {item.name}
                        </h3>
                      </div>
                      <span className="shrink-0 text-sm font-semibold text-[#79523D] tabular-nums">
                        {formatPKR(item.price)}
                      </span>
                    </div>

                    <p className="mt-1 line-clamp-2 text-xs text-[#6B584C]">{item.description}</p>

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          disabled={!isAdmin}
                          onClick={() => void handleToggle(item, 'is_available')}
                          className={`font-medium disabled:opacity-60 ${
                            item.is_available ? 'text-[#1B5E40]' : 'text-[#9B2C2C]'
                          }`}
                        >
                          {item.is_available ? 'Available' : 'Unavailable'}
                        </button>
                        <span className="text-[#E6DDD1]">|</span>
                        <button
                          type="button"
                          disabled={!isAdmin}
                          onClick={() => void handleToggle(item, 'is_popular')}
                          className={`font-medium disabled:opacity-60 ${
                            item.is_popular ? 'text-[#79523D]' : 'text-[#8E7C70]'
                          }`}
                        >
                          {item.is_popular ? 'Popular' : 'Standard'}
                        </button>
                      </div>

                      {isAdmin && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            aria-label={`Edit ${item.name}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6B584C] hover:bg-[#F3EDE3] hover:text-[#2C1C14]"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingItem(item)}
                            aria-label={`Delete ${item.name}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6B584C] hover:bg-[#FDF2F2] hover:text-[#9B2C2C]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Item Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C1C14]/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#E6DDD1] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E6DDD1] px-6 py-4">
              <h2 className="font-display text-xl font-semibold text-[#2C1C14]">
                {editingItem ? 'Edit Menu Item' : 'Add Menu Item'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-[#6B584C] hover:bg-[#F3EDE3]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#2C1C14]">Item Name *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#2C1C14]">Category *</label>
                  <select
                    required
                    value={form.category_id}
                    onChange={(e) => setForm((p) => ({ ...p, category_id: e.target.value }))}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#2C1C14]">Price (PKR) *</label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="1"
                    value={form.price}
                    onChange={(e) => setForm((p) => ({ ...p, price: e.target.value }))}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm tabular-nums focus:border-[#79523D] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">Description</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 py-2 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">Food Image</label>
                <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="url"
                    value={form.image_url}
                    onChange={(e) => setForm((p) => ({ ...p, image_url: e.target.value }))}
                    placeholder="https://... or upload below"
                    className="min-h-[42px] flex-1 rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm focus:border-[#79523D] focus:bg-white focus:outline-none"
                  />
                  <label className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#E6DDD1] bg-white px-4 text-xs font-medium text-[#2C1C14] hover:bg-[#F3EDE3] whitespace-nowrap">
                    <Upload className="h-4 w-4 text-[#79523D]" />
                    <span>{uploading ? 'Uploading...' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={handleImageUpload}
                      disabled={uploading}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="flex items-center gap-2 text-sm text-[#2C1C14]">
                  <input
                    type="checkbox"
                    checked={form.is_available}
                    onChange={(e) => setForm((p) => ({ ...p, is_available: e.target.checked }))}
                    className="h-4 w-4 rounded border-[#C5A88E] text-[#79523D] focus:ring-[#79523D]"
                  />
                  Available for ordering
                </label>

                <label className="flex items-center gap-2 text-sm text-[#2C1C14]">
                  <input
                    type="checkbox"
                    checked={form.is_popular}
                    onChange={(e) => setForm((p) => ({ ...p, is_popular: e.target.checked }))}
                    className="h-4 w-4 rounded border-[#C5A88E] text-[#79523D] focus:ring-[#79523D]"
                  />
                  Mark as bestseller
                </label>
              </div>

              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">
                  Display Order
                </label>
                <input
                  type="number"
                  value={form.display_order}
                  onChange={(e) => setForm((p) => ({ ...p, display_order: e.target.value }))}
                  className="mt-1 min-h-[42px] w-28 rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm tabular-nums focus:border-[#79523D] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[#2C1C14]">
                  Customizations JSON (optional)
                </label>
                <textarea
                  rows={3}
                  value={form.options_text}
                  onChange={(e) => setForm((p) => ({ ...p, options_text: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 py-2 font-mono text-xs focus:border-[#79523D] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2.5 border-t border-[#E6DDD1] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[42px] rounded-xl border border-[#E6DDD1] bg-white px-4 text-sm font-medium text-[#2C1C14] hover:bg-[#F3EDE3]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className="min-h-[42px] rounded-xl bg-[#79523D] px-5 text-sm font-semibold text-white hover:bg-[#664432] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingItem ? 'Save Changes' : 'Create Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingItem)}
        title="Delete menu item?"
        description={`"${deletingItem?.name || ''}" will be permanently removed from your menu. Past orders keep their price and name snapshots.`}
        confirmLabel="Delete Item"
        destructive
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeletingItem(null)}
      />
    </StaffLayout>
  );
}
