import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ChefHat,
  Clock,
  CheckCircle2,
  QrCode,
  RefreshCw,
  Settings,
  ShoppingBag,
  TrendingUp,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { TableRowsSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import {
  fetchDashboardStats,
  fetchStaffOrders,
  subscribeToRestaurantOrders,
} from '../../services/staffService';
import { getReadableError } from '../../services/supabase';
import { formatOrderTime, formatPKR, ORDER_STATUS_META } from '../../lib/format';
import type { DashboardStats, StaffOrder } from '../../types/database';

interface DayBucket {
  key: string;
  label: string;
  revenue: number;
  count: number;
}

function getKarachiDateKey(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
}

export function DashboardPage() {
  const { profile, isAdmin } = useAuth();
  const { branding } = useBranding();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!profile?.restaurant_id) return;
    setError(null);
    try {
      const [statsRes, ordersRes] = await Promise.all([
        fetchDashboardStats(profile.restaurant_id),
        fetchStaffOrders(profile.restaurant_id, 'all', 200),
      ]);
      setStats(statsRes);
      setOrders(ordersRes);
    } catch (err) {
      setError(getReadableError(err, 'Unable to load dashboard statistics.'));
    } finally {
      setLoading(false);
    }
  }, [profile?.restaurant_id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!profile?.restaurant_id) return;
    return subscribeToRestaurantOrders(
      profile.restaurant_id,
      () => void loadData(),
      () => void loadData()
    );
  }, [profile?.restaurant_id, loadData]);

  // Last 7 days revenue computed strictly from real Supabase orders (Asia/Karachi)
  const revenueSeries = useMemo<DayBucket[]>(() => {
    const map = new Map<string, DayBucket>();
    const today = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = getKarachiDateKey(d);
      const label = d.toLocaleDateString('en-PK', {
        weekday: 'short',
        timeZone: 'Asia/Karachi',
      });
      map.set(key, { key, label, revenue: 0, count: 0 });
    }

    for (const order of orders) {
      if (order.status === 'cancelled') continue;
      const key = getKarachiDateKey(new Date(order.created_at));
      const bucket = map.get(key);
      if (bucket) {
        bucket.revenue += Number(order.total_amount) || 0;
        bucket.count += 1;
      }
    }

    return Array.from(map.values());
  }, [orders]);

  const maxRevenue = useMemo(
    () => Math.max(1000, ...revenueSeries.map((d) => d.revenue)),
    [revenueSeries]
  );

  const peakDayKey = useMemo(() => {
    let best: DayBucket | null = null;
    for (const day of revenueSeries) {
      if (day.revenue > 0 && (!best || day.revenue > best.revenue)) best = day;
    }
    return best?.key ?? null;
  }, [revenueSeries]);

  const sevenDayTotal = useMemo(
    () => revenueSeries.reduce((sum, d) => sum + d.revenue, 0),
    [revenueSeries]
  );

  const sevenDayOrders = useMemo(
    () => revenueSeries.reduce((sum, d) => sum + d.count, 0),
    [revenueSeries]
  );

  // Popular menu items computed strictly from real order_items snapshots
  const popularItems = useMemo(() => {
    const tally = new Map<string, { name: string; quantity: number; revenue: number }>();
    for (const order of orders) {
      if (order.status === 'cancelled') continue;
      for (const item of order.order_items || []) {
        const key = item.item_name_snapshot.trim();
        if (!key) continue;
        const prev = tally.get(key) || { name: key, quantity: 0, revenue: 0 };
        prev.quantity += Number(item.quantity) || 0;
        prev.revenue += Number(item.line_total) || 0;
        tally.set(key, prev);
      }
    }
    return Array.from(tally.values())
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);
  }, [orders]);

  const maxItemQty = useMemo(
    () => Math.max(1, ...popularItems.map((i) => i.quantity)),
    [popularItems]
  );

  const recentOrders = useMemo(() => orders.slice(0, 7), [orders]);

  const activeHovered = revenueSeries.find((d) => d.key === hoveredDay) || null;

  return (
    <StaffLayout
      title="House Dashboard"
      subtitle={`Live floor & revenue ledger for ${branding.restaurantName}`}
      actions={
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] px-3.5 py-2 text-xs font-medium text-[#F5F0E8] transition-colors hover:border-[#3F393D] hover:bg-[#242225] whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5 text-copper" />
          Refresh
        </button>
      }
    >
      {error && (
        <div className="mb-5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Editorial Hairline-Divided KPI Ledger */}
      <section className="overflow-hidden rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D]">
        <div className="grid grid-cols-2 divide-x divide-y divide-[#2D2A2E] lg:grid-cols-4 lg:divide-y-0">
          <div className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 text-[#AAA4A0]">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em]">
                Total Orders
              </span>
              <ShoppingBag className="h-4 w-4 text-[#7D7672]" />
            </div>
            <p className="mt-3 font-display text-3xl font-semibold text-[#F5F0E8] tabular-nums">
              {loading ? '—' : stats?.total_orders ?? 0}
            </p>
            <p className="mt-1 text-xs text-[#7D7672]">All recorded tickets</p>
          </div>

          <div className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 text-[#AAA4A0]">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em]">
                Today&apos;s Revenue
              </span>
              <TrendingUp className="h-4 w-4 text-copper" />
            </div>
            <p className="mt-3 font-display text-3xl font-semibold text-copper tabular-nums">
              {loading ? '—' : formatPKR(stats?.today_revenue ?? 0)}
            </p>
            <p className="mt-1 text-xs text-[#7D7672]">Karachi business day</p>
          </div>

          <div className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 text-[#AAA4A0]">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em]">
                Pending
              </span>
              <Clock className="h-4 w-4 text-[#C58B68]" />
            </div>
            <p className="mt-3 font-display text-3xl font-semibold text-[#F5F0E8] tabular-nums">
              {loading ? '—' : stats?.pending_orders ?? 0}
            </p>
            <p className="mt-1 text-xs text-[#7D7672]">Awaiting acceptance</p>
          </div>

          <div className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 text-[#AAA4A0]">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em]">
                Completed
              </span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-3 font-display text-3xl font-semibold text-emerald-300 tabular-nums">
              {loading ? '—' : stats?.completed_orders ?? 0}
            </p>
            <p className="mt-1 text-xs text-[#7D7672]">Served &amp; archived</p>
          </div>
        </div>
      </section>

      {/* Quick Actions */}
      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <Link
          to="/kitchen"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-accent px-4.5 text-xs font-semibold tracking-wide text-accent-ink transition-colors whitespace-nowrap"
        >
          <ChefHat className="h-3.5 w-3.5" />
          Open Kitchen Display
        </Link>
        {isAdmin && (
          <Link
            to="/customers"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-copper-soft bg-[#1C1B1D] px-4 text-xs font-medium text-[#F5F0E8] transition-colors hover:bg-[#242225] whitespace-nowrap"
          >
            <Users className="h-3.5 w-3.5 text-copper" />
            Customers &amp; Marketing
          </Link>
        )}
        <Link
          to="/menu-management"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] px-4 text-xs font-medium text-[#F5F0E8] transition-colors hover:border-[#3F393D] hover:bg-[#242225] whitespace-nowrap"
        >
          <UtensilsCrossed className="h-3.5 w-3.5 text-[#AAA4A0]" />
          Manage Menu
        </Link>
        <Link
          to="/tables"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] px-4 text-xs font-medium text-[#F5F0E8] transition-colors hover:border-[#3F393D] hover:bg-[#242225] whitespace-nowrap"
        >
          <QrCode className="h-3.5 w-3.5 text-[#AAA4A0]" />
          Tables &amp; QR
        </Link>
        <Link
          to="/settings"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] px-4 text-xs font-medium text-[#F5F0E8] transition-colors hover:border-[#3F393D] hover:bg-[#242225] whitespace-nowrap"
        >
          <Settings className="h-3.5 w-3.5 text-[#AAA4A0]" />
          Branding &amp; Settings
        </Link>
      </div>

      {/* Dual-Panel Analytics: Revenue Chart + Popular Items */}
      <div className="mt-7 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-6 lg:col-span-7">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#2D2A2E] pb-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-copper">
                7-Day Performance
              </p>
              <h2 className="mt-1 font-display text-xl font-semibold text-[#F5F0E8]">
                Revenue Overview
              </h2>
            </div>
            <div className="text-right">
              <p className="font-display text-lg font-semibold text-[#F5F0E8] tabular-nums">
                {activeHovered ? formatPKR(activeHovered.revenue) : formatPKR(sevenDayTotal)}
              </p>
              <p className="text-xs text-[#7D7672] tabular-nums">
                {activeHovered
                  ? `${activeHovered.label} · ${activeHovered.count} order${activeHovered.count === 1 ? '' : 's'}`
                  : `${sevenDayOrders} orders · Excludes cancelled`}
              </p>
            </div>
          </div>

          <div className="mt-6">
            <svg
              viewBox="0 0 420 184"
              className="h-48 w-full overflow-visible"
              role="img"
              aria-label="Last 7 days revenue bar chart"
            >
              {[0, 0.5, 1].map((frac) => {
                const y = 144 - frac * 116;
                return (
                  <line
                    key={frac}
                    x1="0"
                    y1={y}
                    x2="420"
                    y2={y}
                    stroke="#2D2A2E"
                    strokeWidth="1"
                    strokeDasharray={frac === 0 ? undefined : '3 5'}
                  />
                );
              })}

              {revenueSeries.map((day, idx) => {
                const barWidth = 36;
                const slot = 420 / 7;
                const x = idx * slot + (slot - barWidth) / 2;
                const ratio = day.revenue > 0 ? Math.max(0.06, day.revenue / maxRevenue) : 0.025;
                const barHeight = ratio * 116;
                const y = 144 - barHeight;
                const isHovered = hoveredDay === day.key;
                const isPeakOrToday = day.key === peakDayKey || idx === 6;

                let fill = '#2D2A2E';
                if (day.revenue > 0) {
                  fill = isHovered
                    ? '#D49C7A'
                    : isPeakOrToday
                      ? '#C58B68'
                      : '#7A263A';
                }

                return (
                  <g
                    key={day.key}
                    onMouseEnter={() => setHoveredDay(day.key)}
                    onMouseLeave={() => setHoveredDay(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={x}
                      y={y}
                      width={barWidth}
                      height={barHeight}
                      rx="4"
                      fill={fill}
                      className="transition-all duration-150"
                    />
                    <text
                      x={idx * slot + slot / 2}
                      y="168"
                      textAnchor="middle"
                      fontSize="11"
                      fontFamily="Manrope, sans-serif"
                      fill={isHovered || idx === 6 ? '#F5F0E8' : '#7D7672'}
                    >
                      {day.label}
                    </text>
                    {day.revenue > 0 && (isHovered || day.key === peakDayKey) && (
                      <text
                        x={idx * slot + slot / 2}
                        y={Math.max(14, y - 8)}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="600"
                        fontFamily="IBM Plex Mono, monospace"
                        fill={isHovered ? '#F5F0E8' : '#C58B68'}
                      >
                        {Math.round(day.revenue).toLocaleString('en-PK')}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="mt-2 flex items-center gap-5 text-[11px] text-[#7D7672]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#7A263A]" />
              Daily Revenue
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#C58B68]" />
              Today / Peak Day
            </span>
          </div>
        </section>

        <section className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-6 lg:col-span-5">
          <div className="flex items-end justify-between border-b border-[#2D2A2E] pb-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-copper">
                Kitchen Favorites
              </p>
              <h2 className="mt-1 font-display text-xl font-semibold text-[#F5F0E8]">
                Popular Dishes
              </h2>
            </div>
            <span className="text-xs text-[#7D7672]">Top 5</span>
          </div>

          {loading ? (
            <div className="mt-5 space-y-3.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-[#242225]" />
              ))}
            </div>
          ) : popularItems.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-[#2D2A2E] px-4 py-10 text-center">
              <p className="text-sm text-[#AAA4A0]">No completed order items yet.</p>
              <p className="mt-1 text-xs text-[#7D7672]">
                Rankings calculate automatically from real customer orders.
              </p>
            </div>
          ) : (
            <ul className="mt-5 space-y-4">
              {popularItems.map((item, idx) => {
                const pct = Math.round((item.quantity / maxItemQty) * 100);
                return (
                  <li key={item.name} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-display text-[15px] font-medium text-[#F5F0E8]">
                        <span className="mr-2 font-mono text-xs text-copper tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        {item.name}
                      </span>
                      <span className="shrink-0 font-mono text-xs text-[#AAA4A0] tabular-nums">
                        {item.quantity} · {formatPKR(item.revenue)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#242225]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${pct}%`,
                          background: idx === 0 ? '#C58B68' : '#7A263A',
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Recent Activity */}
      <section className="mt-8">
        <div className="mb-3.5 flex items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-copper">
              Order Stream
            </p>
            <h2 className="mt-0.5 font-display text-xl font-semibold text-[#F5F0E8]">
              Recent Activity
            </h2>
          </div>
          <Link
            to="/kitchen"
            className="inline-flex items-center gap-1 text-xs font-semibold text-copper transition-colors whitespace-nowrap"
          >
            Open Kitchen Display
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading ? (
          <TableRowsSkeleton rows={5} />
        ) : recentOrders.length === 0 ? (
          <div className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] px-6 py-12 text-center">
            <p className="font-display text-lg font-medium text-[#F5F0E8]">No orders yet</p>
            <p className="mt-1 text-sm text-[#7D7672]">
              Incoming customer QR orders will appear here automatically in real time.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D]">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-[#2D2A2E] bg-[#161517] text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7D7672]">
                <tr>
                  <th className="px-5 py-3.5">Order</th>
                  <th className="px-5 py-3.5">Guest</th>
                  <th className="px-5 py-3.5">Service</th>
                  <th className="px-5 py-3.5">Time</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2D2A2E]">
                {recentOrders.map((order) => (
                  <tr key={order.id} className="transition-colors hover:bg-[#242225]/70">
                    <td className="px-5 py-3.5 font-mono text-sm font-semibold text-copper tabular-nums">
                      {order.order_number}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="font-medium text-[#F5F0E8]">{order.customer_name}</span>
                      {order.customer_phone && (
                        <span className="block font-mono text-xs text-[#7D7672] tabular-nums">
                          {order.customer_phone}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-[#AAA4A0]">
                      {order.order_type === 'dine_in'
                        ? `Table ${order.table_code_snapshot || '—'}`
                        : 'Takeaway'}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-[#AAA4A0] tabular-nums">
                      {formatOrderTime(order.created_at)}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className={`text-xs font-semibold ${ORDER_STATUS_META[order.status].textClass}`}>
                        {ORDER_STATUS_META[order.status].label}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-sm font-semibold text-[#F5F0E8] tabular-nums">
                      {formatPKR(order.total_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </StaffLayout>
  );
}
