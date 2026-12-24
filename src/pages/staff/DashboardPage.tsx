import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { TableRowsSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import {
  fetchDashboardStats,
  fetchStaffOrders,
  subscribeToRestaurantOrders,
} from '../../services/staffService';
import { getReadableError } from '../../services/supabase';
import { formatOrderTime, formatPKR, ORDER_STATUS_META } from '../../lib/format';
import type { DashboardStats, StaffOrder } from '../../types/database';

export function DashboardPage() {
  const { profile } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recentOrders, setRecentOrders] = useState<StaffOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!profile?.restaurant_id) return;
    setError(null);
    try {
      const [statsRes, ordersRes] = await Promise.all([
        fetchDashboardStats(profile.restaurant_id),
        fetchStaffOrders(profile.restaurant_id, 'all', 8),
      ]);
      setStats(statsRes);
      setRecentOrders(ordersRes);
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

  return (
    <StaffLayout
      title="Dashboard"
      subtitle="Live overview of Karachi Foods orders and daily revenue"
      actions={
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E6DDD1] bg-white px-3.5 py-2 text-xs font-medium text-[#2C1C14] hover:bg-[#F3EDE3] whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      }
    >
      {error && (
        <div className="mb-6 rounded-xl border border-[#EBCACA] bg-[#FDF2F2] px-4 py-3 text-sm text-[#9B2C2C]">
          {error}
        </div>
      )}

      {/* Compact Professional Statistic Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E6DDD1] bg-white p-5">
          <p className="text-xs font-medium text-[#6B584C]">Total Orders</p>
          <p className="mt-2 font-display text-2xl font-semibold text-[#2C1C14] tabular-nums">
            {loading ? '—' : stats?.total_orders ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E6DDD1] bg-white p-5">
          <p className="text-xs font-medium text-[#6B584C]">Today&apos;s Revenue</p>
          <p className="mt-2 font-display text-2xl font-semibold text-[#79523D] tabular-nums">
            {loading ? '—' : formatPKR(stats?.today_revenue ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E6DDD1] bg-white p-5">
          <p className="text-xs font-medium text-[#6B584C]">Pending Orders</p>
          <p className="mt-2 font-display text-2xl font-semibold text-[#8A5A1A] tabular-nums">
            {loading ? '—' : stats?.pending_orders ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E6DDD1] bg-white p-5">
          <p className="text-xs font-medium text-[#6B584C]">Completed Orders</p>
          <p className="mt-2 font-display text-2xl font-semibold text-[#1B5E40] tabular-nums">
            {loading ? '—' : stats?.completed_orders ?? 0}
          </p>
        </div>
      </div>

      {/* Recent Orders */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="font-display text-xl font-semibold text-[#2C1C14]">Recent Orders</h2>
          <Link
            to="/orders"
            className="inline-flex items-center gap-1 text-sm font-medium text-[#79523D] hover:underline whitespace-nowrap"
          >
            Manage All
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {loading ? (
          <TableRowsSkeleton rows={5} />
        ) : recentOrders.length === 0 ? (
          <div className="rounded-2xl border border-[#E6DDD1] bg-white px-6 py-12 text-center">
            <p className="font-display text-lg font-semibold text-[#2C1C14]">No orders yet</p>
            <p className="mt-1 text-sm text-[#6B584C]">
              Incoming customer QR orders will appear here automatically in real time.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[#E6DDD1] bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-[#E6DDD1] bg-[#FAF7F2] text-xs font-medium text-[#6B584C]">
                <tr>
                  <th className="px-5 py-3">Order</th>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Type</th>
                  <th className="px-5 py-3">Time</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EDE3]">
                {recentOrders.map((order) => (
                  <tr key={order.id} className="transition-colors hover:bg-[#FAF7F2]/60">
                    <td className="px-5 py-3.5 font-mono text-sm font-semibold text-[#2C1C14] tabular-nums">
                      {order.order_number}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="font-medium text-[#2C1C14]">{order.customer_name}</span>
                      {order.customer_phone && (
                        <span className="block text-xs text-[#6B584C] tabular-nums">
                          {order.customer_phone}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-[#6B584C]">
                      {order.order_type === 'dine_in'
                        ? `Table ${order.table_code_snapshot || '—'}`
                        : 'Takeaway'}
                    </td>
                    <td className="px-5 py-3.5 text-[#6B584C] tabular-nums">
                      {formatOrderTime(order.created_at)}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className={`font-medium ${ORDER_STATUS_META[order.status].textClass}`}>
                        {ORDER_STATUS_META[order.status].label}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold text-[#2C1C14] tabular-nums">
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
