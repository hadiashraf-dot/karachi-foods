import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Clock, MapPin, Minus, Phone, Plus, Search, ShoppingBag, X } from 'lucide-react';
import { CustomerHeader } from '../components/customer/CustomerHeader';
import { CartDrawer } from '../components/customer/CartDrawer';
import { ItemDetailsModal } from '../components/customer/ItemDetailsModal';
import { FoodImage, HERO_FOOD_IMAGE } from '../components/ui/FoodImage';
import { MenuGridSkeleton } from '../components/ui/LoadingSkeleton';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import { useBranding } from '../context/BrandingContext';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { fetchRestaurantAndMenu, type MenuBundle } from '../services/menuService';
import { getReadableError, isSupabaseConfigured } from '../services/supabase';
import { DEFAULT_RESTAURANT_SLUG, formatPKR } from '../lib/format';
import type { MenuItem, SelectedCartOption } from '../types/database';

export function MenuPage() {
  const [searchParams] = useSearchParams();
  const tableParam = searchParams.get('table');
  const {
    items: cartItems,
    setTableCode,
    tableCode,
    addItem,
    updateQuantity,
    itemCount,
    subtotal,
    syncAvailability,
  } = useCart();
  const { branding, applySettings } = useBranding();
  const { showToast } = useToast();

  const [bundle, setBundle] = useState<MenuBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeItem, setActiveItem] = useState<MenuItem | null>(null);
  const [cartOpen, setCartOpen] = useState<boolean>(false);
  const [cartBump, setCartBump] = useState<boolean>(false);
  const prevCountRef = useRef<number>(itemCount);

  const effectiveTableCode = tableParam?.trim() || tableCode || null;

  // Trigger subtle compositor bump whenever cart item count increases
  useEffect(() => {
    if (itemCount > prevCountRef.current) {
      setCartBump(true);
      const timer = window.setTimeout(() => setCartBump(false), 260);
      prevCountRef.current = itemCount;
      return () => window.clearTimeout(timer);
    }
    prevCountRef.current = itemCount;
  }, [itemCount]);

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
        applySettings(data.settings);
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
  }, [effectiveTableCode, syncAvailability, applySettings]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, { name: string; slug: string }>();
    for (const cat of bundle?.categories || []) {
      map.set(cat.id, { name: cat.name, slug: cat.slug });
    }
    return map;
  }, [bundle]);

  // Track simple (no-option) items already in cart for inline quantity stepper
  const simpleCartEntryByItemId = useMemo(() => {
    const map = new Map<string, { cartKey: string; quantity: number }>();
    for (const entry of cartItems) {
      if (entry.selected_options.length === 0 && !entry.special_instructions) {
        map.set(entry.menu_item_id, { cartKey: entry.cart_key, quantity: entry.quantity });
      }
    }
    return map;
  }, [cartItems]);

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

  const restaurantName = bundle?.settings.restaurant_name || branding.restaurantName;
  const restaurantTagline =
    (bundle?.settings.tagline || '').trim() ||
    bundle?.settings.description ||
    branding.tagline;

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
    <div className="min-h-screen bg-[#0B0B0D] pb-28 text-[#F5F5F4]">
      <CustomerHeader
        restaurantName={restaurantName}
        logoUrl={bundle?.settings.logo_url ?? branding.logoUrl}
        onOpenCart={() => setCartOpen(true)}
      />

      {/* Luxury Editorial Hero */}
      <section className="mx-auto max-w-6xl px-4 pt-5 sm:px-6 sm:pt-7">
        <div className="relative overflow-hidden rounded-3xl border border-[#27272E] bg-[#141417]">
          <img
            src={HERO_FOOD_IMAGE}
            alt={restaurantName}
            referrerPolicy="no-referrer"
            className="h-[240px] w-full object-cover object-center opacity-70 sm:h-[300px] lg:h-[340px]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/60 to-[#0B0B0D]/15" />

          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold tracking-wide text-accent uppercase">
                  {bundle?.activeTable
                    ? `Ordering for ${bundle.activeTable.label}`
                    : tableCode
                      ? `Table ${tableCode}`
                      : 'Dine-In · Takeaway'}
                  {bundle && !bundle.settings.is_accepting_orders ? ' · Orders Paused' : ''}
                </p>
                <div className="mt-1.5 flex items-center gap-3">
                  {branding.logoUrl && (
                    <img
                      src={branding.logoUrl}
                      alt={restaurantName}
                      referrerPolicy="no-referrer"
                      className="hidden h-12 w-12 shrink-0 rounded-xl border border-[#35353E] bg-[#0B0B0D] object-cover sm:block"
                    />
                  )}
                  <h1 className="font-display text-3xl font-bold tracking-tight text-[#F5F5F4] sm:text-4xl">
                    {restaurantName}
                  </h1>
                </div>
                <p className="mt-2 line-clamp-2 max-w-xl text-sm leading-relaxed text-[#D4D4D8] sm:text-base">
                  {restaurantTagline}
                </p>
              </div>

              {bundle?.settings && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#D4D4D8]">
                  {bundle.settings.opening_hours && (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-accent" />
                      {bundle.settings.opening_hours}
                    </span>
                  )}
                  {bundle.settings.phone && (
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Phone className="h-3.5 w-3.5 text-accent" />
                      {bundle.settings.phone}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {(bundle?.settings.address || branding.address) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-accent" />
              {bundle?.settings.address || branding.address}
            </span>
            <Link
              to="/track"
              className="font-medium text-accent underline-offset-4 hover:underline"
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
            <div className="h-12 w-full max-w-md animate-pulse rounded-xl bg-[#141417]" />
            <MenuGridSkeleton />
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-8 text-center">
            <h2 className="font-display text-xl font-bold text-rose-200">
              Unable to load menu
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-rose-200/80">{error}</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[44px] rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink"
              >
                Retry
              </button>
              <Link
                to="/setup"
                className="inline-flex min-h-[44px] items-center rounded-xl border border-[#35353E] bg-[#141417] px-5 py-2.5 text-sm font-medium text-[#F5F5F4] hover:bg-[#1C1C21]"
              >
                Open Setup Guide
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Search & Category Tabs */}
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full sm:max-w-sm">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search karahi, biryani, tikka..."
                    aria-label="Search menu items"
                    className="ring-accent min-h-[46px] w-full rounded-xl border border-[#27272E] bg-[#141417] pl-10 pr-9 text-sm text-[#F5F5F4] placeholder:text-[#71717A] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#71717A] hover:text-[#F5F5F4]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {tableParam && !bundle?.activeTable && (
                  <p className="text-xs font-medium text-amber-300">
                    Table code “{tableParam}” is not active. You can still place a takeaway order.
                  </p>
                )}
              </div>

              {/* Horizontal Category Navigation */}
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
                  className={`min-h-[40px] shrink-0 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                    selectedCategory === 'all'
                      ? 'border-accent bg-accent text-accent-ink'
                      : 'border-[#27272E] bg-[#141417] text-[#A1A1AA] hover:border-[#35353E] hover:text-[#F5F5F4]'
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
                    className={`min-h-[40px] shrink-0 rounded-xl border px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                      selectedCategory === cat.id
                        ? 'border-accent bg-accent text-accent-ink font-semibold'
                        : 'border-[#27272E] bg-[#141417] text-[#A1A1AA] hover:border-[#35353E] hover:text-[#F5F5F4]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Paused Ordering Notice */}
            {bundle && !bundle.settings.is_accepting_orders && (
              <div className="mt-5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                Online ordering is temporarily paused. You can browse our full menu and order with your server.
              </div>
            )}

            {/* Menu Grid */}
            <div className="mt-6">
              {filteredItems.length === 0 ? (
                <div className="rounded-2xl border border-[#27272E] bg-[#141417] px-6 py-12 text-center">
                  <h2 className="font-display text-xl font-bold text-[#F5F5F4]">
                    No dishes found
                  </h2>
                  <p className="mt-1.5 text-sm text-[#A1A1AA]">
                    Try a different search term or browse all categories.
                  </p>
                  {(searchQuery || selectedCategory !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategory('all');
                      }}
                      className="mt-5 min-h-[42px] rounded-xl bg-accent px-5 py-2 text-sm font-semibold text-accent-ink"
                    >
                      Show All Items
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredItems.map((item) => {
                    const cat = categoryMap.get(item.category_id);
                    const hasRequired = (item.options_json || []).some((g) => g.required);
                    const simpleEntry = !hasRequired ? simpleCartEntryByItemId.get(item.id) : undefined;

                    return (
                      <article
                        key={item.id}
                        onClick={() => setActiveItem(item)}
                        className={`group flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-[#27272E] bg-[#141417] transition-all duration-200 hover:border-[#35353E] hover:bg-[#17171B] ${
                          item.is_available ? '' : 'opacity-65'
                        }`}
                      >
                        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#1C1C21]">
                          <FoodImage
                            src={item.image_url}
                            alt={item.name}
                            categoryHint={cat?.slug}
                            className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        </div>

                        <div className="flex flex-1 flex-col p-4">
                          <div className="flex items-center gap-1.5 text-xs text-[#71717A]">
                            <span>{cat?.name || 'Special'}</span>
                            {item.is_popular && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-accent">Popular</span>
                              </>
                            )}
                            {!item.is_available && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-rose-400">Unavailable</span>
                              </>
                            )}
                          </div>

                          <h3 className="mt-1.5 font-display text-lg font-bold leading-snug text-[#F5F5F4]">
                            {item.name}
                          </h3>

                          {item.description && (
                            <p className="mt-1.5 line-clamp-2 flex-1 text-sm leading-relaxed text-[#A1A1AA]">
                              {item.description}
                            </p>
                          )}

                          <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#27272E] pt-3.5">
                            <span className="text-base font-bold text-[#F5F5F4] tabular-nums">
                              {formatPKR(item.price)}
                            </span>

                            {simpleEntry && item.is_available ? (
                              <div
                                className="inline-flex items-center rounded-xl border border-accent-soft bg-[#1C1C21]"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(simpleEntry.cartKey, simpleEntry.quantity - 1)}
                                  aria-label={`Decrease quantity of ${item.name}`}
                                  className="flex h-9 w-9 items-center justify-center text-[#F5F5F4] transition-colors hover:text-accent"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="w-7 text-center text-xs font-bold text-accent tabular-nums">
                                  {simpleEntry.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(simpleEntry.cartKey, simpleEntry.quantity + 1)}
                                  aria-label={`Increase quantity of ${item.name}`}
                                  className="flex h-9 w-9 items-center justify-center text-[#F5F5F4] transition-colors hover:text-accent"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={!item.is_available}
                                onClick={(e) => handleQuickAdd(e, item)}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-accent-ink transition-colors disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                              >
                                {item.is_available ? (
                                  <>
                                    <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                                    <span>{hasRequired ? 'Select' : 'Add'}</span>
                                  </>
                                ) : (
                                  'Sold Out'
                                )}
                              </button>
                            )}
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
      <footer className="mx-auto mt-14 max-w-6xl border-t border-[#27272E] px-4 py-6 text-xs text-[#71717A] sm:px-6">
        <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
          <span>
            © {new Date().getFullYear()} {restaurantName}. Prices in Pakistani Rupees (PKR).
          </span>
          <div className="flex items-center gap-5">
            <Link to="/track" className="transition-colors hover:text-[#F5F5F4]">
              Track Order
            </Link>
            <Link to="/login" className="transition-colors hover:text-[#F5F5F4]">
              Staff Portal
            </Link>
            <Link to="/setup" className="transition-colors hover:text-[#F5F5F4]">
              Setup Guide
            </Link>
          </div>
        </div>
      </footer>

      {/* Floating Bottom-Center Cart Card (visible only when cart contains items) */}
      {itemCount > 0 && !cartOpen && (
        <div
          className={`no-print fixed bottom-4 left-1/2 z-30 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 sm:bottom-6 ${
            cartBump ? 'animate-cart-bump' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label={`View cart with ${itemCount} items totaling ${formatPKR(subtotal)}`}
            className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border border-accent-soft bg-[#141417]/95 px-4 py-3 text-left shadow-2xl shadow-black/75 backdrop-blur-md transition-colors hover:border-accent"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <ShoppingBag className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#A1A1AA] tabular-nums">
                  {itemCount} {itemCount === 1 ? 'item' : 'items'} in cart
                </p>
                <p className="text-sm font-bold text-[#F5F5F4] tabular-nums">
                  {formatPKR(subtotal)}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-accent-ink whitespace-nowrap">
              View Cart
            </span>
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
