import React from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag, Search, MapPin, ShieldCheck } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useBranding } from '../../context/BrandingContext';
import { DEFAULT_RESTAURANT_SLUG } from '../../lib/format';

interface CustomerHeaderProps {
  restaurantName?: string;
  tableCode?: string | null;
  logoUrl?: string | null;
  onOpenCart: () => void;
}

export function CustomerHeader({
  restaurantName,
  tableCode,
  logoUrl,
  onOpenCart,
}: CustomerHeaderProps) {
  const { itemCount } = useCart();
  const { branding } = useBranding();

  const displayName = restaurantName || branding.restaurantName;
  const displayLogo = logoUrl !== undefined ? logoUrl : branding.logoUrl;

  return (
    <header className="print:hidden sticky top-0 z-30 border-b border-[#E5EDE3] bg-[#FFFFFF]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          to={`/menu/${DEFAULT_RESTAURANT_SLUG}${tableCode ? `?table=${encodeURIComponent(tableCode)}` : ''}`}
          className="flex min-w-0 items-center gap-3"
        >
          {displayLogo ? (
            <img
              src={displayLogo}
              alt={displayName}
              className="h-9 w-9 shrink-0 rounded-xl border border-[#E5EDE3] bg-[#F3F8F1] object-cover"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#244B32] font-heading text-base font-semibold text-white">
              {(displayName || 'K').slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate font-heading text-base font-semibold text-[#252A25]">
              {displayName}
            </p>
            {tableCode ? (
              <p className="flex items-center gap-1 text-[11px] font-medium text-[#548B55]">
                <MapPin className="h-3 w-3" />
                Table {tableCode}
              </p>
            ) : (
              <p className="hidden text-[11px] text-[#747B74] sm:block">
                Fresh Dine-In &amp; Takeaway
              </p>
            )}
          </div>
        </Link>

        <nav className="flex shrink-0 items-center gap-2 sm:gap-2.5">
          <Link
            to="/track"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-2 text-xs font-medium whitespace-nowrap text-[#252A25] transition hover:bg-[#F3F8F1]"
          >
            <Search className="h-3.5 w-3.5 text-[#548B55]" />
            <span>Track Order</span>
          </Link>

          <Link
            to="/login"
            className="hidden items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-2 text-xs font-medium whitespace-nowrap text-[#5C635C] transition hover:bg-[#F3F8F1] hover:text-[#252A25] sm:inline-flex"
            title="Staff Portal"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#548B55]" />
            <span>Staff</span>
          </Link>

          <button
            type="button"
            onClick={onOpenCart}
            className="btn-accent relative inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium whitespace-nowrap shadow-sm sm:px-4 sm:text-sm"
            aria-label={`Open cart with ${itemCount} items`}
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="hidden sm:inline">Cart</span>
            <span className="flex h-5 min-w-[20px] items-center justify-center rounded-md bg-[#FFFFFF]/20 px-1 text-[11px] font-semibold tabular-nums">
              {itemCount}
            </span>
          </button>
        </nav>
      </div>
    </header>
  );
}
