import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BellRing,
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  MessageSquareText,
  QrCode,
  RefreshCw,
  ShoppingBag,
  Star,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { CardListSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import {
  fetchDashboardStats,
  fetchStaffOrders,
  subscribeToRestaurantOrders,
} from '../../services/staffService';
import { fetchRestaurantReviews } from '../../services/featureService';
import {
  formatOrderTime,
  formatPKR,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
} from '../../lib/format';
import type { CustomerReview, DashboardStats, StaffOrder } from '../../types/database';

export function DashboardPage() {
  const { profile, isAdmin } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      if (!profile?.restaurant_id) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [st, list, revRes] = await Promise.all([
          fetchDashboardStats(profile.restaurant_id),
          fetchStaffOrders(profile.restaurant_id, 'all', 200),
          profile.is_active
            ? fetchRestaurantReviews(profile.restaurant_id).catch(() => ({
                supported: true,
                reviews: [] as CustomerReview[],
              }))
            : Promise.resolve({ supported: true, reviews: [] as CustomerReview[] }),
        ]);
        setStats(st);
        setOrders(list);
        setReviews(revRes.reviews);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [profile?.restaurant_id]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  useEffect(() => {
    if (!profile?.restaurant_id) return;
    return subscribeToRestaurantOrders(
      profile.restaurant_id,
      () => void loadData(true),
      () => void loadData(true)
    );
  }, [profile?.restaurant_id, loadData]);

  const revenueSeries = useMemo(() => {
    const days: Array<{ key: string; label: string; revenue: number; orders: number }> = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-PK', { weekday: 'short' });
      days.push({ key, label, revenue: 0, orders: 0 });
    }
    const byKey = new Map(days.map((d) => [d.key, d]));
    for (const order of orders) {
      if (order.status === 'cancelled') continue;
      const key = order.created_at.slice(0, 10);
      const bucket = byKey.get(key);
      if (bucket) {
        bucket.revenue += order.total_amount;
        bucket.orders += 1;
      }
    }
    return days;
  }, [orders]);

  const popularDishes = useMemo(() => {
    const map = new Map<string, { name: string; count: number; revenue: number }>();
    for (const order of orders) {
      if (order.status === 'cancelled') continue;
      for (const item of order.order_items || []) {
        const cur = map.get(item.item_name_snapshot) || {
          name: item.item_name_snapshot,
          count: 0,
          revenue: 0,
        };
        cur.count += item.quantity;
        cur.revenue += item.line_total;
        map.set(item.item_name_snapshot, cur);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [orders]);

  const pendingPayments = useMemo(
    () => orders.filter((o) => o.payment_status === 'pending_verification').length,
    [orders]
  );

  return (
    <StaffLayout
      title="Dashboard"
      subtitle="Overview of today's kitchen activity, revenue, and guest requests"
      actions={
        <button
          type="button"
          onClick={() => void loadData(false)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#252A25] hover:bg-[#F3F8F1]"
        >
          <RefreshCw className="h-3.5 w-3.5 text-[#548B55]" />
          Refresh
        </button>
      }
    >
      {error && (
        <div className="mb-5 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] p-4 text-sm text-[#9F2B2B]">
          {error}
        </div>
      )}

      {loading ? (
        <CardListSkeleton rows={5} />
      ) : (
        <div className="space-y-6">
          {/* Compact KPI Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-[#747B74]">Total Orders</p>
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F3F8F1] text-[#548B55]">
                  <ShoppingBag className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 font-heading text-2xl font-semibold tabular-nums text-[#252A25]">
                {stats?.total_orders ?? 0}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-[#747B74]">Today&apos;s Revenue</p>
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E6F4E7] text-[#244B32]">
                  <TrendingUp className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 font-heading text-2xl font-semibold tabular-nums text-[#244B32]">
                {formatPKR(stats?.today_revenue ?? 0)}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-[#747B74]">Pending Orders</p>
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF7E6] text-[#8A5A10]">
                  <Clock className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 font-heading text-2xl font-semibold tabular-nums text-[#252A25]">
                {stats?.pending_orders ?? 0}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-[#747B74]">Completed Orders</p>
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F3F8F1] text-[#548B55]">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 font-heading text-2xl font-semibold tabular-nums text-[#252A25]">
                {stats?.completed_orders ?? 0}
              </p>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Link
              to="/kitchen"
              className="flex items-center gap-2.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-4 py-3 text-xs font-medium text-[#252A25] transition hover:border-[#C8DFC6] hover:bg-[#F3F8F1]"
            >
              <ChefHat className="h-4 w-4 text-[#548B55]" />
              Kitchen Display
            </Link>
            <Link
              to="/waiter-calls"
              className="flex items-center gap-2.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-4 py-3 text-xs font-medium text-[#252A25] transition hover:border-[#C8DFC6] hover:bg-[#F3F8F1]"
            >
              <BellRing className="h-4 w-4 text-[#548B55]" />
              Waiter Calls
            </Link>
            {isAdmin && (
              <Link
                to="/payments"
                className="flex items-center justify-between gap-2 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-4 py-3 text-xs font-medium text-[#252A25] transition hover:border-[#C8DFC6] hover:bg-[#F3F8F1]"
              >
                <span className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-[#548B55]" />
                  Payments
                </span>
                {pendingPayments > 0 && (
                  <span className="rounded-md bg-[#FEF7E6] px-1.5 py-0.5 text-[10px] font-semibold text-[#8A5A10]">
                    {pendingPayments}
                  </span>
                )}
              </Link>
            )}
            <Link
              to="/tables"
              className="flex items-center gap-2.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-4 py-3 text-xs font-medium text-[#252A25] transition hover:border-[#C8DFC6] hover:bg-[#F3F8F1]"
            >
              <QrCode className="h-4 w-4 text-[#548B55]" />
              Tables &amp; QR
            </Link>
            {isAdmin && (
              <Link
                to="/customers"
                className="flex items-center gap-2.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-4 py-3 text-xs font-medium text-[#252A25] transition hover:border-[#C8DFC6] hover:bg-[#F3F8F1]"
              >
                <MessageSquareText className="h-4 w-4 text-[#548B55]" />
                WhatsApp CRM
              </Link>
            )}
          </div>

          {/* Chart + Popular Items */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs lg:col-span-7">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="font-heading text-base font-semibold text-[#252A25]">
                    7-Day Revenue
                  </h2>
                  <p className="text-xs text-[#747B74]">Confirmed and completed sales in PKR</p>
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={revenueSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5EDE3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: '#747B74' }}
                      axisLine={{ stroke: '#E5EDE3' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#747B74' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F3F8F1' }}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E5EDE3',
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: '#252A25',
                      }}
                      formatter={(val: unknown) => [formatPKR(Number(val) || 0), 'Revenue']}
                    />
                    <Bar dataKey="revenue" fill="#548B55" radius={[8, 8, 0, 0]} maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs lg:col-span-5">
              <h2 className="font-heading text-base font-semibold text-[#252A25]">
                Popular Menu Items
              </h2>
              <p className="mb-4 text-xs text-[#747B74]">Top ordered dishes from recent tickets</p>
              {popularDishes.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#747B74]">
                  No item sales recorded yet.
                </p>
              ) : (
                <ul className="space-y-3">
                  {popularDishes.map((dish, idx) => (
                    <li
                      key={dish.name}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#EEF3EC] bg-[#FAFDF9] px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#252A25]">
                          {idx + 1}. {dish.name}
                        </p>
                        <p className="text-xs text-[#747B74]">{dish.count} sold</p>
                      </div>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-[#244B32]">
                        {formatPKR(dish.revenue)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Recent Activity */}
          <section className="overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-xs">
            <div className="flex items-center justify-between border-b border-[#E5EDE3] px-5 py-4">
              <h2 className="font-heading text-base font-semibold text-[#252A25]">
                Recent Orders
              </h2>
              <Link
                to="/kitchen"
                className="text-xs font-medium text-[#548B55] hover:text-[#244B32]"
              >
                Open Kitchen Display
              </Link>
            </div>
            {orders.length === 0 ? (
              <p className="p-8 text-center text-sm text-[#747B74]">No orders yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F3F8F1]/60 text-xs font-medium uppercase tracking-wider text-[#747B74]">
                    <tr>
                      <th className="px-5 py-3">Order</th>
                      <th className="px-5 py-3">Customer</th>
                      <th className="px-5 py-3">Payment</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3EC]">
                    {orders.slice(0, 8).map((order) => {
                      const meta = ORDER_STATUS_META[order.status];
                      return (
                        <tr key={order.id} className="hover:bg-[#FAFDF9]">
                          <td className="px-5 py-3">
                            <p className="font-medium tabular-nums text-[#244B32]">
                              {order.order_number}
                            </p>
                            <p className="text-[11px] text-[#747B74]">
                              {order.order_type === 'dine_in'
                                ? `Table ${order.table_code_snapshot || '—'}`
                                : 'Takeaway'}{' '}
                              · {formatOrderTime(order.created_at)}
                            </p>
                          </td>
                          <td className="px-5 py-3 text-[#252A25]">{order.customer_name}</td>
                          <td className="px-5 py-3 text-xs text-[#5C635C]">
                            {PAYMENT_METHOD_LABELS[order.payment_method] || order.payment_method}
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${meta.bgClass} ${meta.borderClass} ${meta.textClass}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right font-semibold tabular-nums text-[#252A25]">
                            {formatPKR(order.total_amount)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Recent Customer Reviews */}
          <section className="overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-xs">
            <div className="flex items-center justify-between border-b border-[#E5EDE3] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <h2 className="font-heading text-base font-semibold text-[#252A25]">
                  Recent Customer Reviews
                </h2>
                {reviews.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#B8DCB9] bg-[#E6F4E7] px-2 py-0.5 text-xs font-medium text-[#244B32]">
                    <Star className="h-3 w-3 fill-[#548B55] text-[#548B55]" />
                    {(
                      reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
                    ).toFixed(1)}{' '}
                    ({reviews.length})
                  </span>
                )}
              </div>
              <Link
                to="/reviews"
                className="text-xs font-medium text-[#548B55] hover:text-[#244B32]"
              >
                Manage Reviews
              </Link>
            </div>
            {reviews.length === 0 ? (
              <p className="p-8 text-center text-sm text-[#747B74]">
                No customer reviews submitted yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-3">
                {reviews.slice(0, 3).map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-xl border border-[#EEF3EC] bg-[#FAFDF9] p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium text-[#252A25]">
                        {rev.customer_name || 'Guest'}
                      </p>
                      <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#244B32]">
                        {rev.rating}
                        <Star className="h-3 w-3 fill-[#548B55] text-[#548B55]" />
                      </span>
                    </div>
                    {rev.feedback && (
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#5C635C]">
                        {rev.feedback}
                      </p>
                    )}
                    <p className="mt-2 text-[11px] text-[#747B74]">
                      {rev.order_number ? `${rev.order_number} · ` : ''}
                      {formatOrderTime(rev.created_at)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </StaffLayout>
  );
}
