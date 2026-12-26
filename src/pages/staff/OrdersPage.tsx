import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  History,
  Loader2,
  RefreshCw,
  Search,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { CardListSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  changeOrderStatus,
  fetchStaffOrders,
  subscribeToRestaurantOrders,
} from '../../services/staffService';
import { playNewOrderChime } from '../../lib/audio';
import {
  formatOrderDateTime,
  formatOrderTime,
  formatPKR,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_META,
} from '../../lib/format';
import type { OrderStatus, StaffOrder } from '../../types/database';

type KdsColumnKey = 'new' | 'preparing' | 'ready';

function formatElapsed(isoString: string, nowMs: number): { label: string; urgent: boolean } {
  const start = new Date(isoString).getTime();
  if (Number.isNaN(start)) return { label: '—', urgent: false };
  const mins = Math.max(0, Math.floor((nowMs - start) / 60000));
  if (mins < 1) return { label: 'Just now', urgent: false };
  if (mins < 60) return { label: `${mins}m`, urgent: mins >= 20 };
  const hrs = Math.floor(mins / 60);
  return { label: `${hrs}h ${mins % 60}m`, urgent: true };
}

export function OrdersPage() {
  const { profile } = useAuth();
  const { showToast } = useToast();

  const [viewMode, setViewMode] = useState<'kitchen' | 'history'>('kitchen');
  const [mobileCol, setMobileCol] = useState<KdsColumnKey>('new');
  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'completed' | 'cancelled'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<StaffOrder | null>(null);
  const [muted, setMuted] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const updatingRef = useRef<Set<string>>(new Set());
  const seenNewOrderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const loadOrders = useCallback(
    async (silent = false) => {
      if (!profile?.restaurant_id) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const list = await fetchStaffOrders(profile.restaurant_id, 'all', 250);
        setOrders(list);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load orders.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [profile?.restaurant_id]
  );

  useEffect(() => {
    void loadOrders(false);
  }, [loadOrders]);

  useEffect(() => {
    if (!profile?.restaurant_id) return;
    return subscribeToRestaurantOrders(
      profile.restaurant_id,
      (newOrder) => {
        if (newOrder?.id && seenNewOrderIdsRef.current.has(newOrder.id)) return;
        if (newOrder?.id) seenNewOrderIdsRef.current.add(newOrder.id);
        if (!mutedRef.current) playNewOrderChime();
        showToast(`New order received: ${newOrder.order_number || ''}`, 'info');
        void loadOrders(true);
      },
      () => void loadOrders(true)
    );
  }, [profile?.restaurant_id, loadOrders, showToast]);

  const columns = useMemo(() => {
    const asc = (a: StaffOrder, b: StaffOrder) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime();

    return {
      new: orders.filter((o) => o.status === 'pending').sort(asc),
      preparing: orders
        .filter((o) => o.status === 'confirmed' || o.status === 'preparing')
        .sort(asc),
      ready: orders.filter((o) => o.status === 'ready').sort(asc),
    };
  }, [orders]);

  const historyOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const matchesStatus =
        historyFilter === 'all' ? true : o.status === historyFilter;
      const matchesSearch =
        !q ||
        o.order_number.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        (o.table_code_snapshot || '').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [orders, historyFilter, searchQuery]);

  const handleTransition = async (order: StaffOrder, nextStatus: OrderStatus) => {
    if (updatingRef.current.has(order.id)) return;
    updatingRef.current.add(order.id);
    setUpdatingId(order.id);
    setError(null);
    try {
      const result = await changeOrderStatus(order.id, order.tracking_code, nextStatus);
      // Immediately move the card to the confirmed column before background refresh completes
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? { ...o, status: result.status, updated_at: new Date().toISOString() }
            : o
        )
      );
      showToast(
        result.changed
          ? `${order.order_number} moved to ${ORDER_STATUS_META[result.status].label}`
          : `${order.order_number} is already ${ORDER_STATUS_META[result.status].label}`,
        result.changed ? 'success' : 'info'
      );
      void loadOrders(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update order status.';
      setError(`Could not update ${order.order_number}: ${msg}`);
      showToast(msg, 'error');
      void loadOrders(true);
    } finally {
      updatingRef.current.delete(order.id);
      setUpdatingId((cur) => (cur === order.id ? null : cur));
      setCancelTarget(null);
    }
  };

  const renderTicket = (order: StaffOrder, column: KdsColumnKey) => {
    const elapsed = formatElapsed(order.created_at, nowMs);
    const payStatus = order.payment_status || 'unpaid';
    const payMeta = PAYMENT_STATUS_META[payStatus];
    const busy = updatingId === order.id;

    return (
      <article
        key={order.id}
        className="flex flex-col rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-4 shadow-xs"
      >
        <div className="flex items-start justify-between gap-2 border-b border-[#EEF3EC] pb-3">
          <div>
            <p className="font-heading text-lg font-semibold tabular-nums text-[#244B32]">
              {order.order_number}
            </p>
            <p className="text-xs font-medium text-[#5C635C]">
              {order.order_type === 'dine_in'
                ? `Dine-In · Table ${order.table_code_snapshot || '—'}`
                : 'Takeaway'}{' '}
              · {order.customer_name}
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium tabular-nums ${
              elapsed.urgent
                ? 'border-[#F3CACA] bg-[#FDF1F1] text-[#9F2B2B]'
                : 'border-[#E5EDE3] bg-[#F3F8F1] text-[#5C635C]'
            }`}
          >
            <Clock className="h-3 w-3" />
            {elapsed.label}
          </span>
        </div>

        {/* Items */}
        <ul className="my-3 space-y-2 text-sm">
          {(order.order_items || []).map((item) => (
            <li key={item.id} className="leading-snug">
              <p className="text-[#252A25]">
                <span className="mr-1.5 inline-flex min-w-[22px] justify-center rounded-md bg-[#F3F8F1] px-1 text-xs font-semibold tabular-nums text-[#244B32]">
                  {item.quantity}x
                </span>
                <span className="font-medium">{item.item_name_snapshot}</span>
              </p>
              {item.selected_options_json && item.selected_options_json.length > 0 && (
                <p className="ml-7 text-xs text-[#747B74]">
                  {item.selected_options_json.map((o) => o.label).join(' · ')}
                </p>
              )}
              {item.special_instructions && (
                <p className="ml-7 text-xs italic text-[#8A5A10]">
                  Note: {item.special_instructions}
                </p>
              )}
            </li>
          ))}
        </ul>

        {order.special_instructions && (
          <div className="mb-3 rounded-xl border border-[#F3DFB1] bg-[#FEF7E6] px-3 py-2 text-xs text-[#8A5A10]">
            {order.special_instructions}
          </div>
        )}

        {/* Payment Tag */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF3EC] pt-2.5 text-[11px]">
          <span className="text-[#747B74]">
            {PAYMENT_METHOD_LABELS[order.payment_method] || order.payment_method} ·{' '}
            <strong className="text-[#252A25] tabular-nums">{formatPKR(order.total_amount)}</strong>
          </span>
          <span
            className={`rounded-md border px-2 py-0.5 font-medium ${payMeta.bgClass} ${payMeta.borderClass} ${payMeta.textClass}`}
          >
            {payMeta.label}
          </span>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          {column === 'new' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleTransition(order, 'preparing')}
              className="btn-accent inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium disabled:opacity-60"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Start Preparing
            </button>
          )}
          {column === 'preparing' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleTransition(order, 'ready')}
              className="btn-accent inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium disabled:opacity-60"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Mark Ready
            </button>
          )}
          {column === 'ready' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleTransition(order, 'completed')}
              className="btn-accent inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              Complete Order
            </button>
          )}
          {column !== 'ready' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setCancelTarget(order)}
              className="rounded-xl border border-[#F3CACA] bg-[#FDF1F1] p-2 text-[#9F2B2B] hover:bg-[#FCE3E3] disabled:opacity-50"
              title="Cancel order"
              aria-label={`Cancel ${order.order_number}`}
            >
              <XCircle className="h-4 w-4" />
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <StaffLayout
      title="Kitchen Display"
      subtitle="Live three-column order queue for preparation and pickup"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#E5EDE3] bg-[#F3F8F1] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('kitchen')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                viewMode === 'kitchen'
                  ? 'bg-[#FFFFFF] text-[#244B32] shadow-xs'
                  : 'text-[#5C635C]'
              }`}
            >
              <ChefHat className="h-3.5 w-3.5" />
              Live KDS
            </button>
            <button
              type="button"
              onClick={() => setViewMode('history')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                viewMode === 'history'
                  ? 'bg-[#FFFFFF] text-[#244B32] shadow-xs'
                  : 'text-[#5C635C]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              History
            </button>
          </div>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#5C635C] hover:bg-[#F3F8F1]"
            title={muted ? 'Unmute order chime' : 'Mute order chime'}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5 text-[#548B55]" />}
          </button>
          <button
            type="button"
            onClick={() => void loadOrders(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#252A25] hover:bg-[#F3F8F1]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#548B55]" />
            Refresh
          </button>
        </div>
      }
    >
      {error && (
        <div className="mb-5 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] p-4 text-sm text-[#9F2B2B]">
          {error}
        </div>
      )}

      {loading ? (
        <CardListSkeleton rows={4} />
      ) : viewMode === 'kitchen' ? (
        <>
          {/* Mobile Column Switcher */}
          <div className="mb-4 grid grid-cols-3 gap-2 lg:hidden">
            {(
              [
                { key: 'new', label: `New (${columns.new.length})` },
                { key: 'preparing', label: `Preparing (${columns.preparing.length})` },
                { key: 'ready', label: `Ready (${columns.ready.length})` },
              ] as Array<{ key: KdsColumnKey; label: string }>
            ).map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setMobileCol(c.key)}
                className={`rounded-xl py-2 text-xs font-medium ${
                  mobileCol === c.key
                    ? 'bg-[#244B32] text-white'
                    : 'border border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C]'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* Column 1: NEW ORDERS */}
            <section
              className={`rounded-2xl border border-[#E5EDE3] bg-[#F3F8F1]/60 p-4 ${
                mobileCol !== 'new' ? 'hidden lg:block' : ''
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-heading text-sm font-semibold uppercase tracking-wider text-[#252A25]">
                  New Orders
                </h2>
                <span className="rounded-md bg-[#FEF7E6] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#8A5A10]">
                  {columns.new.length}
                </span>
              </div>
              <div className="space-y-3">
                {columns.new.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#D5E6D2] py-10 text-center text-xs text-[#747B74]">
                    No new orders waiting.
                  </p>
                ) : (
                  columns.new.map((o) => renderTicket(o, 'new'))
                )}
              </div>
            </section>

            {/* Column 2: PREPARING */}
            <section
              className={`rounded-2xl border border-[#E5EDE3] bg-[#F3F8F1]/60 p-4 ${
                mobileCol !== 'preparing' ? 'hidden lg:block' : ''
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-heading text-sm font-semibold uppercase tracking-wider text-[#252A25]">
                  Preparing
                </h2>
                <span className="rounded-md bg-[#EEF6F9] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#1F5368]">
                  {columns.preparing.length}
                </span>
              </div>
              <div className="space-y-3">
                {columns.preparing.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#D5E6D2] py-10 text-center text-xs text-[#747B74]">
                    Nothing currently cooking.
                  </p>
                ) : (
                  columns.preparing.map((o) => renderTicket(o, 'preparing'))
                )}
              </div>
            </section>

            {/* Column 3: READY */}
            <section
              className={`rounded-2xl border border-[#E5EDE3] bg-[#F3F8F1]/60 p-4 ${
                mobileCol !== 'ready' ? 'hidden lg:block' : ''
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-heading text-sm font-semibold uppercase tracking-wider text-[#252A25]">
                  Ready for Serve / Pickup
                </h2>
                <span className="rounded-md bg-[#E6F4E7] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#244B32]">
                  {columns.ready.length}
                </span>
              </div>
              <div className="space-y-3">
                {columns.ready.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#D5E6D2] py-10 text-center text-xs text-[#747B74]">
                    No orders ready right now.
                  </p>
                ) : (
                  columns.ready.map((o) => renderTicket(o, 'ready'))
                )}
              </div>
            </section>
          </div>
        </>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#747B74]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search order number, guest, table..."
                className="w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] py-2 pl-9 pr-3 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              {(['all', 'completed', 'cancelled'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setHistoryFilter(key)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-medium capitalize ${
                    historyFilter === key
                      ? 'bg-[#244B32] text-white'
                      : 'border border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C]'
                  }`}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E5EDE3] bg-[#F3F8F1]/60 text-xs font-medium uppercase tracking-wider text-[#747B74]">
                  <tr>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Time</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3EC]">
                  {historyOrders.map((order) => {
                    const meta = ORDER_STATUS_META[order.status];
                    return (
                      <tr key={order.id} className="hover:bg-[#FAFDF9]">
                        <td className="px-4 py-3 font-medium tabular-nums text-[#244B32]">
                          {order.order_number}
                        </td>
                        <td className="px-4 py-3 text-[#252A25]">{order.customer_name}</td>
                        <td className="px-4 py-3 text-xs text-[#5C635C]">
                          {order.order_type === 'dine_in'
                            ? `Table ${order.table_code_snapshot || '—'}`
                            : 'Takeaway'}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#747B74]">
                          {formatOrderDateTime(order.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${meta.bgClass} ${meta.borderClass} ${meta.textClass}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#252A25]">
                          {formatPKR(order.total_amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={`Cancel ${cancelTarget?.order_number || 'order'}?`}
        description="This marks the order cancelled and notifies the customer tracking screen."
        confirmLabel="Cancel Order"
        destructive
        loading={updatingId === cancelTarget?.id}
        onConfirm={() => {
          if (cancelTarget) void handleTransition(cancelTarget, 'cancelled');
        }}
        onCancel={() => setCancelTarget(null)}
      />
    </StaffLayout>
  );
}
