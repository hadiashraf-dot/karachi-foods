import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ChefHat,
  UtensilsCrossed,
  FolderKanban,
  QrCode,
  Users,
  Settings,
  LogOut,
  Menu,
  X,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { DEFAULT_RESTAURANT_SLUG } from '../../lib/format';

const NAV_ITEMS: Array<{
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  matchAlso?: string[];
  adminOnly?: boolean;
}> = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/kitchen', label: 'Kitchen Display', icon: ChefHat, matchAlso: ['/orders'] },
  { to: '/customers', label: 'Customers & Marketing', icon: Users, adminOnly: true },
  { to: '/menu-management', label: 'Menu Items', icon: UtensilsCrossed },
  { to: '/categories', label: 'Categories', icon: FolderKanban },
  { to: '/tables', label: 'Tables & QR', icon: QrCode },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function StaffLayout({
  title,
  subtitle,
  actions,
  fullWidth = false,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  fullWidth?: boolean;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { profile, isAdmin, signOut } = useAuth();
  const { branding } = useBranding();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  const initials =
    branding.restaurantName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0] || '')
      .join('')
      .toUpperCase() || 'KF';

  const visibleNavItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#111114]">
      <div className="flex h-16 items-center justify-between gap-2 border-b border-[#27272E] px-4">
        <Link
          to="/dashboard"
          onClick={() => setMobileOpen(false)}
          className="flex min-w-0 items-center gap-2.5"
        >
          {branding.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt={branding.restaurantName}
              referrerPolicy="no-referrer"
              className="h-9 w-9 shrink-0 rounded-lg border border-[#27272E] object-cover"
            />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent font-display text-xs font-bold tracking-wider text-accent-ink">
              {initials}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-bold leading-tight text-[#F5F5F4]">
              {branding.restaurantName}
            </p>
            <p className="truncate text-[11px] font-medium text-[#71717A]">Management Console</p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-[#1C1C21] hover:text-[#F5F5F4] lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Staff navigation">
        {visibleNavItems.map(({ to, label, icon: Icon, matchAlso }) => {
          const forceActive = matchAlso?.some((alt) => location.pathname.startsWith(alt));
          return (
            <NavLink
              key={to}
              to={to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) => {
                const active = isActive || forceActive;
                return `flex min-h-[42px] items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-accent text-accent-ink font-semibold'
                    : 'text-[#A1A1AA] hover:bg-[#1C1C21] hover:text-[#F5F5F4]'
                }`;
              }}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          );
        })}

        <div className="mt-3 border-t border-[#27272E] pt-3">
          <Link
            to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[42px] items-center gap-3 rounded-xl px-3.5 text-sm font-medium text-accent transition-colors hover:bg-accent-soft whitespace-nowrap"
          >
            <ExternalLink className="h-4 w-4 shrink-0" />
            <span>Open Customer Menu</span>
          </Link>
        </div>
      </nav>

      <div className="border-t border-[#27272E] p-4">
        {profile && (
          <div className="mb-3 px-1">
            <p className="truncate text-sm font-semibold text-[#F5F5F4]">{profile.full_name}</p>
            <p className="truncate text-xs text-[#71717A]">
              {profile.role.replace('_', ' ')} · {profile.email}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[#27272E] bg-[#141417] px-4 py-2 text-sm font-medium text-[#A1A1AA] transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B0B0D] text-[#F5F5F4] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-[#27272E] lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex bg-black/75 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <div className="h-full w-72 max-w-[85vw] border-r border-[#27272E] shadow-2xl" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-[#27272E] bg-[#0B0B0D]/90 px-4 py-3 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#27272E] bg-[#141417] text-[#F5F5F4] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg font-bold tracking-tight text-[#F5F5F4] sm:text-xl">
                {title}
              </h1>
              {subtitle && (
                <p className="truncate text-xs text-[#71717A]">{subtitle}</p>
              )}
            </div>
          </div>

          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>

        <main
          className={`mx-auto w-full flex-1 px-4 py-5 sm:px-6 lg:px-8 ${
            fullWidth ? 'max-w-[1600px]' : 'max-w-6xl'
          }`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
