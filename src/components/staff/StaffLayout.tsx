import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ClipboardList,
  UtensilsCrossed,
  FolderKanban,
  QrCode,
  Settings,
  LogOut,
  Menu,
  X,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { DEFAULT_RESTAURANT_SLUG } from '../../lib/format';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/orders', label: 'Orders', icon: ClipboardList },
  { to: '/menu-management', label: 'Menu Items', icon: UtensilsCrossed },
  { to: '/categories', label: 'Categories', icon: FolderKanban },
  { to: '/tables', label: 'Tables', icon: QrCode },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function StaffLayout({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-16 items-center justify-between border-b border-[#E6DDD1] px-5">
        <div>
          <p className="font-display text-lg font-semibold leading-tight text-[#2C1C14]">
            DineFlow
          </p>
          <p className="text-[11px] font-medium text-[#6B584C]">Karachi Foods</p>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-[#6B584C] hover:bg-[#F3EDE3] lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Staff navigation">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#79523D] text-white'
                  : 'text-[#6B584C] hover:bg-[#F3EDE3] hover:text-[#2C1C14]'
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{label}</span>
          </NavLink>
        ))}

        <div className="pt-3">
          <Link
            to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[42px] items-center gap-3 rounded-xl px-3.5 text-sm font-medium text-[#79523D] transition-colors hover:bg-[#F8F3EE] whitespace-nowrap"
          >
            <ExternalLink className="h-4 w-4 shrink-0" />
            <span>Open Customer Menu</span>
          </Link>
        </div>
      </nav>

      <div className="border-t border-[#E6DDD1] p-4">
        {profile && (
          <div className="mb-3 px-1">
            <p className="truncate text-sm font-semibold text-[#2C1C14]">{profile.full_name}</p>
            <p className="truncate text-xs text-[#6B584C]">
              {profile.role.replace('_', ' ')} · {profile.email}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#E6DDD1] bg-white px-4 py-2 text-sm font-medium text-[#2C1C14] transition-colors hover:bg-[#FDF2F2] hover:border-[#EBCACA] hover:text-[#9B2C2C]"
        >
          <LogOut className="h-4 w-4" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF7F2] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-[#E6DDD1] lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex bg-[#2C1C14]/45 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <div className="h-full w-72 max-w-[85vw] shadow-2xl" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex min-h-16 items-center justify-between gap-4 border-b border-[#E6DDD1] bg-[#FAF7F2]/95 px-4 py-3 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E6DDD1] bg-white text-[#2C1C14] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-xl font-semibold text-[#2C1C14] sm:text-2xl">
                {title}
              </h1>
              {subtitle && (
                <p className="truncate text-xs text-[#6B584C] sm:text-sm">{subtitle}</p>
              )}
            </div>
          </div>

          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
