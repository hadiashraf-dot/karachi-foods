import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  RefreshCw,
  Search,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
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
import {
  formatOrderDateTime,
  formatOrderTime,
  formatPKR,
  ORDER_STATUS_META,
} from '../../lib/format';
import type { OrderStatus, StaffOrder } from '../../types/database';

type KdsColumnKey = 'new' | 'preparing' | 'ready';

function formatElapsed(isoString: string, nowMs: number): { label: string; urgent: boolean } {
  const start = new Date(isoString).getTime();
  if (Number.isNaN(start)) return { label: '—', urgent: false };
  const totalSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const mins = Math.floor(totalSec / 60);
  if (mins < 1) return { label: 'Just now', urgent: false };
  if (mins < 60) return { label: `${mins}m`, urgent: mins >= 20 };
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return { label: `${hrs}h ${rem}m`, urgent: true };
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
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<StaffOrder | null>(null);
  const [muted, setMuted] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const inFlightSetRef = useRef<Set<string>>(new Set());

  // Tick elapsed timers every 15s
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
        setError(getReadableError(err, 'Unable to load orders.'));
      } finally {
        setLoading(false);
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
        if (!mutedRef.current) playNewOrderChime();
        showToast(`New order received: ${newOrder.order_number || ''}`, 'info');
        void loadOrders(true);
      },
      () => {
        void loadOrders(true);
      }
    );
  }, [profile?.restaurant_id, loadOrders, showToast]);

  const columns = useMemo(() => {
    // Sort active kitchen tickets oldest-first (FIFO) so urgent orders stay at the top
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
      if (historyFilter === 'all') {
        if (o.status !== 'completed' && o.status !== 'cancelled') return false;
      } else if (o.status !== historyFilter) {
        return false;
      }
      if (!q) return true;
      return (
        o.order_number.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        (o.customer_phone || '').includes(q) ||
        (o.table_code_snapshot || '').toLowerCase().includes(q)
      );
    });
  }, [orders, historyFilter, searchQuery]);

  const handleStatusChange = async (order: StaffOrder, nextStatus: OrderStatus) => {
    if (inFlightSetRef.current.has(order.id)) return;
    inFlightSetRef.current.add(order.id);
    setUpdatingId(order.id);
    try {
      await changeOrderStatus(order.id, order.tracking_code, nextStatus);
      showToast(`Order ${order.order_number} → ${ORDER_STATUS_META[nextStatus].label}`);
      await loadOrders(true);
    } catch (err) {
      showToast(getReadableError(err, 'Failed to update order status.'), 'error');
    } finally {
      inFlightSetRef.current.delete(order.id);
      setUpdatingId(null);
      setCancelTarget(null);
    }
  };

  const renderTicketCard = (order: StaffOrder) => {
    const elapsed = formatElapsed(order.created_at, nowMs);
    const meta = ORDER_STATUS_META[order.status];
    const isBusy = updatingId === order.id;

    return (
      <article
        key={order.id}
        className="flex flex-col rounded-2xl border border-[#27272E] bg-[#141417] transition-colors hover:border-[#35353E]"
      >
        {/* Ticket Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#27272E] px-4 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-lg font-bold text-[#F5F5F4] tabular-nums">
                {order.order_number}
              </span>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.textClass} ${meta.bgClass} ${meta.borderClass}`}
              >
                {order.status === 'confirmed' ? 'Accepted' : meta.label}
              </span>
            </div>
            <p className="mt-1 text-xs font-medium text-[#A1A1AA]">
              {order.order_type === 'dine_in'
                ? `Dine In · Table ${order.table_code_snapshot || '—'}`
                : 'Takeaway'}
              {' · '}
              {order.customer_name}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <p
              className={`inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums ${
                elapsed.urgent ? 'text-rose-400' : 'text-accent'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              {elapsed.label}
            </p>
            <p className="mt-0.5 text-[11px] text-[#71717A] tabular-nums">
              {formatOrderTime(order.created_at)}
            </p>
          </div>
        </div>

        {/* Ticket Items */}
        <div className="flex-1 space-y-2.5 px-4 py-3.5">
          <ul className="space-y-2">
            {(order.order_items || []).map((item) => (
              <li key={item.id} className="text-sm">
                <div className="flex items-baseline gap-2">
                  <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-accent-soft px-1 font-mono text-xs font-bold text-accent tabular-nums">
                    {item.quantity}×
                  </span>
                  <span className="font-semibold text-[#F5F5F4] leading-snug">
                    {item.item_name_snapshot}
                  </span>
                </div>
                {(item.selected_options_json || []).length > 0 && (
                  <p className="ml-7 mt-0.5 text-xs text-[#A1A1AA]">
                    {item.selected_options_json.map((o) => o.label).join(' · ')}
                  </p>
                )}
                {item.special_instructions && (
                  <p className="ml-7 mt-1 rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-1 text-xs font-medium text-amber-200">
                    Note: {item.special_instructions}
                  </p>
                )}
              </li>
            ))}
          </ul>

          {order.special_instructions && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <span className="font-semibold">Order note:</span> {order.special_instructions}
            </div>
          )}
        </div>

        {/* Ticket Footer Actions */}
        <div className="flex items-center gap-2 border-t border-[#27272E] px-4 py-3">
          {order.status === 'pending' && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleStatusChange(order, 'confirmed')}
                className="min-h-[40px] flex-1 rounded-xl bg-accent px-3 text-xs font-bold text-accent-ink transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {isBusy ? 'Accepting...' : 'Accept Order'}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setCancelTarget(order)}
                aria-label={`Cancel order ${order.order_number}`}
                className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-[#35353E] text-[#A1A1AA] transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
              >
                <XCircle className="h-4 w-4" />
              </button>
            </>
          )}

          {order.status === 'confirmed' && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleStatusChange(order, 'preparing')}
                className="min-h-[40px] flex-1 rounded-xl bg-sky-500 px-3 text-xs font-bold text-black transition-colors hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap"
              >
                {isBusy ? 'Updating...' : 'Start Preparing'}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setCancelTarget(order)}
                aria-label={`Cancel order ${order.order_number}`}
                className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-[#35353E] text-[#A1A1AA] transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
              >
                <XCircle className="h-4 w-4" />
              </button>
            </>
          )}

          {order.status === 'preparing' && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleStatusChange(order, 'ready')}
                className="min-h-[40px] flex-1 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-black transition-colors hover:bg-emerald-400 disabled:opacity-50 whitespace-nowrap"
              >
                {isBusy ? 'Updating...' : 'Mark Ready'}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setCancelTarget(order)}
                aria-label={`Cancel order ${order.order_number}`}
                className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-[#35353E] text-[#A1A1AA] transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
              >
                <XCircle className="h-4 w-4" />
              </button>
            </>
          )}

          {order.status === 'ready' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleStatusChange(order, 'completed')}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-bold text-accent-ink transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {isBusy ? 'Completing...' : 'Completed / Served'}
            </button>
          )}
        </div>
      </article>
    );
  };

  const renderColumn = (
    key: KdsColumnKey,
    title: string,
    accentClass: string,
    dotClass: string,
    items: StaffOrder[],
    emptyHint: string
  ) => (
    <section
      className={`flex min-h-[420px] flex-col rounded-2xl border border-[#27272E] bg-[#0F0F12] ${
        mobileCol === key ? 'flex' : 'hidden lg:flex'
      }`}
    >
      <div className="flex items-center justify-between border-b border-[#27272E] px-4 py-3.5">
        <div className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${dotClass}`} />
          <h2 className={`font-display text-sm font-bold tracking-tight ${accentClass}`}>
            {title}
          </h2>
        </div>
        <span className="rounded-md bg-[#1C1C21] px-2 py-0.5 font-mono text-xs font-bold text-[#F5F5F4] tabular-nums">
          {items.length}
        </span>
      </div>

      <div className="kds-scroll flex-1 space-y-3 overflow-y-auto p-3">
        {items.length === 0 ? (
          <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-[#27272E] px-4 text-center">
            <p className="text-xs text-[#71717A]">{emptyHint}</p>
          </div>
        ) : (
          items.map(renderTicketCard)
        )}
      </div>
    </section>
  );

  return (
    <StaffLayout
      title="Kitchen Display"
      subtitle="Live three-column kitchen workflow with real-time order updates"
      fullWidth
      actions={
        <>
          <div className="inline-flex rounded-xl border border-[#27272E] bg-[#141417] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('kitchen')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'kitchen'
                  ? 'bg-accent text-accent-ink'
                  : 'text-[#A1A1AA] hover:text-[#F5F5F4]'
              }`}
            >
              <ChefHat className="h-3.5 w-3.5" />
              Live Kitchen
            </button>
            <button
              type="button"
              onClick={() => setViewMode('history')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'history'
                  ? 'bg-accent text-accent-ink'
                  : 'text-[#A1A1AA] hover:text-[#F5F5F4]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Order History
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute new order alerts' : 'Mute new order alerts'}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#27272E] bg-[#141417] px-3 py-2 text-xs font-medium text-[#F5F5F4] transition-colors hover:bg-[#1C1C21] whitespace-nowrap"
          >
            {muted ? (
              <VolumeX className="h-4 w-4 text-[#71717A]" />
            ) : (
              <Volume2 className="h-4 w-4 text-accent" />
            )}
            <span className="hidden sm:inline">{muted ? 'Muted' : 'Sound On'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadOrders(false)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#27272E] bg-[#141417] px-3 py-2 text-xs font-medium text-[#F5F5F4] transition-colors hover:bg-[#1C1C21] whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </>
      }
    >
      {error && (
        <div className="mb-5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <TableRowsSkeleton rows={6} />
      ) : viewMode === 'kitchen' ? (
        <>
          {/* Mobile Horizontal Column Tabs */}
          <div className="mb-4 grid grid-cols-3 gap-2 lg:hidden">
            {(
              [
                { key: 'new', label: 'New', count: columns.new.length },
                { key: 'preparing', label: 'Preparing', count: columns.preparing.length },
                { key: 'ready', label: 'Ready', count: columns.ready.length },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setMobileCol(tab.key)}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                  mobileCol === tab.key
                    ? 'border-accent bg-accent text-accent-ink'
                    : 'border-[#27272E] bg-[#141417] text-[#A1A1AA]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono tabular-nums">({tab.count})</span>
              </button>
            ))}
          </div>

          {/* 3-Column Full-Width Kitchen Board */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {renderColumn(
              'new',
              'New Orders',
              'text-amber-300',
              'bg-amber-400',
              columns.new,
              'Waiting for incoming orders'
            )}
            {renderColumn(
              'preparing',
              'Preparing',
              'text-accent',
              'bg-accent',
              columns.preparing,
              'No dishes currently in prep'
            )}
            {renderColumn(
              'ready',
              'Ready to Serve',
              'text-emerald-300',
              'bg-emerald-400',
              columns.ready,
              'No orders waiting for pickup'
            )}
          </div>
        </>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search DF-1001, name, phone, table..."
                className="ring-accent min-h-[42px] w-full rounded-xl border border-[#27272E] bg-[#141417] pl-10 pr-4 text-sm text-[#F5F5F4] placeholder:text-[#71717A] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { value: 'all', label: 'All History' },
                  { value: 'completed', label: 'Completed' },
                  { value: 'cancelled', label: 'Cancelled' },
                ] as const
              ).map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setHistoryFilter(f.value)}
                  className={`min-h-[38px] rounded-xl border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    historyFilter === f.value
                      ? 'border-accent bg-accent text-accent-ink'
                      : 'border-[#27272E] bg-[#141417] text-[#A1A1AA] hover:text-[#F5F5F4]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {historyOrders.length === 0 ? (
            <div className="rounded-2xl border border-[#27272E] bg-[#141417] px-6 py-12 text-center">
              <p className="font-display text-base font-semibold text-[#F5F5F4]">
                No historical orders found
              </p>
              <p className="mt-1 text-sm text-[#71717A]">
                Completed and cancelled orders are safely archived here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {historyOrders.map((order) => {
                const isExpanded = expandedId === order.id;
                const meta = ORDER_STATUS_META[order.status];
                return (
                  <article
                    key={order.id}
                    className="overflow-hidden rounded-2xl border border-[#27272E] bg-[#141417]"
                  >
                    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-base font-bold text-[#F5F5F4] tabular-nums">
                            {order.order_number}
                          </span>
                          <span className={`text-xs font-semibold ${meta.textClass}`}>
                            {meta.label}
                          </span>
                          <span className="text-xs text-[#71717A]">
                            {order.order_type === 'dine_in'
                              ? `Table ${order.table_code_snapshot || '—'}`
                              : 'Takeaway'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#A1A1AA]">
                          {order.customer_name}
                          {order.customer_phone ? ` · ${order.customer_phone}` : ''}
                          {' · '}
                          <span className="tabular-nums">
                            {formatOrderDateTime(order.created_at)}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-4">
                        <span className="font-semibold text-accent tabular-nums">
                          {formatPKR(order.total_amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : order.id)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#27272E] bg-[#1C1C21] px-3 text-xs font-medium text-[#F5F5F4]"
                        >
                          {isExpanded ? 'Hide' : 'Details'}
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-[#27272E] bg-[#0F0F12] px-4 py-3.5 text-sm">
                        <ul className="divide-y divide-[#27272E]">
                          {(order.order_items || []).map((item) => (
                            <li key={item.id} className="flex justify-between gap-4 py-2">
                              <span className="text-[#F5F5F4]">
                                <span className="tabular-nums text-accent">{item.quantity}×</span>{' '}
                                {item.item_name_snapshot}
                              </span>
                              <span className="tabular-nums text-[#A1A1AA]">
                                {formatPKR(item.line_total)}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <p className="mt-2 font-mono text-[11px] text-[#71717A]">
                          Tracking Code: {order.tracking_code}
                        </p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={`Cancel order ${cancelTarget?.order_number || ''}?`}
        description="The order will be removed from the active kitchen board and archived as Cancelled in Order History."
        confirmLabel="Cancel Order"
        destructive
        busy={Boolean(cancelTarget && updatingId === cancelTarget.id)}
        onConfirm={() => cancelTarget && void handleStatusChange(cancelTarget, 'cancelled')}
        onCancel={() => setCancelTarget(null)}
      />
    </StaffLayout>
  );
}
