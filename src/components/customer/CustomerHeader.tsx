import { ShoppingBag, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { DEFAULT_RESTAURANT_SLUG } from '../../lib/format';
import { sanitizeImageUrl } from '../../lib/validation';

interface CustomerHeaderProps {
  restaurantName: string;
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
  const safeLogo = sanitizeImageUrl(logoUrl);
  const menuHref = tableCode
    ? `/menu/${DEFAULT_RESTAURANT_SLUG}?table=${encodeURIComponent(tableCode)}`
    : `/menu/${DEFAULT_RESTAURANT_SLUG}`;

  return (
    <header className="sticky top-0 z-30 border-b border-[#E6DDD1] bg-[#FAF7F2]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8">
        {/* Zone 1: Restaurant Identity (configurable logo + name only, no DineFlow branding) */}
        <Link
          to={menuHref}
          className="flex min-w-0 items-center gap-2.5 text-[#2C1C14] whitespace-nowrap shrink-0"
        >
          {safeLogo ? (
            <img
              src={safeLogo}
              alt={restaurantName}
              referrerPolicy="no-referrer"
              className="h-9 w-9 shrink-0 rounded-lg object-cover"
            />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#79523D] font-display text-sm font-semibold text-white">
              {restaurantName.trim().slice(0, 2).toUpperCase() || 'KF'}
            </span>
          )}
          <span className="font-display text-lg font-semibold tracking-tight truncate max-w-[180px] sm:max-w-[260px]">
            {restaurantName}
          </span>
        </Link>

        {/* Zone 2: Minimal navigation links */}
        <nav className="hidden items-center gap-6 text-sm font-medium text-[#6B584C] sm:flex">
          <Link
            to={menuHref}
            className="transition-colors hover:text-[#2C1C14] whitespace-nowrap shrink-0"
          >
            Menu
          </Link>
          <Link
            to="/track"
            className="transition-colors hover:text-[#2C1C14] whitespace-nowrap shrink-0"
          >
            Track Order
          </Link>
        </nav>

        {/* Zone 3: Primary action (Cart or Track shortcut) */}
        <div className="flex items-center gap-2 shrink-0">
          <Link
            to="/track"
            aria-label="Track Order"
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-[#6B584C] transition-colors hover:bg-[#F3EDE3] hover:text-[#2C1C14] sm:hidden whitespace-nowrap"
          >
            <Search className="h-4 w-4" />
            <span>Track</span>
          </Link>

          {showCartButton && onOpenCart && (
            <button
              type="button"
              onClick={onOpenCart}
              aria-label={`Open shopping cart with ${itemCount} items`}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#79523D] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#664432] whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Cart</span>
              {itemCount > 0 && (
                <span className="rounded-md bg-white/20 px-1.5 py-0.5 text-xs font-semibold tabular-nums">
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
