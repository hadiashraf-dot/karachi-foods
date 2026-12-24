import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Search, Volume2, VolumeX, ChevronDown, ChevronUp } from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { TableRowsSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  changeOrderStatus,
  fetchStaffOrders,
  subscribeToRestaurantOrders,
} from '../../services/staffService';
import { getReadableError } from '../../services/supabase';
import { playNewOrderChime } from '../../lib/audio';
import { formatOrderDateTime, formatPKR, ORDER_STATUS_META } from '../../lib/format';
import type { OrderStatus, StaffOrder } from '../../types/database';

const STATUS_FILTERS: Array<{ value: OrderStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'preparing', label: 'Preparing' },
  { value: 'ready', label: 'Ready' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const NEXT_ACTIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['completed'],
  completed: [],
  cancelled: [],
};

export function OrdersPage() {
  const { profile } = useAuth();
  const { showToast } = useToast();

  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const loadOrders = useCallback(
    async (silent = false) => {
      if (!profile?.restaurant_id) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const list = await fetchStaffOrders(profile.restaurant_id, statusFilter, 150);
        setOrders(list);
      } catch (err) {
        setError(getReadableError(err, 'Unable to load orders.'));
      } finally {
        setLoading(false);
      }
    },
    [profile?.restaurant_id, statusFilter]
  );

  useEffect(() => {
    void loadOrders(false);
  }, [loadOrders]);

  useEffect(() => {
    if (!profile?.restaurant_id) return;
    return subscribeToRestaurantOrders(
      profile.restaurant_id,
      (newOrder) => {
        if (!mutedRef.current) playNewOrderChime();
        showToast(`New order received: ${newOrder.order_number || ''}`, 'info');
        void loadOrders(true);
      },
      () => {
        void loadOrders(true);
      }
    );
  }, [profile?.restaurant_id, loadOrders, showToast]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.order_number.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        (o.customer_phone || '').includes(q) ||
        (o.table_code_snapshot || '').toLowerCase().includes(q)
    );
  }, [orders, searchQuery]);

  const handleStatusChange = async (order: StaffOrder, nextStatus: OrderStatus) => {
    setUpdatingId(order.id);
    try {
      await changeOrderStatus(order.id, order.tracking_code, nextStatus);
      showToast(`Order ${order.order_number} marked as ${ORDER_STATUS_META[nextStatus].label}.`);
      await loadOrders(true);
    } catch (err) {
      showToast(getReadableError(err, 'Failed to update order status.'), 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <StaffLayout
      title="Orders"
      subtitle="Incoming orders update automatically in real time"
      actions={
        <>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute order alerts' : 'Mute order alerts'}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E6DDD1] bg-white px-3 py-2 text-xs font-medium text-[#2C1C14] hover:bg-[#F3EDE3] whitespace-nowrap"
          >
            {muted ? <VolumeX className="h-4 w-4 text-[#8E7C70]" /> : <Volume2 className="h-4 w-4 text-[#79523D]" />}
            <span className="hidden sm:inline">{muted ? 'Muted' : 'Sound On'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadOrders(false)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E6DDD1] bg-white px-3.5 py-2 text-xs font-medium text-[#2C1C14] hover:bg-[#F3EDE3] whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </>
      }
    >
      {/* Filters & Search */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E7C70]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order #, name, phone, table..."
              className="min-h-[44px] w-full rounded-xl border border-[#E6DDD1] bg-white pl-10 pr-4 text-sm text-[#2C1C14] placeholder:text-[#8E7C70] focus:border-[#79523D] focus:outline-none"
            />
          </div>
          <p className="text-xs text-[#6B584C] tabular-nums">
            Showing {filteredOrders.length} order{filteredOrders.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setStatusFilter(f.value)}
              className={`min-h-[38px] shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === f.value
                  ? 'bg-[#79523D] text-white'
                  : 'bg-[#F3EDE3] text-[#2C1C14] hover:bg-[#EFE6DB]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mt-5 rounded-xl border border-[#EBCACA] bg-[#FDF2F2] px-4 py-3 text-sm text-[#9B2C2C]">
          {error}
        </div>
      )}

      {/* Orders List */}
      <div className="mt-6 space-y-4">
        {loading ? (
          <TableRowsSkeleton rows={6} />
        ) : filteredOrders.length === 0 ? (
          <div className="rounded-2xl border border-[#E6DDD1] bg-white px-6 py-12 text-center">
            <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
              No matching orders
            </h2>
            <p className="mt-1 text-sm text-[#6B584C]">
              Orders placed by customers will show up here immediately.
            </p>
          </div>
        ) : (
          filteredOrders.map((order) => {
            const meta = ORDER_STATUS_META[order.status];
            const nextStatuses = NEXT_ACTIONS[order.status];
            const isExpanded = expandedId === order.id;

            return (
              <article
                key={order.id}
                className="overflow-hidden rounded-2xl border border-[#E6DDD1] bg-white"
              >
                <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="font-mono text-lg font-semibold text-[#2C1C14] tabular-nums">
                        {order.order_number}
                      </span>
                      <span className={`text-sm font-semibold ${meta.textClass}`}>
                        {meta.label}
                      </span>
                      <span className="text-xs text-[#6B584C]">
                        {order.order_type === 'dine_in'
                          ? `Dine In · Table ${order.table_code_snapshot || '—'}`
                          : 'Takeaway'}
                      </span>
                    </div>

                    <p className="mt-1 text-sm text-[#2C1C14]">
                      <span className="font-medium">{order.customer_name}</span>
                      {order.customer_phone && (
                        <span className="text-[#6B584C] tabular-nums">
                          {' · '}
                          {order.customer_phone}
                        </span>
                      )}
                      <span className="text-xs text-[#6B584C] tabular-nums">
                        {' · '}
                        {formatOrderDateTime(order.created_at)}
                      </span>
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      <span className="font-semibold text-[#79523D] tabular-nums">
                        {formatPKR(order.total_amount)}
                      </span>
                      <span className="text-xs text-[#6B584C]">
                        {(order.order_items || []).reduce((s, i) => s + i.quantity, 0)} item(s) · Cash
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : order.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#79523D] hover:underline"
                      >
                        {isExpanded ? 'Hide items' : 'View items'}
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* Status Transition Controls */}
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    {nextStatuses.map((target) => {
                      const isCancel = target === 'cancelled';
                      return (
                        <button
                          key={target}
                          type="button"
                          disabled={updatingId === order.id}
                          onClick={() => void handleStatusChange(order, target)}
                          className={`min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap ${
                            isCancel
                              ? 'border border-[#EBCACA] bg-white text-[#9B2C2C] hover:bg-[#FDF2F2]'
                              : 'bg-[#79523D] text-white hover:bg-[#664432]'
                          }`}
                        >
                          {target === 'confirmed'
                            ? 'Confirm'
                            : target === 'preparing'
                              ? 'Start Preparing'
                              : target === 'ready'
                                ? 'Mark Ready'
                                : target === 'completed'
                                  ? 'Complete'
                                  : 'Cancel'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-[#F3EDE3] bg-[#FAF7F2] px-5 py-4 text-sm">
                    <ul className="divide-y divide-[#E6DDD1]/70">
                      {(order.order_items || []).map((item) => (
                        <li key={item.id} className="flex items-start justify-between gap-4 py-2">
                          <div>
                            <p className="font-medium text-[#2C1C14]">
                              <span className="tabular-nums text-[#79523D]">{item.quantity}×</span>{' '}
                              {item.item_name_snapshot}
                            </p>
                            {(item.selected_options_json || []).length > 0 && (
                              <p className="text-xs text-[#6B584C]">
                                {item.selected_options_json.map((o) => o.label).join(' · ')}
                              </p>
                            )}
                            {item.special_instructions && (
                              <p className="text-xs italic text-[#6B584C]">
                                Note: {item.special_instructions}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 font-medium text-[#2C1C14] tabular-nums">
                            {formatPKR(item.line_total)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {order.special_instructions && (
                      <p className="mt-3 border-t border-[#E6DDD1] pt-2.5 text-xs text-[#6B584C]">
                        <span className="font-semibold text-[#2C1C14]">Order instructions:</span>{' '}
                        {order.special_instructions}
                      </p>
                    )}
                    <p className="mt-2 font-mono text-[11px] text-[#6B584C]">
                      Tracking Code: {order.tracking_code}
                    </p>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </StaffLayout>
  );
}
