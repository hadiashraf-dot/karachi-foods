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

  return (
    <header className="no-print sticky top-0 z-30 border-b border-[#2D2A2E] bg-[#111112]/92 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
        {/* Zone 1: Single-line Editorial Brand Mark */}
        <Link
          to={menuHref}
          className="flex min-w-0 shrink-0 items-center gap-2.5 text-[#F5F0E8] whitespace-nowrap"
        >
          {safeLogo && (
            <img
              src={safeLogo}
              alt={effectiveName}
              referrerPolicy="no-referrer"
              className="h-8 w-8 shrink-0 rounded-md border border-[#3F393D] object-cover"
            />
          )}
          <span className="max-w-[190px] truncate font-display text-lg font-semibold tracking-tight text-[#F5F0E8] sm:max-w-[260px] sm:text-xl">
            {effectiveName}
          </span>
        </Link>

        {/* Zone 2: Clean Typography Nav Links */}
        <nav className="hidden items-center gap-7 text-sm font-medium text-[#AAA4A0] sm:flex">
          <Link
            to={menuHref}
            className="shrink-0 whitespace-nowrap transition-colors hover:text-[#F5F0E8]"
          >
            Menu
          </Link>
          <Link
            to="/track"
            className="shrink-0 whitespace-nowrap transition-colors hover:text-[#F5F0E8]"
          >
            Track Order
          </Link>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex shrink-0 items-center gap-2">
          <Link
            to="/track"
            aria-label="Track Order"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-[#AAA4A0] transition-colors hover:text-[#F5F0E8] sm:hidden whitespace-nowrap"
          >
            <Search className="h-4 w-4" />
            <span>Track</span>
          </Link>

          {showCartButton && onOpenCart && (
            <button
              type="button"
              onClick={onOpenCart}
              aria-label={`Open shopping cart with ${itemCount} items`}
              className="bg-accent inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-accent-ink transition-colors whitespace-nowrap"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Order</span>
              {itemCount > 0 && (
                <span className="font-mono text-xs font-semibold text-[#F5F0E8]/90 tabular-nums">
                  ({itemCount})
                </span>
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
