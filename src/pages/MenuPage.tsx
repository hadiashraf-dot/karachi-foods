import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, Clock, MapPin, Minus, Phone, Plus, Search, ShoppingBag, X } from 'lucide-react';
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

  useEffect(() => {
    if (itemCount > prevCountRef.current) {
      setCartBump(true);
      const timer = window.setTimeout(() => setCartBump(false), 260);
      prevCountRef.current = itemCount;
      return () => window.clearTimeout(timer);
    }
    prevCountRef.current = itemCount;
  }, [itemCount]);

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
    showToast(`Added ${quantity} × ${item.name} to your order.`);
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
    showToast(`Added ${item.name} to your order.`);
  };

  return (
    <div className="min-h-screen bg-[#111112] pb-28 text-[#F5F0E8]">
      <CustomerHeader
        restaurantName={restaurantName}
        logoUrl={bundle?.settings.logo_url ?? branding.logoUrl}
        onOpenCart={() => setCartOpen(true)}
      />

      {/* Editorial 2-Column Split Hero */}
      <section className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8">
        <div className="grid grid-cols-1 items-stretch overflow-hidden rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] lg:grid-cols-12">
          {/* Left Editorial Column */}
          <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-5 lg:p-10">
            <div>
              <p className="text-xs font-medium tracking-wide text-[#C58B68]">
                {bundle?.activeTable
                  ? `Ordering for ${bundle.activeTable.label}`
                  : tableCode
                    ? `Table ${tableCode}`
                    : 'Dine-In · Takeaway'}
                {bundle && !bundle.settings.is_accepting_orders ? ' · Orders Paused' : ''}
              </p>

              <h1 className="mt-4 font-display text-3xl font-semibold leading-[1.12] tracking-tight text-[#F5F0E8] sm:text-4xl lg:text-[2.65rem]">
                {restaurantName}
              </h1>

              <div className="my-5 h-px w-16 bg-[#C58B68]/60" />

              <p className="max-w-md text-sm leading-relaxed text-[#AAA4A0] sm:text-[15px]">
                {restaurantTagline}
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <a
                  href="#menu-gallery"
                  className="bg-accent inline-flex min-h-[44px] items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors whitespace-nowrap"
                >
                  Explore Menu
                  <ArrowDown className="h-4 w-4" />
                </a>
                <Link
                  to="/track"
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-[#3F393D] px-4 py-2.5 text-sm font-medium text-[#F5F0E8] transition-colors hover:border-[#C58B68]/60 hover:text-[#C58B68] whitespace-nowrap"
                >
                  Track Order
                </Link>
              </div>
            </div>

            <div className="mt-8 space-y-2 border-t border-[#2D2A2E] pt-5 text-xs text-[#AAA4A0]">
              {(bundle?.settings.opening_hours || branding.openingHours) && (
                <p className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-[#C58B68]" />
                  <span>{bundle?.settings.opening_hours || branding.openingHours}</span>
                </p>
              )}
              {(bundle?.settings.phone || branding.phone) && (
                <p className="flex items-center gap-2 font-mono tabular-nums">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-[#C58B68]" />
                  <span>{bundle?.settings.phone || branding.phone}</span>
                </p>
              )}
              {(bundle?.settings.address || branding.address) && (
                <p className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#C58B68]" />
                  <span>{bundle?.settings.address || branding.address}</span>
                </p>
              )}
            </div>
          </div>

          {/* Right Full-Bleed Photography Column */}
          <div className="relative min-h-[240px] overflow-hidden bg-[#111112] sm:min-h-[300px] lg:col-span-7 lg:min-h-[380px]">
            <img
              src={HERO_FOOD_IMAGE}
              alt={`${restaurantName} charcoal BBQ feast`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover object-center lg:absolute lg:inset-0"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#111112]/45 via-transparent to-transparent lg:bg-gradient-to-r lg:from-[#1C1B1D]/35 lg:via-transparent lg:to-transparent" />
          </div>
        </div>
      </section>

      {/* Menu Section */}
      <main id="menu-gallery" className="mx-auto max-w-6xl scroll-mt-20 px-4 pt-10 sm:px-6">
        {!isSupabaseConfigured ? (
          <div className="py-6">
            <SupabaseNotice audience="customer" />
          </div>
        ) : loading ? (
          <div className="space-y-6">
            <div className="h-11 w-full max-w-sm animate-pulse rounded-lg bg-[#1C1B1D]" />
            <MenuGridSkeleton />
          </div>
        ) : error ? (
          <div className="rounded-xl border border-[#7A263A]/50 bg-[#1C1B1D] p-8 text-center">
            <h2 className="font-display text-2xl font-semibold text-[#F5F0E8]">
              Unable to load menu
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-[#AAA4A0]">{error}</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="bg-accent min-h-[44px] rounded-lg px-5 py-2.5 text-sm font-semibold text-accent-ink"
              >
                Retry
              </button>
              <Link
                to="/setup"
                className="inline-flex min-h-[44px] items-center rounded-lg border border-[#3F393D] bg-[#111112] px-5 py-2.5 text-sm font-medium text-[#F5F0E8] hover:bg-[#242225]"
              >
                Open Setup Guide
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Editorial Section Header + Search */}
            <div className="flex flex-col gap-4 border-b border-[#2D2A2E] pb-5 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#F5F0E8] sm:text-3xl">
                  Tonight&apos;s Menu
                </h2>
                <p className="mt-1 text-sm text-[#AAA4A0]">
                  {filteredItems.length} {filteredItems.length === 1 ? 'dish' : 'dishes'} available
                  {bundle?.categories ? ` across ${bundle.categories.length} sections` : ''}
                </p>
              </div>

              <div className="relative w-full md:w-80">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7D7672]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search karahi, biryani, tikka..."
                  aria-label="Search menu items"
                  className="ring-accent min-h-[44px] w-full rounded-lg border border-[#2D2A2E] bg-[#1C1B1D] pl-10 pr-9 text-sm text-[#F5F0E8] placeholder:text-[#7D7672] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#7D7672] hover:text-[#F5F0E8]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {tableParam && !bundle?.activeTable && (
              <p className="mt-4 text-xs font-medium text-[#C58B68]">
                Table code “{tableParam}” is not active. You can still place a takeaway order.
              </p>
            )}

            {/* Editorial Underline Category Navigation */}
            <div
              role="tablist"
              aria-label="Menu categories"
              className="no-scrollbar -mx-4 mt-4 flex items-center gap-6 overflow-x-auto border-b border-[#2D2A2E] px-4 sm:mx-0 sm:px-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedCategory === 'all'}
                onClick={() => setSelectedCategory('all')}
                className={`relative shrink-0 pb-3 text-sm transition-colors whitespace-nowrap ${
                  selectedCategory === 'all'
                    ? 'font-semibold text-[#F5F0E8] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#C58B68]'
                    : 'font-medium text-[#AAA4A0] hover:text-[#F5F0E8]'
                }`}
              >
                All Courses
              </button>
              {(bundle?.categories || []).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedCategory === cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`relative shrink-0 pb-3 text-sm transition-colors whitespace-nowrap ${
                    selectedCategory === cat.id
                      ? 'font-semibold text-[#F5F0E8] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#C58B68]'
                      : 'font-medium text-[#AAA4A0] hover:text-[#F5F0E8]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {bundle && !bundle.settings.is_accepting_orders && (
              <div className="mt-5 rounded-lg border border-[#C58B68]/40 bg-[#C58B68]/10 px-4 py-3 text-sm text-[#F5F0E8]">
                Online ordering is temporarily paused. You can browse our full menu and order with your server.
              </div>
            )}

            {/* 3-Column Editorial Menu Gallery */}
            <div className="mt-8">
              {filteredItems.length === 0 ? (
                <div className="rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] px-6 py-14 text-center">
                  <h2 className="font-display text-2xl font-semibold text-[#F5F0E8]">
                    No dishes found
                  </h2>
                  <p className="mt-1.5 text-sm text-[#AAA4A0]">
                    Try a different search term or browse all sections.
                  </p>
                  {(searchQuery || selectedCategory !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategory('all');
                      }}
                      className="bg-accent mt-5 min-h-[42px] rounded-lg px-5 py-2 text-sm font-semibold text-accent-ink"
                    >
                      Show All Dishes
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredItems.map((item) => {
                    const cat = categoryMap.get(item.category_id);
                    const hasRequired = (item.options_json || []).some((g) => g.required);
                    const simpleEntry = !hasRequired ? simpleCartEntryByItemId.get(item.id) : undefined;

                    return (
                      <article
                        key={item.id}
                        onClick={() => setActiveItem(item)}
                        className={`group flex cursor-pointer flex-col overflow-hidden rounded-lg border border-[#2D2A2E] bg-[#1C1B1D] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#3F393D] ${
                          item.is_available ? '' : 'opacity-65'
                        }`}
                      >
                        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#111112]">
                          <FoodImage
                            src={item.image_url}
                            alt={item.name}
                            categoryHint={cat?.slug}
                            className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        </div>

                        <div className="flex flex-1 flex-col p-5">
                          <div className="flex items-center gap-1.5 text-xs text-[#AAA4A0]">
                            <span>{cat?.name || 'Specialty'}</span>
                            {item.is_popular && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[#C58B68]">Signature</span>
                              </>
                            )}
                            {!item.is_available && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-rose-300">Unavailable</span>
                              </>
                            )}
                          </div>

                          <h3 className="mt-1.5 font-display text-xl font-semibold leading-snug text-[#F5F0E8]">
                            {item.name}
                          </h3>

                          {item.description && (
                            <p className="mt-2 line-clamp-2 flex-1 text-sm leading-relaxed text-[#AAA4A0]">
                              {item.description}
                            </p>
                          )}

                          <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#2D2A2E] pt-4">
                            <span className="font-mono text-base font-semibold text-[#C58B68] tabular-nums">
                              {formatPKR(item.price)}
                            </span>

                            {simpleEntry && item.is_available ? (
                              <div
                                className="inline-flex items-center rounded-lg border border-[#C58B68]/45 bg-[#111112]"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(simpleEntry.cartKey, simpleEntry.quantity - 1)}
                                  aria-label={`Decrease quantity of ${item.name}`}
                                  className="flex h-9 w-9 items-center justify-center text-[#F5F0E8] transition-colors hover:text-[#C58B68]"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="w-7 text-center font-mono text-xs font-semibold text-[#F5F0E8] tabular-nums">
                                  {simpleEntry.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(simpleEntry.cartKey, simpleEntry.quantity + 1)}
                                  aria-label={`Increase quantity of ${item.name}`}
                                  className="flex h-9 w-9 items-center justify-center text-[#F5F0E8] transition-colors hover:text-[#C58B68]"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={!item.is_available}
                                onClick={(e) => handleQuickAdd(e, item)}
                                className="bg-accent inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-accent-ink transition-colors disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                              >
                                {item.is_available ? (
                                  <>
                                    <Plus className="h-3.5 w-3.5 stroke-[2.25]" />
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

      {/* Editorial Footer */}
      <footer className="mx-auto mt-16 max-w-6xl border-t border-[#2D2A2E] px-4 py-7 text-xs text-[#7D7672] sm:px-6">
        <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
          <span className="font-medium">
            © {new Date().getFullYear()} {restaurantName} · Prices in Pakistani Rupees (PKR)
          </span>
          <div className="flex items-center gap-6">
            <Link to="/track" className="transition-colors hover:text-[#F5F0E8]">
              Track Order
            </Link>
            <Link to="/login" className="transition-colors hover:text-[#F5F0E8]">
              Staff Portal
            </Link>
            <Link to="/setup" className="transition-colors hover:text-[#F5F0E8]">
              Setup Guide
            </Link>
          </div>
        </div>
      </footer>

      {/* Floating Bottom-Center Order Dock */}
      {itemCount > 0 && !cartOpen && (
        <div
          className={`no-print fixed bottom-4 left-1/2 z-30 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 sm:bottom-6 ${
            cartBump ? 'animate-cart-bump' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label={`View order with ${itemCount} items totaling ${formatPKR(subtotal)}`}
            className="flex min-h-[58px] w-full items-center justify-between gap-3 rounded-xl border border-[#C58B68]/40 bg-[#1C1B1D]/96 px-4 py-3 text-left shadow-2xl shadow-black/80 backdrop-blur-md transition-colors hover:border-[#C58B68]/70"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#C58B68]/30 bg-[#7A263A]/25 text-[#C58B68]">
                <ShoppingBag className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#AAA4A0] tabular-nums">
                  {itemCount} {itemCount === 1 ? 'dish' : 'dishes'} selected
                </p>
                <p className="font-mono text-sm font-semibold text-[#F5F0E8] tabular-nums">
                  {formatPKR(subtotal)}
                </p>
              </div>
            </div>
            <span className="bg-accent shrink-0 rounded-lg px-4 py-2 text-xs font-semibold text-accent-ink whitespace-nowrap">
              Review Order
            </span>
          </button>
        </div>
      )}

      <ItemDetailsModal
        item={activeItem}
        categorySlug={activeItem ? categoryMap.get(activeItem.category_id)?.slug : undefined}
        onClose={() => setActiveItem(null)}
        onAddToCart={handleAddFromModal}
      />

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        settings={bundle?.settings}
      />
    </div>
  );
}
