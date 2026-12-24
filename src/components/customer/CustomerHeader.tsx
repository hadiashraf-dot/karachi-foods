import { ShoppingBag, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { useBranding } from '../../context/BrandingContext';
import { DEFAULT_RESTAURANT_SLUG } from '../../lib/format';
import { sanitizeImageUrl } from '../../lib/validation';

interface CustomerHeaderProps {
  restaurantName?: string;
  logoUrl?: string | null;
  onOpenCart?: () => void;
  showCartButton?: boolean;
}

export function CustomerHeader({
  restaurantName,
  logoUrl,
  onOpenCart,
  showCartButton = true,
}: CustomerHeaderProps) {
  const { itemCount, tableCode } = useCart();
  const { branding } = useBranding();

  const effectiveName = (restaurantName || branding.restaurantName).trim() || 'Restaurant';
  const safeLogo = sanitizeImageUrl(logoUrl !== undefined ? logoUrl : branding.logoUrl);
  const menuHref = tableCode
    ? `/menu/${DEFAULT_RESTAURANT_SLUG}?table=${encodeURIComponent(tableCode)}`
    : `/menu/${DEFAULT_RESTAURANT_SLUG}`;

  const initials =
    effectiveName
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0] || '')
      .join('')
      .toUpperCase() || 'KF';

  return (
    <header className="no-print sticky top-0 z-30 border-b border-[#27272E] bg-[#0B0B0D]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8">
        {/* Zone 1: Dynamic Restaurant Identity */}
        <Link
          to={menuHref}
          className="flex min-w-0 shrink-0 items-center gap-2.5 text-[#F5F5F4] whitespace-nowrap"
        >
          {safeLogo ? (
            <img
              src={safeLogo}
              alt={effectiveName}
              referrerPolicy="no-referrer"
              className="h-9 w-9 shrink-0 rounded-lg border border-[#27272E] object-cover"
            />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent font-display text-xs font-bold tracking-wider text-accent-ink">
              {initials}
            </span>
          )}
          <span className="max-w-[180px] truncate font-display text-base font-bold tracking-tight sm:max-w-[260px] sm:text-lg">
            {effectiveName}
          </span>
        </Link>

        {/* Zone 2: Minimal navigation links */}
        <nav className="hidden items-center gap-6 text-sm font-medium text-[#A1A1AA] sm:flex">
          <Link
            to={menuHref}
            className="shrink-0 whitespace-nowrap transition-colors hover:text-[#F5F5F4]"
          >
            Menu
          </Link>
          <Link
            to="/track"
            className="shrink-0 whitespace-nowrap transition-colors hover:text-[#F5F5F4]"
          >
            Track Order
          </Link>
        </nav>

        {/* Zone 3: Actions */}
        <div className="flex shrink-0 items-center gap-2">
          <Link
            to="/track"
            aria-label="Track Order"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-[#A1A1AA] transition-colors hover:bg-[#1C1C21] hover:text-[#F5F5F4] sm:hidden whitespace-nowrap"
          >
            <Search className="h-4 w-4" />
            <span>Track</span>
          </Link>

          {showCartButton && onOpenCart && (
            <button
              type="button"
              onClick={onOpenCart}
              aria-label={`Open shopping cart with ${itemCount} items`}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors whitespace-nowrap"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Cart</span>
              {itemCount > 0 && (
                <span className="rounded-md bg-black/20 px-1.5 py-0.5 text-xs font-bold tabular-nums">
                  {itemCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
