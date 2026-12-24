import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Clock, MapPin, Phone, Plus, Search, ShoppingBag, X } from 'lucide-react';
import { CustomerHeader } from '../components/customer/CustomerHeader';
import { CartDrawer } from '../components/customer/CartDrawer';
import { ItemDetailsModal } from '../components/customer/ItemDetailsModal';
import { FoodImage, HERO_FOOD_IMAGE } from '../components/ui/FoodImage';
import { MenuGridSkeleton } from '../components/ui/LoadingSkeleton';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { fetchRestaurantAndMenu, type MenuBundle } from '../services/menuService';
import { getReadableError, isSupabaseConfigured } from '../services/supabase';
import { DEFAULT_RESTAURANT_SLUG, formatPKR } from '../lib/format';
import type { MenuItem, SelectedCartOption } from '../types/database';

export function MenuPage() {
  const [searchParams] = useSearchParams();
  const tableParam = searchParams.get('table');
  const { setTableCode, tableCode, addItem, itemCount, subtotal, syncAvailability } = useCart();
  const { showToast } = useToast();

  const [bundle, setBundle] = useState<MenuBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeItem, setActiveItem] = useState<MenuItem | null>(null);
  const [cartOpen, setCartOpen] = useState<boolean>(false);

  const effectiveTableCode = tableParam?.trim() || tableCode || null;

  // Sync QR table code when URL carries ?table=XX (only if different to avoid duplicate work)
  useEffect(() => {
    const cleanParam = tableParam?.trim() || '';
    if (cleanParam && cleanParam !== tableCode) {
      setTableCode(cleanParam);
    }
  }, [tableParam, tableCode, setTableCode]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchRestaurantAndMenu(DEFAULT_RESTAURANT_SLUG, effectiveTableCode)
      .then((data) => {
        if (cancelled) return;
        setBundle(data);
        syncAvailability(data.items);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(getReadableError(err, 'Unable to load menu right now.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveTableCode, syncAvailability]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, { name: string; slug: string }>();
    for (const cat of bundle?.categories || []) {
      map.set(cat.id, { name: cat.name, slug: cat.slug });
    }
    return map;
  }, [bundle]);

  const filteredItems = useMemo(() => {
    const items = bundle?.items || [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== 'all' && item.category_id !== selectedCategory) return false;
      if (!q) return true;
      const catName = categoryMap.get(item.category_id)?.name.toLowerCase() || '';
      return (
        (item.name || '').toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q) ||
        catName.includes(q)
      );
    });
  }, [bundle, selectedCategory, searchQuery, categoryMap]);

  const restaurantName = bundle?.settings.restaurant_name || 'Karachi Foods';
  const restaurantDesc =
    bundle?.settings.description ||
    'Authentic charcoal BBQ, freshly wok-cooked karahi, saffron Karachi biryani, and hot tandoori breads.';

  const handleAddFromModal = (
    item: MenuItem,
    quantity: number,
    selectedOptions: SelectedCartOption[],
    instructions: string
  ) => {
    addItem(item, quantity, selectedOptions, instructions);
    showToast(`Added ${quantity} × ${item.name} to cart.`);
  };

  const handleQuickAdd = (e: React.MouseEvent, item: MenuItem) => {
    e.stopPropagation();
    if (!item.is_available) return;
    const hasRequired = (item.options_json || []).some((g) => g.required);
    if (hasRequired) {
      setActiveItem(item);
      return;
    }
    addItem(item, 1, [], '');
    showToast(`Added ${item.name} to cart.`);
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] pb-24 sm:pb-12">
      <CustomerHeader
        restaurantName={restaurantName}
        logoUrl={bundle?.settings.logo_url}
        onOpenCart={() => setCartOpen(true)}
      />

      {/* Editorial Hero Section */}
      <section className="mx-auto max-w-6xl px-4 pt-5 sm:px-6 sm:pt-7">
        <div className="relative overflow-hidden rounded-3xl bg-[#2C1C14]">
          <img
            src={HERO_FOOD_IMAGE}
            alt={restaurantName}
            referrerPolicy="no-referrer"
            className="h-[240px] w-full object-cover object-center opacity-85 sm:h-[300px] lg:h-[340px]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#2C1C14]/90 via-[#2C1C14]/45 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl">
                <p className="text-xs font-medium text-[#EFE6DB]">
                  {bundle?.activeTable
                    ? `Ordering for ${bundle.activeTable.label}`
                    : tableCode
                      ? `Table ${tableCode}`
                      : 'Dine-In & Takeaway'}
                  {bundle && !bundle.settings.is_accepting_orders ? ' · Orders paused' : ''}
                </p>
                <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                  {restaurantName}
                </h1>
                <p className="mt-2 line-clamp-2 max-w-xl text-sm leading-relaxed text-[#EFE6DB]/90 sm:text-base">
                  {restaurantDesc}
                </p>
              </div>
              {bundle?.settings && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#EFE6DB]/90">
                  {bundle.settings.opening_hours && (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" />
                      {bundle.settings.opening_hours}
                    </span>
                  )}
                  {bundle.settings.phone && (
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Phone className="h-3.5 w-3.5" />
                      {bundle.settings.phone}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {bundle?.settings.address && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#6B584C]">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#79523D]" />
              {bundle.settings.address}
            </span>
            <Link
              to="/track"
              className="font-medium text-[#79523D] underline-offset-4 hover:underline"
            >
              Track an existing order
            </Link>
          </div>
        )}
      </section>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        {!isSupabaseConfigured ? (
          <div className="py-8">
            <SupabaseNotice audience="customer" />
          </div>
        ) : loading ? (
          <div className="space-y-6">
            <div className="h-12 w-full max-w-md animate-pulse rounded-xl bg-[#EFE6DB]" />
            <MenuGridSkeleton />
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-[#EBCACA] bg-[#FDF2F2] p-8 text-center">
            <h2 className="font-display text-xl font-semibold text-[#7F1D1D]">
              Unable to load menu
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-[#9B2C2C]">{error}</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[44px] rounded-xl bg-[#79523D] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#664432]"
              >
                Retry
              </button>
              <Link
                to="/setup"
                className="inline-flex min-h-[44px] items-center rounded-xl border border-[#E6DDD1] bg-white px-5 py-2.5 text-sm font-medium text-[#2C1C14] hover:bg-[#F3EDE3]"
              >
                Open Setup Guide
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Search & Categories Toolbar */}
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full sm:max-w-sm">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E7C70]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search karahi, biryani, tikka..."
                    aria-label="Search menu items"
                    className="min-h-[46px] w-full rounded-xl border border-[#E6DDD1] bg-white pl-10 pr-9 text-sm text-[#2C1C14] placeholder:text-[#8E7C70] focus:border-[#79523D] focus:outline-none focus:ring-2 focus:ring-[#79523D]/15"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#8E7C70] hover:text-[#2C1C14]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {tableParam && !bundle?.activeTable && (
                  <p className="text-xs font-medium text-[#9B2C2C]">
                    Table code “{tableParam}” is not active. You can still place a takeaway order.
                  </p>
                )}
              </div>

              {/* Horizontal Scrollable Category Tabs */}
              <div
                role="tablist"
                aria-label="Menu categories"
                className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedCategory === 'all'}
                  onClick={() => setSelectedCategory('all')}
                  className={`min-h-[42px] shrink-0 rounded-xl px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    selectedCategory === 'all'
                      ? 'bg-[#79523D] text-white'
                      : 'bg-[#F3EDE3] text-[#2C1C14] hover:bg-[#EFE6DB]'
                  }`}
                >
                  All Items
                </button>
                {(bundle?.categories || []).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={selectedCategory === cat.id}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`min-h-[42px] shrink-0 rounded-xl px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                      selectedCategory === cat.id
                        ? 'bg-[#79523D] text-white'
                        : 'bg-[#F3EDE3] text-[#2C1C14] hover:bg-[#EFE6DB]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Paused Ordering Notice */}
            {bundle && !bundle.settings.is_accepting_orders && (
              <div className="mt-5 rounded-xl border border-[#EAD8B7] bg-[#FDF6E9] px-4 py-3 text-sm text-[#8A5A1A]">
                Online ordering is temporarily paused. You can browse our full menu and order with your server.
              </div>
            )}

            {/* Menu Grid */}
            <div className="mt-6">
              {filteredItems.length === 0 ? (
                <div className="rounded-2xl border border-[#E6DDD1] bg-white px-6 py-12 text-center">
                  <h2 className="font-display text-xl font-semibold text-[#2C1C14]">
                    No dishes found
                  </h2>
                  <p className="mt-1.5 text-sm text-[#6B584C]">
                    Try a different search term or browse all categories.
                  </p>
                  {(searchQuery || selectedCategory !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategory('all');
                      }}
                      className="mt-5 min-h-[42px] rounded-xl bg-[#79523D] px-5 py-2 text-sm font-medium text-white hover:bg-[#664432]"
                    >
                      Show All Items
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredItems.map((item) => {
                    const cat = categoryMap.get(item.category_id);
                    return (
                      <article
                        key={item.id}
                        onClick={() => setActiveItem(item)}
                        className={`group flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-[#E6DDD1] bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                          item.is_available ? '' : 'opacity-70'
                        }`}
                      >
                        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F3EDE3]">
                          <FoodImage
                            src={item.image_url}
                            alt={item.name}
                            categoryHint={cat?.slug}
                            className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        </div>

                        <div className="flex flex-1 flex-col p-4">
                          <div className="flex items-center gap-1.5 text-xs text-[#6B584C]">
                            <span>{cat?.name || 'Special'}</span>
                            {item.is_popular && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[#79523D]">Bestseller</span>
                              </>
                            )}
                            {!item.is_available && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[#9B2C2C]">Unavailable</span>
                              </>
                            )}
                          </div>

                          <h3 className="mt-1.5 font-display text-lg font-semibold leading-snug text-[#2C1C14]">
                            {item.name}
                          </h3>

                          {item.description && (
                            <p className="mt-1.5 line-clamp-2 flex-1 text-sm leading-relaxed text-[#6B584C]">
                              {item.description}
                            </p>
                          )}

                          <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#F3EDE3] pt-3.5">
                            <span className="text-base font-semibold text-[#2C1C14] tabular-nums">
                              {formatPKR(item.price)}
                            </span>

                            <button
                              type="button"
                              disabled={!item.is_available}
                              onClick={(e) => handleQuickAdd(e, item)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#79523D] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#664432] disabled:cursor-not-allowed disabled:bg-[#C5A88E] whitespace-nowrap"
                            >
                              {item.is_available ? (
                                <>
                                  <Plus className="h-3.5 w-3.5" />
                                  <span>
                                    {(item.options_json || []).some((g) => g.required)
                                      ? 'Select'
                                      : 'Add'}
                                  </span>
                                </>
                              ) : (
                                'Sold Out'
                              )}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {/* Subtle Footer */}
      <footer className="mx-auto mt-14 max-w-6xl border-t border-[#E6DDD1] px-4 py-6 text-xs text-[#6B584C] sm:px-6">
        <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
          <span>
            © {new Date().getFullYear()} {restaurantName}. Prices in Pakistani Rupees (PKR).
          </span>
          <div className="flex items-center gap-5">
            <Link to="/track" className="hover:text-[#2C1C14]">
              Track Order
            </Link>
            <Link to="/login" className="hover:text-[#2C1C14]">
              Staff Portal
            </Link>
            <Link to="/setup" className="hover:text-[#2C1C14]">
              Setup Guide
            </Link>
          </div>
        </div>
      </footer>

      {/* Mobile Compact Sticky Cart Bar (only when items exist, keeping sticky area minimal) */}
      {itemCount > 0 && !cartOpen && (
        <div className="fixed inset-x-4 bottom-4 z-30 sm:hidden">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex min-h-[48px] w-full items-center justify-between rounded-2xl bg-[#79523D] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-[#2C1C14]/20 transition-transform active:scale-[0.99]"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" />
              View Cart ({itemCount})
            </span>
            <span className="tabular-nums">{formatPKR(subtotal)}</span>
          </button>
        </div>
      )}

      {/* Item Details Modal */}
      <ItemDetailsModal
        item={activeItem}
        categorySlug={activeItem ? categoryMap.get(activeItem.category_id)?.slug : undefined}
        onClose={() => setActiveItem(null)}
        onAddToCart={handleAddFromModal}
      />

      {/* Cart Drawer */}
      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        settings={bundle?.settings}
      />
    </div>
  );
}
