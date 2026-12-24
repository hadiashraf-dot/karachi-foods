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

  const sevenDayTotal = useMemo(
    () => revenueSeries.reduce((sum, d) => sum + d.revenue, 0),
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
      title="Dashboard"
      subtitle={`Live overview for ${branding.restaurantName}`}
      actions={
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#27272E] bg-[#141417] px-3.5 py-2 text-xs font-medium text-[#F5F5F4] transition-colors hover:bg-[#1C1C21] whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      }
    >
      {error && (
        <div className="mb-5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Compact KPI Stat Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#27272E] bg-[#141417] p-4 sm:p-5">
          <div className="flex items-center justify-between text-[#71717A]">
            <span className="text-xs font-medium">Total Orders</span>
            <ShoppingBag className="h-4 w-4" />
          </div>
          <p className="mt-2.5 font-display text-2xl font-bold text-[#F5F5F4] tabular-nums">
            {loading ? '—' : stats?.total_orders ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-[#27272E] bg-[#141417] p-4 sm:p-5">
          <div className="flex items-center justify-between text-[#71717A]">
            <span className="text-xs font-medium">Today&apos;s Revenue</span>
            <TrendingUp className="h-4 w-4 text-accent" />
          </div>
          <p className="mt-2.5 font-display text-2xl font-bold text-accent tabular-nums">
            {loading ? '—' : formatPKR(stats?.today_revenue ?? 0)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#27272E] bg-[#141417] p-4 sm:p-5">
          <div className="flex items-center justify-between text-[#71717A]">
            <span className="text-xs font-medium">Pending Orders</span>
            <Clock className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2.5 font-display text-2xl font-bold text-amber-300 tabular-nums">
            {loading ? '—' : stats?.pending_orders ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-[#27272E] bg-[#141417] p-4 sm:p-5">
          <div className="flex items-center justify-between text-[#71717A]">
            <span className="text-xs font-medium">Completed Orders</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2.5 font-display text-2xl font-bold text-emerald-300 tabular-nums">
            {loading ? '—' : stats?.completed_orders ?? 0}
          </p>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Link
          to="/kitchen"
          className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-accent px-4 text-xs font-bold text-accent-ink whitespace-nowrap"
        >
          <ChefHat className="h-3.5 w-3.5" />
          Open Kitchen Display
        </Link>
        {isAdmin && (
          <Link
            to="/customers"
            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-[#27272E] bg-[#141417] px-3.5 text-xs font-medium text-[#F5F5F4] transition-colors hover:border-[#35353E] hover:bg-[#1C1C21] whitespace-nowrap"
          >
            <Users className="h-3.5 w-3.5 text-accent" />
            Customers &amp; Marketing
          </Link>
        )}
        <Link
          to="/menu-management"
          className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-[#27272E] bg-[#141417] px-3.5 text-xs font-medium text-[#F5F5F4] transition-colors hover:border-[#35353E] hover:bg-[#1C1C21] whitespace-nowrap"
        >
          <UtensilsCrossed className="h-3.5 w-3.5 text-[#A1A1AA]" />
          Manage Menu
        </Link>
        <Link
          to="/tables"
          className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-[#27272E] bg-[#141417] px-3.5 text-xs font-medium text-[#F5F5F4] transition-colors hover:border-[#35353E] hover:bg-[#1C1C21] whitespace-nowrap"
        >
          <QrCode className="h-3.5 w-3.5 text-[#A1A1AA]" />
          Tables &amp; QR
        </Link>
        <Link
          to="/settings"
          className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-[#27272E] bg-[#141417] px-3.5 text-xs font-medium text-[#F5F5F4] transition-colors hover:border-[#35353E] hover:bg-[#1C1C21] whitespace-nowrap"
        >
          <Settings className="h-3.5 w-3.5 text-[#A1A1AA]" />
          Branding &amp; Settings
        </Link>
      </div>

      {/* Revenue Chart + Popular Items */}
      <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-2xl border border-[#27272E] bg-[#141417] p-5 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#F5F5F4]">
                Revenue Overview (Last 7 Days)
              </h2>
              <p className="mt-0.5 text-xs text-[#71717A]">
                {activeHovered
                  ? `${activeHovered.label}: ${formatPKR(activeHovered.revenue)} (${activeHovered.count} order${activeHovered.count === 1 ? '' : 's'})`
                  : `7-day total: ${formatPKR(sevenDayTotal)} · Excludes cancelled orders`}
              </p>
            </div>
          </div>

          <div className="mt-6">
            <svg
              viewBox="0 0 420 180"
              className="h-44 w-full overflow-visible"
              role="img"
              aria-label="Last 7 days revenue bar chart"
            >
              {/* Subtle horizontal baseline grid */}
              {[0, 0.5, 1].map((frac) => {
                const y = 140 - frac * 116;
                return (
                  <line
                    key={frac}
                    x1="0"
                    y1={y}
                    x2="420"
                    y2={y}
                    stroke="#27272E"
                    strokeWidth="1"
                    strokeDasharray={frac === 0 ? undefined : '3 4'}
                  />
                );
              })}

              {revenueSeries.map((day, idx) => {
                const barWidth = 34;
                const slot = 420 / 7;
                const x = idx * slot + (slot - barWidth) / 2;
                const ratio = day.revenue > 0 ? Math.max(0.06, day.revenue / maxRevenue) : 0.02;
                const barHeight = ratio * 116;
                const y = 140 - barHeight;
                const isActive = hoveredDay === day.key || idx === 6;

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
                      rx="6"
                      fill={
                        day.revenue === 0
                          ? '#27272E'
                          : isActive
                            ? 'var(--accent)'
                            : 'rgba(var(--accent-rgb), 0.45)'
                      }
                      className="transition-all duration-150"
                    />
                    <text
                      x={idx * slot + slot / 2}
                      y="162"
                      textAnchor="middle"
                      fontSize="11"
                      fill={isActive ? '#F5F5F4' : '#71717A'}
                    >
                      {day.label}
                    </text>
                    {day.revenue > 0 && hoveredDay === day.key && (
                      <text
                        x={idx * slot + slot / 2}
                        y={Math.max(14, y - 8)}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="600"
                        fill="#F5F5F4"
                      >
                        {Math.round(day.revenue).toLocaleString('en-PK')}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        <section className="rounded-2xl border border-[#27272E] bg-[#141417] p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#F5F5F4]">
              Popular Menu Items
            </h2>
            <span className="text-xs text-[#71717A]">Top 5 sold</span>
          </div>

          {loading ? (
            <div className="mt-4 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-9 animate-pulse rounded-lg bg-[#1C1C21]" />
              ))}
            </div>
          ) : popularItems.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-[#27272E] px-4 py-8 text-center">
              <p className="text-sm text-[#A1A1AA]">No completed order items yet.</p>
              <p className="mt-1 text-xs text-[#71717A]">
                Rankings calculate automatically from real customer orders.
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-3.5">
              {popularItems.map((item, idx) => {
                const pct = Math.round((item.quantity / maxItemQty) * 100);
                return (
                  <li key={item.name} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="truncate font-medium text-[#F5F5F4]">
                        <span className="mr-1.5 font-mono text-xs text-accent tabular-nums">
                          {idx + 1}.
                        </span>
                        {item.name}
                      </span>
                      <span className="shrink-0 text-xs text-[#A1A1AA] tabular-nums">
                        {item.quantity} sold · {formatPKR(item.revenue)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#222228]">
                      <div
                        className="h-full rounded-full bg-accent transition-all duration-300"
                        style={{ width: `${pct}%` }}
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
      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="font-display text-base font-bold text-[#F5F5F4]">Recent Activity</h2>
          <Link
            to="/kitchen"
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline whitespace-nowrap"
          >
            Open Kitchen Display
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading ? (
          <TableRowsSkeleton rows={5} />
        ) : recentOrders.length === 0 ? (
          <div className="rounded-2xl border border-[#27272E] bg-[#141417] px-6 py-10 text-center">
            <p className="font-display text-base font-semibold text-[#F5F5F4]">No orders yet</p>
            <p className="mt-1 text-sm text-[#71717A]">
              Incoming customer QR orders will appear here automatically in real time.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[#27272E] bg-[#141417]">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-[#27272E] bg-[#111114] text-xs font-medium text-[#71717A]">
                <tr>
                  <th className="px-5 py-3">Order</th>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Type</th>
                  <th className="px-5 py-3">Time</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272E]">
                {recentOrders.map((order) => (
                  <tr key={order.id} className="transition-colors hover:bg-[#1C1C21]/70">
                    <td className="px-5 py-3.5 font-mono text-sm font-bold text-[#F5F5F4] tabular-nums">
                      {order.order_number}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="font-medium text-[#F5F5F4]">{order.customer_name}</span>
                      {order.customer_phone && (
                        <span className="block text-xs text-[#71717A] tabular-nums">
                          {order.customer_phone}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-[#A1A1AA]">
                      {order.order_type === 'dine_in'
                        ? `Table ${order.table_code_snapshot || '—'}`
                        : 'Takeaway'}
                    </td>
                    <td className="px-5 py-3.5 text-[#A1A1AA] tabular-nums">
                      {formatOrderTime(order.created_at)}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className={`text-xs font-semibold ${ORDER_STATUS_META[order.status].textClass}`}>
                        {ORDER_STATUS_META[order.status].label}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold text-[#F5F5F4] tabular-nums">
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
