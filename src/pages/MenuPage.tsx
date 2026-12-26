import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  BellRing,
  Clock,
  MapPin,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Star,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import { fetchRestaurantAndMenu, type MenuBundle } from '../services/menuService';
import { requestWaiterCall } from '../services/featureService';
import { isSupabaseConfigured } from '../services/supabase';
import { DEFAULT_RESTAURANT_SLUG, formatPKR } from '../lib/format';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { useBranding } from '../context/BrandingContext';
import { CustomerHeader } from '../components/customer/CustomerHeader';
import { CartDrawer } from '../components/customer/CartDrawer';
import { ItemDetailsModal } from '../components/customer/ItemDetailsModal';
import { MenuSkeletonGrid } from '../components/ui/LoadingSkeleton';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import { FoodImage, HERO_FOOD_IMAGE } from '../components/ui/FoodImage';
import type { MenuItem, SelectedCartOption } from '../types/database';

export function MenuPage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const tableParam = searchParams.get('table');
  const effectiveSlug = slug || DEFAULT_RESTAURANT_SLUG;

  const { addItem, itemCount, subtotal, setTableCode } = useCart();
  const { showToast } = useToast();
  const { branding, applySettings } = useBranding();

  const [bundle, setBundle] = useState<MenuBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);

  // One-tap Call Waiter state
  const [callingWaiter, setCallingWaiter] = useState(false);
  const [waiterCooldown, setWaiterCooldown] = useState(0);
  const [waiterNotified, setWaiterNotified] = useState(false);

  useEffect(() => {
    if (waiterCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setWaiterCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [waiterCooldown]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!isSupabaseConfigured) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const data = await fetchRestaurantAndMenu(effectiveSlug, tableParam);
        if (!active) return;
        setBundle(data);
        applySettings(data.settings);
        setTableCode(data.activeTable ? data.activeTable.table_code : null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load menu right now.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [effectiveSlug, tableParam, setTableCode, applySettings]);

  const handleCallWaiter = async () => {
    if (!bundle?.activeTable || callingWaiter || waiterCooldown > 0) return;
    setCallingWaiter(true);
    try {
      const res = await requestWaiterCall(bundle.activeTable.table_code, bundle.restaurant.slug);
      setWaiterNotified(true);
      setWaiterCooldown(res.cooldown_seconds || 90);
      showToast(
        `Waiter notified for Table ${bundle.activeTable.table_code}. Someone will be right with you.`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to call waiter right now.';
      showToast(msg, 'error');
      const secMatch = msg.match(/(\d+)\s*seconds/i);
      if (secMatch) {
        setWaiterCooldown(Number(secMatch[1]) || 60);
      }
    } finally {
      setCallingWaiter(false);
    }
  };

  const handleQuickAdd = (item: MenuItem) => {
    if (!item.is_available) return;
    const hasOptions = Array.isArray(item.options_json) && item.options_json.length > 0;
    if (hasOptions) {
      setSelectedItem(item);
      return;
    }
    addItem(item, 1, [], '');
    showToast(`${item.name} added to cart`, 'success');
  };

  const handleModalAdd = (payload: {
    item: MenuItem;
    selectedOptions: SelectedCartOption[];
    quantity: number;
    specialInstructions: string;
  }) => {
    addItem(
      payload.item,
      payload.quantity,
      payload.selectedOptions,
      payload.specialInstructions
    );
    showToast(`${payload.item.name} added to cart`, 'success');
  };

  const filteredItems = useMemo(() => {
    if (!bundle) return [];
    const q = searchQuery.trim().toLowerCase();
    return bundle.items.filter((item) => {
      const matchesCat = activeCategoryId === 'all' || item.category_id === activeCategoryId;
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [bundle, activeCategoryId, searchQuery]);

  const popularItems = useMemo(
    () => (bundle ? bundle.items.filter((i) => i.is_popular && i.is_available).slice(0, 6) : []),
    [bundle]
  );

  const groupedByCategory = useMemo(() => {
    if (!bundle) return [];
    return bundle.categories
      .map((cat) => ({
        category: cat,
        items: filteredItems.filter((item) => item.category_id === cat.id),
      }))
      .filter((group) => group.items.length > 0);
  }, [bundle, filteredItems]);

  const activeTable = bundle?.activeTable || null;
  const waiterCallsEnabled = bundle?.settings?.waiter_calls_enabled !== false;

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen bg-[#FFFFFF] px-4 py-10">
        <SupabaseNotice />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FFFFFF] pb-28 text-[#252A25]">
      <CustomerHeader
        restaurantName={bundle?.settings?.restaurant_name}
        tableCode={activeTable?.table_code || null}
        logoUrl={bundle?.settings?.logo_url}
        onOpenCart={() => setCartOpen(true)}
      />

      {/* Fresh Airy Split Hero */}
      <section className="border-b border-[#E5EDE3] bg-[#F3F8F1]">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12 lg:py-12">
          <div className="lg:col-span-6">
            {activeTable && (
              <div className="mb-3 inline-flex items-center gap-1.5 rounded-lg border border-[#C8DFC6] bg-[#FFFFFF] px-3 py-1 text-xs font-medium text-[#244B32]">
                <MapPin className="h-3.5 w-3.5 text-[#548B55]" />
                Dine-In · Table {activeTable.table_code} ({activeTable.label})
              </div>
            )}

            <h1 className="font-heading text-3xl font-semibold tracking-tight text-[#252A25] sm:text-4xl lg:text-[42px] lg:leading-[1.12]">
              {bundle?.settings?.restaurant_name || branding.restaurantName}
            </h1>
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-[#5C635C] sm:text-base">
              {bundle?.settings?.tagline || branding.tagline}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#5C635C] sm:text-sm">
              {(bundle?.settings?.opening_hours || branding.openingHours) && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-[#548B55]" />
                  {bundle?.settings?.opening_hours || branding.openingHours}
                </span>
              )}
              {(bundle?.settings?.phone || branding.phone) && (
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-4 w-4 text-[#548B55]" />
                  {bundle?.settings?.phone || branding.phone}
                </span>
              )}
              {(bundle?.settings?.address || branding.address) && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-[#548B55]" />
                  {bundle?.settings?.address || branding.address}
                </span>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href="#menu-section"
                className="btn-accent inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium shadow-sm"
              >
                Explore Menu
              </a>

              {/* Prominent One-Tap Call Waiter Button (Dine-In Only) */}
              {activeTable && waiterCallsEnabled && (
                <button
                  type="button"
                  onClick={() => void handleCallWaiter()}
                  disabled={callingWaiter || waiterCooldown > 0}
                  className={`inline-flex items-center gap-2 rounded-xl border px-5 py-2.5 text-sm font-medium transition ${
                    waiterCooldown > 0
                      ? 'border-[#C8DFC6] bg-[#FFFFFF] text-[#244B32]'
                      : 'border-[#244B32] bg-[#244B32] text-white hover:bg-[#1E3F2A]'
                  } disabled:cursor-not-allowed`}
                >
                  {callingWaiter ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : waiterNotified && waiterCooldown > 0 ? (
                    <CheckCircle2 className="h-4 w-4 text-[#548B55]" />
                  ) : (
                    <BellRing className="h-4 w-4" />
                  )}
                  {waiterCooldown > 0
                    ? `Waiter Notified (${waiterCooldown}s)`
                    : 'Call Waiter'}
                </button>
              )}
            </div>
            {activeTable && waiterNotified && waiterCooldown > 0 && (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-[#B8DCB9] bg-[#E6F4E7] px-3 py-1.5 text-xs font-medium text-[#244B32]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#548B55]" />
                Table {activeTable.table_code} assistance request sent. A staff member will be right with you.
              </p>
            )}
          </div>

          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-3xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-md">
              <img
                src={HERO_FOOD_IMAGE}
                alt={bundle?.settings?.restaurant_name || 'Karachi Foods fresh Pakistani feast'}
                className="aspect-[16/10] w-full object-cover object-center"
              />
            </div>
          </div>
        </div>
      </section>

      <main id="menu-section" className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {tableParam && !loading && !activeTable && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] p-4 text-sm text-[#8A5A10]">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-medium">Table code &ldquo;{tableParam}&rdquo; is not active.</p>
              <p className="mt-0.5 text-xs">
                Please ask a server to confirm your table QR code, or continue for takeaway.
              </p>
            </div>
          </div>
        )}

        {bundle && !bundle.settings.is_accepting_orders && (
          <div className="mb-6 flex items-center gap-3 rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] p-4 text-sm text-[#8A5A10]">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>The kitchen is temporarily paused for new online orders. You can still browse the menu.</span>
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] p-6 text-center text-sm text-[#9F2B2B]">
            {error}
          </div>
        )}

        {loading && <MenuSkeletonGrid />}

        {!loading && !error && bundle && (
          <>
            {/* Search & Category Tabs */}
            <div className="mb-8 flex flex-col gap-4 border-b border-[#E5EDE3] pb-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full max-w-md">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#747B74]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search dishes, karahi, BBQ, biryani..."
                    className="w-full rounded-xl border border-[#E5EDE3] bg-[#F3F8F1]/50 py-2.5 pl-10 pr-4 text-sm text-[#252A25] placeholder:text-[#747B74] transition focus:border-[#548B55] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
                  />
                </div>
                <p className="text-xs font-medium text-[#747B74]">
                  {filteredItems.length} dish{filteredItems.length === 1 ? '' : 'es'} available
                </p>
              </div>

              <div className="no-scrollbar flex items-center gap-6 overflow-x-auto pt-1">
                <button
                  type="button"
                  onClick={() => setActiveCategoryId('all')}
                  className={`shrink-0 border-b-2 pb-2 text-sm font-medium transition ${
                    activeCategoryId === 'all'
                      ? 'border-[#548B55] text-[#244B32]'
                      : 'border-transparent text-[#747B74] hover:text-[#252A25]'
                  }`}
                >
                  All Dishes
                </button>
                {bundle.categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategoryId(cat.id)}
                    className={`shrink-0 border-b-2 pb-2 text-sm font-medium transition ${
                      activeCategoryId === cat.id
                        ? 'border-[#548B55] text-[#244B32]'
                        : 'border-transparent text-[#747B74] hover:text-[#252A25]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Popular Section */}
            {activeCategoryId === 'all' && !searchQuery.trim() && popularItems.length > 0 && (
              <section className="mb-12">
                <div className="mb-5 flex items-center gap-2">
                  <Star className="h-4.5 w-4.5 fill-[#548B55] text-[#548B55]" />
                  <h2 className="font-heading text-xl font-semibold text-[#252A25]">
                    Guest Favorites
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {popularItems.map((item) => (
                    <article
                      key={`pop-${item.id}`}
                      className="group flex flex-col overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] transition hover:border-[#C8DFC6] hover:shadow-md"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="relative aspect-[4/3] w-full overflow-hidden bg-[#F3F8F1] text-left"
                      >
                        <FoodImage
                          src={item.image_url}
                          alt={item.name}
                          className="h-full w-full transition duration-300 group-hover:scale-[1.03]"
                        />
                      </button>
                      <div className="flex flex-1 flex-col p-4">
                        <button
                          type="button"
                          onClick={() => setSelectedItem(item)}
                          className="text-left"
                        >
                          <h3 className="font-heading text-base font-semibold text-[#252A25] transition group-hover:text-[#244B32]">
                            {item.name}
                          </h3>
                        </button>
                        {item.description && (
                          <p className="mt-1 line-clamp-2 flex-1 text-xs leading-relaxed text-[#747B74]">
                            {item.description}
                          </p>
                        )}
                        <div className="mt-4 flex items-center justify-between border-t border-[#F0F4EE] pt-3">
                          <span className="text-sm font-semibold tabular-nums text-[#244B32]">
                            {formatPKR(item.price)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleQuickAdd(item)}
                            className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {/* Category Sections */}
            {groupedByCategory.length === 0 ? (
              <div className="rounded-2xl border border-[#E5EDE3] bg-[#F3F8F1]/60 p-12 text-center">
                <p className="font-heading text-base font-semibold text-[#252A25]">
                  No dishes matched your search
                </p>
                <p className="mt-1 text-sm text-[#747B74]">
                  Try clearing your search or choosing another category.
                </p>
              </div>
            ) : (
              <div className="space-y-12">
                {groupedByCategory.map(({ category, items }) => (
                  <section key={category.id}>
                    <div className="mb-5">
                      <h2 className="font-heading text-xl font-semibold text-[#252A25]">
                        {category.name}
                      </h2>
                      {category.description && (
                        <p className="mt-0.5 text-sm text-[#747B74]">{category.description}</p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                      {items.map((item) => (
                        <article
                          key={item.id}
                          className={`group flex flex-col overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] transition ${
                            item.is_available
                              ? 'hover:border-[#C8DFC6] hover:shadow-md'
                              : 'opacity-70'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            className="relative aspect-[4/3] w-full overflow-hidden bg-[#F3F8F1] text-left"
                          >
                            <FoodImage
                              src={item.image_url}
                              alt={item.name}
                              className={`h-full w-full transition duration-300 ${
                                item.is_available ? 'group-hover:scale-[1.03]' : 'grayscale'
                              }`}
                            />
                            {!item.is_available && (
                              <span className="absolute right-3 top-3 rounded-lg bg-[#FFFFFF]/95 px-2.5 py-1 text-xs font-medium text-[#9F2B2B] shadow-sm">
                                Sold Out
                              </span>
                            )}
                          </button>

                          <div className="flex flex-1 flex-col p-4">
                            <button
                              type="button"
                              onClick={() => setSelectedItem(item)}
                              className="text-left"
                            >
                              <h3 className="font-heading text-base font-semibold text-[#252A25] transition group-hover:text-[#244B32]">
                                {item.name}
                              </h3>
                            </button>
                            {item.description && (
                              <p className="mt-1 line-clamp-2 flex-1 text-xs leading-relaxed text-[#747B74]">
                                {item.description}
                              </p>
                            )}
                            <div className="mt-4 flex items-center justify-between border-t border-[#F0F4EE] pt-3">
                              <span className="text-sm font-semibold tabular-nums text-[#244B32]">
                                {formatPKR(item.price)}
                              </span>
                              <button
                                type="button"
                                disabled={!item.is_available}
                                onClick={() => handleQuickAdd(item)}
                                className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                {item.is_available
                                  ? item.options_json?.length > 0
                                    ? 'Options'
                                    : 'Add'
                                  : 'Unavailable'}
                              </button>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {/* Subtle Fresh Footer with Optional Public Google Review Link */}
      <footer className="border-t border-[#E5EDE3] bg-[#F3F8F1]/60 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 sm:flex-row sm:items-center sm:px-6">
          <div>
            <p className="font-heading text-sm font-semibold text-[#252A25]">
              {bundle?.settings?.restaurant_name || branding.restaurantName}
            </p>
            <p className="mt-0.5 text-xs text-[#747B74]">
              {bundle?.settings?.address || branding.address}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Link to="/track" className="font-medium text-[#548B55] hover:text-[#244B32]">
              Track an Order
            </Link>
            {branding.googleReviewUrl && (
              <a
                href={branding.googleReviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D5E6D2] bg-[#FFFFFF] px-3 py-1.5 font-medium text-[#244B32] transition hover:bg-[#F3F8F1]"
              >
                Review us on Google
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      </footer>

      {/* Mobile Floating Cart Bar */}
      {itemCount > 0 && (
        <div className="print:hidden fixed inset-x-4 bottom-4 z-30 mx-auto max-w-md sm:hidden">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="btn-accent flex w-full items-center justify-between rounded-2xl px-5 py-3.5 text-sm font-medium shadow-lg"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="h-4.5 w-4.5" />
              View Cart ({itemCount})
            </span>
            <span className="tabular-nums font-semibold">{formatPKR(subtotal)}</span>
          </button>
        </div>
      )}

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        taxPercent={bundle?.settings?.tax_percent || 0}
        serviceChargePercent={bundle?.settings?.service_charge_percent || 0}
        isAcceptingOrders={bundle?.settings?.is_accepting_orders !== false}
      />

      <ItemDetailsModal
        item={selectedItem}
        onClose={() => setSelectedItem(null)}
        onAdd={handleModalAdd}
      />
    </div>
  );
}
