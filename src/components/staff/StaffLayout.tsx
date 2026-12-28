import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BellRing,
  ChefHat,
  CreditCard,
  Database,
  ExternalLink,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareHeart,
  MessageSquareText,
  QrCode,
  Settings,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getBrandInitial, useBranding } from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import { signOutStaff } from '../../services/staffService';
import {
  fetchWaiterCalls,
  isWaiterSoundMuted,
  setWaiterSoundMuted,
  subscribeToWaiterCalls,
  subscribeToWaiterMute,
} from '../../services/featureService';
import { DEFAULT_RESTAURANT_SLUG } from '../../lib/format';
import { playWaiterChime } from '../../lib/audio';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import type { WaiterCall } from '../../types/database';

interface StaffLayoutProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function StaffLayout({ title, subtitle, actions, children }: StaffLayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { profile, isAdmin } = useAuth();
  const { branding } = useBranding();
  const { showToast } = useToast();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingCalls, setPendingCalls] = useState<WaiterCall[]>([]);
  const [latestAlert, setLatestAlert] = useState<WaiterCall | null>(null);
  const [muted, setMuted] = useState<boolean>(() => isWaiterSoundMuted());
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const alertedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return subscribeToWaiterMute((next) => setMuted(next));
  }, []);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setWaiterSoundMuted(next);
  };

  useEffect(() => {
    if (!profile?.restaurant_id) return;
    let active = true;
    let hadDisconnect = false;

    const refreshCalls = async () => {
      try {
        const res = await fetchWaiterCalls(profile.restaurant_id, 50);
        if (!active || !res.supported) return;
        setPendingCalls(res.calls.filter((c) => c.status === 'pending'));
      } catch {
        // Keep layout resilient if migration hasn't been applied yet
      }
    };
    void refreshCalls();

    const unsub = subscribeToWaiterCalls(
      profile.restaurant_id,
      (call) => {
        if (call.status === 'pending') {
          setPendingCalls((prev) =>
            prev.some((c) => c.id === call.id) ? prev : [call, ...prev]
          );
          if (alertedIdsRef.current.has(call.id)) return;
          alertedIdsRef.current.add(call.id);
          setLatestAlert(call);
          if (!mutedRef.current) {
            playWaiterChime();
          }
          const orderPart = call.order_number ? ` · ${call.order_number}` : '';
          showToast(`Table ${call.table_code_snapshot}${orderPart} — Waiter requested`, 'info');
        }
      },
      (updated) => {
        setPendingCalls((prev) => {
          if (updated.status === 'pending') {
            return prev.some((c) => c.id === updated.id)
              ? prev.map((c) => (c.id === updated.id ? updated : c))
              : [updated, ...prev];
          }
          return prev.filter((c) => c.id !== updated.id);
        });
        setLatestAlert((prev) => (prev?.id === updated.id && updated.status !== 'pending' ? null : prev));
      },
      (status) => {
        if (status === 'reconnecting' || status === 'error') {
          hadDisconnect = true;
        } else if (status === 'connected' && hadDisconnect) {
          hadDisconnect = false;
          void refreshCalls();
        }
      }
    );

    return () => {
      active = false;
      unsub();
    };
  }, [profile?.restaurant_id, showToast]);

  const handleSignOut = async () => {
    await signOutStaff();
    navigate('/login', { replace: true });
  };

  const navItems: Array<{
    label: string;
    to: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
    badge?: number;
  }> = [
    { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
    { label: 'Kitchen Display', to: '/kitchen', icon: ChefHat },
    {
      label: 'Waiter Calls',
      to: '/waiter-calls',
      icon: BellRing,
      badge: pendingCalls.length > 0 ? pendingCalls.length : undefined,
    },
    { label: 'Payments', to: '/payments', icon: CreditCard, adminOnly: true },
    { label: 'Menu Items', to: '/menu-management', icon: UtensilsCrossed },
    { label: 'Categories', to: '/categories', icon: FolderTree },
    { label: 'Tables & QR', to: '/tables', icon: QrCode },
    { label: 'Reviews', to: '/reviews', icon: MessageSquareHeart },
    { label: 'Customers & Marketing', to: '/customers', icon: MessageSquareText, adminOnly: true },
    { label: 'Database Setup', to: '/database-setup', icon: Database, adminOnly: true },
    { label: 'Settings', to: '/settings', icon: Settings },
  ].filter((item) => !item.adminOnly || isAdmin);

  const isActive = (path: string) =>
    location.pathname === path || (path === '/kitchen' && location.pathname === '/orders');

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#F3F8F1]">
      {/* Brand */}
      <div className="flex h-16 items-center justify-between border-b border-[#E5EDE3] px-5">
        <Link to="/dashboard" className="flex min-w-0 items-center gap-3">
          {branding.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt={branding.restaurantName}
              className="h-9 w-9 shrink-0 rounded-xl border border-[#DCE8D9] bg-[#FFFFFF] object-cover"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#244B32] font-heading text-base font-semibold text-white">
              {getBrandInitial(branding.restaurantName)}
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate font-heading text-sm font-semibold text-[#252A25]">
              {branding.restaurantName}
            </p>
            <p className="truncate text-[11px] text-[#747B74]">Restaurant Console</p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1.5 text-[#747B74] hover:bg-[#E5EDE3] lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4.5 w-4.5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setSidebarOpen(false)}
              className={`flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                active
                  ? 'bg-[#FFFFFF] text-[#244B32] shadow-xs ring-1 ring-[#D5E6D2]'
                  : 'text-[#525A52] hover:bg-[#E8F1E5] hover:text-[#252A25]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-[#548B55]' : 'text-[#747B74]'}`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span className="flex h-5 min-w-[20px] items-center justify-center rounded-md bg-[#244B32] px-1.5 text-[11px] font-semibold tabular-nums text-white">
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Bottom Actions */}
      <div className="space-y-2 border-t border-[#E5EDE3] p-3">
        <button
          type="button"
          onClick={toggleMute}
          className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs font-medium text-[#5C635C] transition hover:bg-[#E8F1E5]"
        >
          {muted ? (
            <VolumeX className="h-4 w-4 text-[#747B74]" />
          ) : (
            <Volume2 className="h-4 w-4 text-[#548B55]" />
          )}
          {muted ? 'Alert Sound Muted' : 'Alert Sound On'}
        </button>

        <Link
          to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs font-medium text-[#244B32] transition hover:bg-[#E8F1E5]"
        >
          <ExternalLink className="h-4 w-4 text-[#548B55]" />
          Open Customer Menu
        </Link>

        <div className="flex items-center justify-between rounded-xl border border-[#DCE8D9] bg-[#FFFFFF] px-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-[#252A25]">
              {profile?.full_name || 'Staff'}
            </p>
            <p className="truncate text-[11px] capitalize text-[#747B74]">
              {(profile?.role || 'staff').replace('_', ' ')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="rounded-lg p-1.5 text-[#747B74] transition hover:bg-[#FDF1F1] hover:text-[#9F2B2B]"
            title="Sign Out"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#FFFFFF] text-[#252A25]">
      {/* Desktop Sidebar */}
      <aside className="print:hidden hidden w-64 shrink-0 border-r border-[#E5EDE3] lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="print:hidden fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#252A25]/40 backdrop-blur-[2px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-[#E5EDE3] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Realtime Waiter Alert Banner */}
        {latestAlert && location.pathname !== '/waiter-calls' && (
          <div className="print:hidden flex flex-wrap items-center justify-between gap-3 border-b border-[#B8DCB9] bg-[#E6F4E7] px-4 py-2.5 text-sm text-[#244B32] sm:px-6">
            <span className="flex items-center gap-2 font-medium">
              <BellRing className="h-4 w-4 text-[#548B55]" />
              TABLE {latestAlert.table_code_snapshot}
              {latestAlert.order_number ? ` · ${latestAlert.order_number}` : ''} — WAITER REQUESTED
            </span>
            <div className="flex items-center gap-2">
              <Link
                to="/waiter-calls"
                onClick={() => setLatestAlert(null)}
                className="rounded-lg bg-[#244B32] px-3 py-1 text-xs font-medium text-white hover:bg-[#1E3F2A]"
              >
                Open Waiter Calls
              </Link>
              <button
                type="button"
                onClick={() => setLatestAlert(null)}
                className="rounded-lg p-1 text-[#244B32] hover:bg-[#D5E6D2]"
                aria-label="Dismiss waiter alert"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Top Header */}
        <header className="print:hidden sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-[#E5EDE3] bg-[#FFFFFF]/95 px-4 py-3 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-xl border border-[#E5EDE3] p-2 text-[#252A25] hover:bg-[#F3F8F1] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-heading text-xl font-semibold text-[#252A25]">
                {title}
              </h1>
              {subtitle && <p className="truncate text-xs text-[#747B74]">{subtitle}</p>}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {pendingCalls.length > 0 && location.pathname !== '/waiter-calls' && (
              <Link
                to="/waiter-calls"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#B8DCB9] bg-[#E6F4E7] px-3 py-2 text-xs font-medium text-[#244B32] hover:bg-[#D5E6D2]"
              >
                <BellRing className="h-3.5 w-3.5" />
                {pendingCalls.length} Call{pendingCalls.length > 1 ? 's' : ''}
              </Link>
            )}
            {actions}
          </div>
        </header>

        <main className="flex-1 bg-[#FAFDF9] px-4 py-6 sm:px-6">
          <ErrorBoundary key={location.pathname} fallbackTitle={`Unable to display ${title}`}>
            {children}
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
