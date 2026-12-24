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
    // FIFO ordering so oldest tickets remain at the top of the pass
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
        className="flex flex-col rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] transition-colors hover:border-[#3F393D]"
      >
        {/* Ticket Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#2D2A2E] px-4 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xl font-bold tracking-tight text-copper tabular-nums">
                {order.order_number}
              </span>
              <span className={`text-[11px] font-semibold uppercase tracking-wider ${meta.textClass}`}>
                {order.status === 'confirmed' ? 'Accepted' : meta.label}
              </span>
            </div>
            <p className="mt-1 text-xs font-medium text-[#AAA4A0]">
              {order.order_type === 'dine_in'
                ? `Dine In · Table ${order.table_code_snapshot || '—'}`
                : 'Takeaway'}
              {' · '}
              <span className="text-[#F5F0E8]">{order.customer_name}</span>
            </p>
          </div>

          <div className="shrink-0 text-right">
            <p
              className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                elapsed.urgent ? 'text-rose-400' : 'text-[#F5F0E8]'
              }`}
            >
              <Clock className={`h-3.5 w-3.5 ${elapsed.urgent ? 'text-rose-400' : 'text-copper'}`} />
              {elapsed.label}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-[#7D7672] tabular-nums">
              {formatOrderTime(order.created_at)}
            </p>
          </div>
        </div>

        {/* Ticket Items */}
        <div className="flex-1 space-y-3 px-4 py-4">
          <ul className="space-y-2.5">
            {(order.order_items || []).map((item) => (
              <li key={item.id} className="text-sm">
                <div className="flex items-baseline gap-2.5">
                  <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border border-copper-soft bg-copper-soft px-1.5 font-mono text-xs font-bold text-copper tabular-nums">
                    {item.quantity}×
                  </span>
                  <span className="text-[15px] font-semibold leading-snug text-[#F5F0E8]">
                    {item.item_name_snapshot}
                  </span>
                </div>
                {(item.selected_options_json || []).length > 0 && (
                  <p className="ml-8.5 mt-0.5 text-xs text-[#AAA4A0]">
                    {item.selected_options_json.map((o) => o.label).join(' · ')}
                  </p>
                )}
                {item.special_instructions && (
                  <p className="ml-8.5 mt-1.5 rounded-lg border border-copper-soft bg-copper-soft px-2.5 py-1.5 text-xs font-medium text-[#F5F0E8]">
                    <span className="text-copper">Note:</span> {item.special_instructions}
                  </p>
                )}
              </li>
            ))}
          </ul>

          {order.special_instructions && (
            <div className="rounded-lg border border-copper-soft bg-copper-soft px-3 py-2 text-xs text-[#F5F0E8]">
              <span className="font-semibold text-copper">Order note:</span>{' '}
              {order.special_instructions}
            </div>
          )}
        </div>

        {/* Ticket Footer Actions */}
        <div className="flex items-center gap-2 border-t border-[#2D2A2E] px-4 py-3">
          {order.status === 'pending' && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleStatusChange(order, 'confirmed')}
                className="min-h-[42px] flex-1 rounded-xl bg-accent px-3 text-xs font-semibold tracking-wide text-accent-ink transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {isBusy ? 'Accepting...' : 'Accept Order'}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setCancelTarget(order)}
                aria-label={`Cancel order ${order.order_number}`}
                className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-[#3F393D] bg-[#161517] text-[#AAA4A0] transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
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
                className="min-h-[42px] flex-1 rounded-xl bg-copper px-3 text-xs font-bold tracking-wide text-[#111112] transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                {isBusy ? 'Updating...' : 'Start Preparing'}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setCancelTarget(order)}
                aria-label={`Cancel order ${order.order_number}`}
                className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-[#3F393D] bg-[#161517] text-[#AAA4A0] transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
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
                className="min-h-[42px] flex-1 rounded-xl bg-emerald-600 px-3 text-xs font-bold tracking-wide text-[#F5F0E8] transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
              >
                {isBusy ? 'Updating...' : 'Mark Ready'}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setCancelTarget(order)}
                aria-label={`Cancel order ${order.order_number}`}
                className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-[#3F393D] bg-[#161517] text-[#AAA4A0] transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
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
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold tracking-wide text-accent-ink transition-colors disabled:opacity-50 whitespace-nowrap"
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
    topRuleClass: string,
    titleClass: string,
    items: StaffOrder[],
    emptyHint: string
  ) => (
    <section
      className={`flex min-h-[440px] flex-col overflow-hidden rounded-2xl border border-[#2D2A2E] border-t-2 bg-[#161517] ${topRuleClass} ${
        mobileCol === key ? 'flex' : 'hidden lg:flex'
      }`}
    >
      <div className="flex items-center justify-between border-b border-[#2D2A2E] px-4 py-3.5">
        <h2 className={`font-display text-base font-semibold ${titleClass}`}>
          {title}
        </h2>
        <span className="rounded-md border border-[#2D2A2E] bg-[#1C1B1D] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#F5F0E8] tabular-nums">
          {items.length}
        </span>
      </div>

      <div className="kds-scroll flex-1 space-y-3 overflow-y-auto p-3.5">
        {items.length === 0 ? (
          <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-[#2D2A2E] px-4 text-center">
            <p className="text-xs text-[#7D7672]">{emptyHint}</p>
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
      subtitle="Live three-column pass board with real-time order synchronization"
      fullWidth
      actions={
        <>
          <div className="inline-flex rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('kitchen')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'kitchen'
                  ? 'bg-accent text-accent-ink'
                  : 'text-[#AAA4A0] hover:text-[#F5F0E8]'
              }`}
            >
              <ChefHat className="h-3.5 w-3.5" />
              Live Pass
            </button>
            <button
              type="button"
              onClick={() => setViewMode('history')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'history'
                  ? 'bg-accent text-accent-ink'
                  : 'text-[#AAA4A0] hover:text-[#F5F0E8]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              History
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute new order alerts' : 'Mute new order alerts'}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] px-3 py-2 text-xs font-medium text-[#F5F0E8] transition-colors hover:border-[#3F393D] hover:bg-[#242225] whitespace-nowrap"
          >
            {muted ? (
              <VolumeX className="h-4 w-4 text-[#7D7672]" />
            ) : (
              <Volume2 className="h-4 w-4 text-copper" />
            )}
            <span className="hidden sm:inline">{muted ? 'Muted' : 'Chime On'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadOrders(false)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] px-3 py-2 text-xs font-medium text-[#F5F0E8] transition-colors hover:border-[#3F393D] hover:bg-[#242225] whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5 text-copper" />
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
                    : 'border-[#2D2A2E] bg-[#1C1B1D] text-[#AAA4A0]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono tabular-nums">({tab.count})</span>
              </button>
            ))}
          </div>

          {/* 3-Column Full-Width Kitchen Pass Board */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {renderColumn(
              'new',
              'New Orders',
              'border-t-[#C58B68]',
              'text-copper',
              columns.new,
              'Waiting for incoming orders'
            )}
            {renderColumn(
              'preparing',
              'Preparing',
              'border-t-[#7A263A]',
              'text-[#F5F0E8]',
              columns.preparing,
              'No dishes currently in prep'
            )}
            {renderColumn(
              'ready',
              'Ready to Serve',
              'border-t-emerald-400',
              'text-emerald-300',
              columns.ready,
              'No orders waiting for pickup'
            )}
          </div>
        </>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7D7672]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search DF-1001, name, phone, table..."
                className="ring-accent min-h-[42px] w-full rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] pl-10 pr-4 text-sm text-[#F5F0E8] placeholder:text-[#7D7672] focus:outline-none"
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
                      : 'border-[#2D2A2E] bg-[#1C1B1D] text-[#AAA4A0] hover:text-[#F5F0E8]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {historyOrders.length === 0 ? (
            <div className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] px-6 py-12 text-center">
              <p className="font-display text-lg font-medium text-[#F5F0E8]">
                No historical orders found
              </p>
              <p className="mt-1 text-sm text-[#7D7672]">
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
                    className="overflow-hidden rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D]"
                  >
                    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-base font-bold text-copper tabular-nums">
                            {order.order_number}
                          </span>
                          <span className={`text-xs font-semibold ${meta.textClass}`}>
                            {meta.label}
                          </span>
                          <span className="text-xs text-[#7D7672]">
                            {order.order_type === 'dine_in'
                              ? `Table ${order.table_code_snapshot || '—'}`
                              : 'Takeaway'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#AAA4A0]">
                          {order.customer_name}
                          {order.customer_phone ? ` · ${order.customer_phone}` : ''}
                          {' · '}
                          <span className="font-mono tabular-nums">
                            {formatOrderDateTime(order.created_at)}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-4">
                        <span className="font-mono font-semibold text-[#F5F0E8] tabular-nums">
                          {formatPKR(order.total_amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : order.id)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#2D2A2E] bg-[#242225] px-3 text-xs font-medium text-[#F5F0E8] hover:border-[#3F393D]"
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
                      <div className="border-t border-[#2D2A2E] bg-[#161517] px-4 py-3.5 text-sm">
                        <ul className="divide-y divide-[#2D2A2E]">
                          {(order.order_items || []).map((item) => (
                            <li key={item.id} className="flex justify-between gap-4 py-2">
                              <span className="text-[#F5F0E8]">
                                <span className="font-mono text-copper tabular-nums">
                                  {item.quantity}×
                                </span>{' '}
                                {item.item_name_snapshot}
                              </span>
                              <span className="font-mono text-[#AAA4A0] tabular-nums">
                                {formatPKR(item.line_total)}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <p className="mt-2 font-mono text-[11px] text-[#7D7672]">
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
