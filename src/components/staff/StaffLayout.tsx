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
    <div className="flex h-full flex-col bg-[#161517]">
      {/* Brand Header */}
      <div className="flex h-20 items-center justify-between gap-2 border-b border-[#2D2A2E] px-5">
        <Link
          to="/dashboard"
          onClick={() => setMobileOpen(false)}
          className="flex min-w-0 items-center gap-3"
        >
          {branding.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt={branding.restaurantName}
              referrerPolicy="no-referrer"
              className="h-10 w-10 shrink-0 rounded-lg border border-[#3F393D] object-cover"
            />
          ) : (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#C58B68]/40 bg-[#7A263A] font-display text-sm font-semibold tracking-wider text-[#F5F0E8]">
              {initials}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate font-display text-base font-semibold leading-tight text-[#F5F0E8]">
              {branding.restaurantName}
            </p>
            <p className="mt-0.5 truncate text-[11px] font-medium tracking-wide text-[#C58B68]">
              House Operations
            </p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-[#AAA4A0] hover:bg-[#242225] hover:text-[#F5F0E8] lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-5" aria-label="Staff navigation">
        {visibleNavItems.map(({ to, label, icon: Icon, matchAlso }) => {
          const forceActive = matchAlso?.some((alt) => location.pathname.startsWith(alt));
          return (
            <NavLink
              key={to}
              to={to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) => {
                const active = isActive || forceActive;
                return `group flex min-h-[44px] items-center gap-3 rounded-lg px-3.5 text-sm transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-accent font-semibold text-accent-ink shadow-sm shadow-black/30'
                    : 'font-medium text-[#AAA4A0] hover:bg-[#242225] hover:text-[#F5F0E8]'
                }`;
              }}
            >
              {({ isActive }) => {
                const active = isActive || forceActive;
                return (
                  <>
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-colors ${
                        active ? 'text-[#F5F0E8]' : 'text-[#7D7672] group-hover:text-[#C58B68]'
                      }`}
                    />
                    <span className="truncate">{label}</span>
                  </>
                );
              }}
            </NavLink>
          );
        })}

        <div className="my-4 h-px bg-[#2D2A2E]" />

        <Link
          to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-[42px] items-center gap-3 rounded-lg px-3.5 text-sm font-medium text-[#C58B68] transition-colors hover:bg-[#C58B68]/10 hover:text-[#D49C7A] whitespace-nowrap"
        >
          <ExternalLink className="h-4 w-4 shrink-0" />
          <span>Open Customer Menu</span>
        </Link>
      </nav>

      {/* Account Footer */}
      <div className="border-t border-[#2D2A2E] p-4">
        {profile && (
          <div className="mb-3 px-1">
            <p className="truncate text-sm font-semibold text-[#F5F0E8]">{profile.full_name}</p>
            <p className="mt-0.5 truncate text-xs text-[#AAA4A0]">
              {profile.role.replace('_', ' ')} · {profile.email}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#3F393D] bg-[#1C1B1D] px-4 py-2 text-sm font-medium text-[#AAA4A0] transition-colors hover:border-[#7A263A] hover:bg-[#7A263A]/20 hover:text-[#F5F0E8]"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#111112] text-[#F5F0E8] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-[#2D2A2E] lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex bg-black/80 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <div
            className="h-full w-72 max-w-[85vw] border-r border-[#2D2A2E] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex min-h-20 flex-wrap items-center justify-between gap-3 border-b border-[#2D2A2E] bg-[#111112]/92 px-4 py-3 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#3F393D] bg-[#1C1B1D] text-[#F5F0E8] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-2xl font-semibold tracking-tight text-[#F5F0E8]">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-0.5 truncate text-xs text-[#AAA4A0]">{subtitle}</p>
              )}
            </div>
          </div>

          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>}
        </header>

        <main
          className={`mx-auto w-full flex-1 px-4 py-6 sm:px-6 lg:px-8 ${
            fullWidth ? 'max-w-[1640px]' : 'max-w-6xl'
          }`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
