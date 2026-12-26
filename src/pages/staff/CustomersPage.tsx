import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  History,
  Loader2,
  MessageSquareText,
  Pause,
  Play,
  RefreshCw,
  Search,
  SkipForward,
  Users,
  X,
} from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { CardListSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import {
  buildWhatsAppClickToChatUrl,
  createClickToChatCampaign,
  fetchCampaignRecipients,
  fetchCrmCustomers,
  fetchCustomerOrderHistory,
  fetchMarketingCampaigns,
  fetchWhatsAppTemplates,
  formatPkPhoneE164,
  loadLocalQueueState,
  renderWhatsAppMessage,
  saveLocalQueueState,
  setCampaignPaused,
  updateCampaignRecipientManualStatus,
  updateCustomerConsent,
} from '../../services/crmService';
import { formatOrderDateTime, formatPKR } from '../../lib/format';
import type {
  CampaignRecipientStatus,
  CustomerRecord,
  MarketingCampaign,
  MarketingCampaignRecipient,
  StaffOrder,
  WhatsAppTemplate,
} from '../../types/database';

type FilterKey = 'all' | 'opted_in' | 'new' | 'returning' | 'recent' | 'inactive';

const VARIABLE_TOKENS = [
  '{customer_name}',
  '{restaurant_name}',
  '{last_order}',
  '{order_number}',
] as const;

const STATUS_BADGE: Record<
  string,
  { label: string; className: string }
> = {
  queued: {
    label: 'Pending',
    className: 'border-[#E5EDE3] bg-[#F3F8F1] text-[#5C635C]',
  },
  opened_in_whatsapp: {
    label: 'Opened',
    className: 'border-[#F3DFB1] bg-[#FEF7E6] text-[#8A5A10]',
  },
  manually_confirmed: {
    label: 'Manually Confirmed',
    className: 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]',
  },
  skipped: {
    label: 'Skipped',
    className: 'border-[#E0E6DF] bg-[#F3F5F3] text-[#667066]',
  },
  failed: {
    label: 'Invalid Number',
    className: 'border-[#F3CACA] bg-[#FDF1F1] text-[#9F2B2B]',
  },
  skipped_opt_out: {
    label: 'Opted Out',
    className: 'border-[#E0E6DF] bg-[#F3F5F3] text-[#667066]',
  },
  api_submitted: {
    label: 'Legacy Submitted',
    className: 'border-[#D5E6D2] bg-[#F3F8F1] text-[#244B32]',
  },
  delivered: {
    label: 'Legacy Delivered',
    className: 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]',
  },
};

function getBadge(status: CampaignRecipientStatus) {
  return STATUS_BADGE[status] || STATUS_BADGE.queued;
}

export function CustomersPage() {
  const { profile } = useAuth();
  const { branding } = useBranding();
  const { showToast } = useToast();

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [campaigns, setCampaigns] = useState<MarketingCampaign[]>([]);
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<'customers' | 'campaign' | 'history'>('customers');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Campaign composer
  const [campaignName, setCampaignName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [messageBody, setMessageBody] = useState(
    'Assalam-o-Alaikum {customer_name}! Thank you for ordering from {restaurant_name}. We look forward to serving you again!'
  );
  const [previewIdx, setPreviewIdx] = useState(0);
  const [startingCampaign, setStartingCampaign] = useState(false);

  // Active free manual WhatsApp Web queue
  const [activeQueue, setActiveQueue] = useState<{
    campaign: MarketingCampaign;
    recipients: MarketingCampaignRecipient[];
  } | null>(null);
  const [queueIndex, setQueueIndex] = useState(0);
  const [queuePaused, setQueuePaused] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [statusSyncNote, setStatusSyncNote] = useState<string | null>(null);

  // Order history modal
  const [historyCustomer, setHistoryCustomer] = useState<CustomerRecord | null>(null);
  const [historyOrders, setHistoryOrders] = useState<StaffOrder[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const customerNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of customers) {
      map.set(c.id, c.full_name || 'Valued Guest');
    }
    return map;
  }, [customers]);

  const loadAll = useCallback(async () => {
    if (!profile?.restaurant_id) return;
    setLoading(true);
    setError(null);
    try {
      const [custRes, tplRes, campRes] = await Promise.all([
        fetchCrmCustomers(profile.restaurant_id),
        fetchWhatsAppTemplates(profile.restaurant_id),
        fetchMarketingCampaigns(profile.restaurant_id),
      ]);
      setSupported(custRes.supported);
      setCustomers(custRes.customers);
      setTemplates(tplRes.templates);
      setCampaigns(campRes.campaigns);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load CRM data.');
    } finally {
      setLoading(false);
    }
  }, [profile?.restaurant_id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const nowMs = Date.now();
  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      const e164 = formatPkPhoneE164(c.phone_normalized);
      const matchesSearch =
        !q ||
        (c.full_name || '').toLowerCase().includes(q) ||
        c.phone_normalized.includes(q) ||
        e164.toLowerCase().includes(q);
      if (!matchesSearch) return false;

      const daysAgo = (nowMs - new Date(c.last_order_at).getTime()) / (1000 * 60 * 60 * 24);
      if (filter === 'opted_in') return c.marketing_opt_in && !c.marketing_opt_out_at;
      if (filter === 'new') return c.total_orders <= 1;
      if (filter === 'returning') return c.total_orders >= 2;
      if (filter === 'recent') return daysAgo <= 14;
      if (filter === 'inactive') return daysAgo >= 30;
      return true;
    });
  }, [customers, search, filter, nowMs]);

  const eligibleSelected = useMemo(
    () =>
      customers.filter(
        (c) => selectedIds.has(c.id) && c.marketing_opt_in && !c.marketing_opt_out_at
      ),
    [customers, selectedIds]
  );

  // Persist local queue fallback whenever active queue changes
  useEffect(() => {
    if (!activeQueue) return;
    const statuses: Record<string, CampaignRecipientStatus> = {};
    for (const r of activeQueue.recipients) {
      statuses[r.id] = r.status;
    }
    saveLocalQueueState(activeQueue.campaign.id, {
      statuses,
      paused: queuePaused,
      currentIndex: queueIndex,
    });
  }, [activeQueue, queuePaused, queueIndex]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllEligible = () => {
    const eligibleIds = filteredCustomers
      .filter((c) => c.marketing_opt_in && !c.marketing_opt_out_at)
      .map((c) => c.id);
    setSelectedIds(new Set(eligibleIds));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleConsentToggle = async (customer: CustomerRecord, optIn: boolean) => {
    try {
      const updated = await updateCustomerConsent(customer.id, optIn);
      setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      if (!optIn) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(customer.id);
          return next;
        });
      }
      showToast(optIn ? 'Marketing opt-in updated.' : 'Customer opted out.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update consent.', 'error');
    }
  };

  const openOrderHistory = async (customer: CustomerRecord) => {
    if (!profile?.restaurant_id) return;
    setHistoryCustomer(customer);
    setHistoryOrders([]);
    setLoadingHistory(true);
    try {
      const rows = await fetchCustomerOrderHistory(profile.restaurant_id, customer.phone_normalized);
      setHistoryOrders(rows);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load order history.', 'error');
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleApplyTemplate = (id: string) => {
    setSelectedTemplateId(id);
    const tpl = templates.find((t) => t.id === id);
    if (tpl) setMessageBody(tpl.body);
  };

  const handleInsertVariable = (token: string) => {
    setMessageBody((prev) => (prev && !prev.endsWith(' ') ? `${prev} ${token}` : `${prev}${token}`));
  };

  const openRecipientInWhatsAppWeb = async (
    campaignId: string,
    rec: MarketingCampaignRecipient
  ) => {
    const url = buildWhatsAppClickToChatUrl(rec.phone_normalized, rec.rendered_message);
    if (!url) {
      showToast('Invalid Pakistani mobile number for WhatsApp.', 'error');
      return;
    }

    // Reuse a named window tab when the browser permits it, keeping one WhatsApp Web session open.
    const openedWin = window.open(url, 'karachi_foods_wa_chat', 'noopener,noreferrer');
    if (!openedWin) {
      setPopupBlocked(true);
      showToast(
        'Your browser blocked the new tab. Use the direct "Open Chat" button below to open one customer at a time.',
        'info'
      );
      return;
    }

    setPopupBlocked(false);
    setActiveQueue((prev) =>
      prev
        ? {
            ...prev,
            recipients: prev.recipients.map((r) =>
              r.id === rec.id && r.status === 'queued'
                ? { ...r, status: 'opened_in_whatsapp', opened_at: new Date().toISOString() }
                : r
            ),
          }
        : null
    );

    if (rec.status === 'queued') {
      try {
        const res = await updateCampaignRecipientManualStatus(
          campaignId,
          rec.id,
          'opened_in_whatsapp'
        );
        if (!res.persistedToDb) {
          setStatusSyncNote(
            'Optional migration 20261226_free_whatsapp_manual_statuses.sql is not applied yet; manual statuses are saved in this browser.'
          );
        }
      } catch {
        // Keep workflow uninterrupted
      }
    }
  };

  // ONE MAIN "START CAMPAIGN" BUTTON (100% Free Official wa.me Click-to-Chat)
  const handleStartCampaign = async () => {
    if (!profile?.restaurant_id || !profile?.id) return;
    if (eligibleSelected.length === 0) {
      showToast('Select at least one opted-in customer before starting a campaign.', 'error');
      return;
    }
    if (!messageBody.trim()) {
      showToast('Write a message before starting the campaign.', 'error');
      return;
    }

    const name = campaignName.trim() || `WhatsApp Campaign ${new Date().toLocaleDateString('en-PK')}`;
    setStartingCampaign(true);
    setPopupBlocked(false);
    setStatusSyncNote(null);

    try {
      const created = await createClickToChatCampaign({
        restaurantId: profile.restaurant_id,
        createdBy: profile.id,
        name,
        messageBody,
        templateId: selectedTemplateId || null,
        restaurantName: branding.restaurantName,
        recipients: eligibleSelected,
      });

      const enrichedRecipients = created.recipients.map((r) => ({
        ...r,
        customer_name: customerNameById.get(r.customer_id) || 'Valued Guest',
      }));

      setActiveQueue({ campaign: created.campaign, recipients: enrichedRecipients });
      setQueuePaused(false);
      setQueueIndex(0);

      // Immediately attempt to open the first valid customer conversation in WhatsApp Web
      const firstValidIdx = enrichedRecipients.findIndex((r) => r.status === 'queued');
      if (firstValidIdx >= 0) {
        setQueueIndex(firstValidIdx);
        await openRecipientInWhatsAppWeb(created.campaign.id, enrichedRecipients[firstValidIdx]);
      }

      showToast(
        `Campaign queue ready for ${enrichedRecipients.length} opted-in customer(s). Review and press Send manually in WhatsApp.`,
        'info'
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to start campaign.', 'error');
    } finally {
      setStartingCampaign(false);
    }
  };

  const handleMarkStatus = async (
    rec: MarketingCampaignRecipient,
    nextStatus: 'manually_confirmed' | 'skipped'
  ) => {
    if (!activeQueue) return;

    setActiveQueue((prev) =>
      prev
        ? {
            ...prev,
            recipients: prev.recipients.map((r) =>
              r.id === rec.id
                ? {
                    ...r,
                    status: nextStatus,
                    confirmed_at:
                      nextStatus === 'manually_confirmed' ? new Date().toISOString() : r.confirmed_at,
                    skipped_at: nextStatus === 'skipped' ? new Date().toISOString() : r.skipped_at,
                  }
                : r
            ),
          }
        : null
    );

    try {
      const res = await updateCampaignRecipientManualStatus(
        activeQueue.campaign.id,
        rec.id,
        nextStatus
      );
      if (!res.persistedToDb) {
        setStatusSyncNote(
          'Optional migration 20261226_free_whatsapp_manual_statuses.sql is not applied yet; Manually Confirmed and Skipped statuses are saved in this browser.'
        );
      }
    } catch {
      // Keep UI responsive
    }

    showToast(
      nextStatus === 'manually_confirmed'
        ? 'Marked as Manually Confirmed.'
        : 'Customer skipped.',
      'success'
    );

    // Move to the next pending/opened customer if not paused
    if (!queuePaused) {
      const nextIdx = activeQueue.recipients.findIndex(
        (r, idx) => idx > queueIndex && (r.status === 'queued' || r.status === 'opened_in_whatsapp')
      );
      if (nextIdx >= 0) {
        setQueueIndex(nextIdx);
      }
    }
  };

  const handleTogglePause = async () => {
    if (!activeQueue) return;
    const nextPaused = !queuePaused;
    setQueuePaused(nextPaused);
    try {
      await setCampaignPaused(activeQueue.campaign.id, nextPaused);
    } catch {
      // Fallback already persisted in localStorage
    }
    showToast(nextPaused ? 'Campaign paused.' : 'Campaign resumed.', 'info');
  };

  const inspectCampaign = async (camp: MarketingCampaign) => {
    try {
      const rawRecipients = await fetchCampaignRecipients(camp.id);
      const localState = loadLocalQueueState(camp.id);
      const merged = rawRecipients.map((r) => ({
        ...r,
        customer_name: customerNameById.get(r.customer_id) || 'Valued Guest',
        status:
          localState?.statuses[r.id] && r.status === 'queued'
            ? localState.statuses[r.id]
            : localState?.statuses[r.id] === 'manually_confirmed' ||
                localState?.statuses[r.id] === 'skipped'
              ? localState.statuses[r.id]
              : r.status,
      }));
      setActiveQueue({ campaign: camp, recipients: merged });
      setQueuePaused(Boolean(localState?.paused ?? camp.is_paused));
      setQueueIndex(
        Math.min(Math.max(0, localState?.currentIndex ?? 0), Math.max(0, merged.length - 1))
      );
      setPopupBlocked(false);
      setTab('campaign');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load campaign details.', 'error');
    }
  };

  const previewPool = eligibleSelected.length > 0 ? eligibleSelected : customers;
  const safePreviewIdx = previewPool.length > 0 ? previewIdx % previewPool.length : 0;
  const sampleRecipient = previewPool[safePreviewIdx];
  const messagePreview = sampleRecipient
    ? renderWhatsAppMessage(messageBody, {
        customerName: sampleRecipient.full_name,
        restaurantName: branding.restaurantName,
        lastOrder: sampleRecipient.last_order_summary,
        orderNumber: sampleRecipient.last_order_number,
      })
    : messageBody;

  const currentRecipient = activeQueue?.recipients[queueIndex] || null;
  const currentWaUrl = currentRecipient
    ? buildWhatsAppClickToChatUrl(currentRecipient.phone_normalized, currentRecipient.rendered_message)
    : null;

  const queueCounts = useMemo(() => {
    const counts = { queued: 0, opened: 0, confirmed: 0, skipped: 0, failed: 0 };
    if (!activeQueue) return counts;
    for (const r of activeQueue.recipients) {
      if (r.status === 'queued') counts.queued += 1;
      else if (r.status === 'opened_in_whatsapp') counts.opened += 1;
      else if (r.status === 'manually_confirmed') counts.confirmed += 1;
      else if (r.status === 'skipped' || r.status === 'skipped_opt_out') counts.skipped += 1;
      else if (r.status === 'failed') counts.failed += 1;
    }
    return counts;
  }, [activeQueue]);

  const totalCustomers = customers.length;
  const returningCount = customers.filter((c) => c.total_orders >= 2).length;
  const optedInCount = customers.filter((c) => c.marketing_opt_in && !c.marketing_opt_out_at).length;

  return (
    <StaffLayout
      title="Customers & Marketing"
      subtitle="Free WhatsApp Web click-to-chat campaigns for opted-in guests"
      actions={
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#252A25] hover:bg-[#F3F8F1]"
        >
          <RefreshCw className="h-3.5 w-3.5 text-[#548B55]" />
          Refresh
        </button>
      }
    >
      {!supported && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] p-4 text-sm text-[#8A5A10]">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-medium">CRM migration required</p>
            <p className="mt-0.5 text-xs">
              Run{' '}
              <code className="font-mono">supabase/migrations/20261224_customer_crm_whatsapp.sql</code>{' '}
              and{' '}
              <code className="font-mono">20261226_free_whatsapp_manual_statuses.sql</code> in
              Supabase SQL Editor.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-5 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] p-4 text-sm text-[#9F2B2B]">
          {error}
        </div>
      )}

      {/* KPI Row */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5">
          <p className="text-xs font-medium text-[#747B74]">Total Customers</p>
          <p className="mt-2 font-heading text-2xl font-semibold tabular-nums text-[#252A25]">
            {totalCustomers}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5">
          <p className="text-xs font-medium text-[#747B74]">Returning Customers</p>
          <p className="mt-2 font-heading text-2xl font-semibold tabular-nums text-[#244B32]">
            {returningCount}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5">
          <p className="text-xs font-medium text-[#747B74]">Opted-In for WhatsApp</p>
          <p className="mt-2 font-heading text-2xl font-semibold tabular-nums text-[#548B55]">
            {optedInCount}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="mb-6 flex flex-wrap items-center gap-2 border-b border-[#E5EDE3] pb-3">
        <button
          type="button"
          onClick={() => setTab('customers')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium ${
            tab === 'customers'
              ? 'bg-[#244B32] text-white'
              : 'border border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C] hover:bg-[#F3F8F1]'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          Customer List ({customers.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('campaign')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium ${
            tab === 'campaign'
              ? 'bg-[#244B32] text-white'
              : 'border border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C] hover:bg-[#F3F8F1]'
          }`}
        >
          <MessageSquareText className="h-3.5 w-3.5" />
          WhatsApp Campaign ({eligibleSelected.length} selected)
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium ${
            tab === 'history'
              ? 'bg-[#244B32] text-white'
              : 'border border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C] hover:bg-[#F3F8F1]'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Campaign History ({campaigns.length})
        </button>
      </div>

      {loading ? (
        <CardListSkeleton rows={5} />
      ) : tab === 'customers' ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#747B74]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or +92 phone..."
                className="w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] py-2 pl-9 pr-3 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={selectAllEligible}
                className="rounded-xl border border-[#D5E6D2] bg-[#F3F8F1] px-3 py-1.5 text-xs font-medium text-[#244B32] hover:bg-[#E9F2E5]"
              >
                Select All Opted-In
              </button>
              {selectedIds.size > 0 && (
                <>
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#5C635C] hover:bg-[#F3F8F1]"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('campaign')}
                    className="btn-accent rounded-xl px-3.5 py-1.5 text-xs font-medium"
                  >
                    Open Composer ({eligibleSelected.length})
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All'],
                ['opted_in', 'Opted-In Only'],
                ['new', 'New'],
                ['returning', 'Returning'],
                ['recent', 'Last 14d'],
                ['inactive', 'Inactive 30d+'],
              ] as Array<[FilterKey, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                  filter === k
                    ? 'bg-[#E6F4E7] text-[#244B32] ring-1 ring-[#B8DCB9]'
                    : 'border border-[#E5EDE3] bg-[#FFFFFF] text-[#5C635C]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E5EDE3] bg-[#F3F8F1]/60 text-xs font-medium uppercase tracking-wider text-[#747B74]">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <span className="sr-only">Select</span>
                    </th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">WhatsApp (+92)</th>
                    <th className="px-4 py-3 text-center">Orders</th>
                    <th className="px-4 py-3 text-right">Spent</th>
                    <th className="px-4 py-3">Marketing Consent</th>
                    <th className="px-4 py-3 text-right">History</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3EC]">
                  {filteredCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#747B74]">
                        No customer records match this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredCustomers.map((c) => {
                      const eligible = c.marketing_opt_in && !c.marketing_opt_out_at;
                      return (
                        <tr key={c.id} className="hover:bg-[#FAFDF9]">
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              disabled={!eligible}
                              checked={selectedIds.has(c.id)}
                              onChange={() => toggleSelect(c.id)}
                              title={
                                eligible
                                  ? 'Include in WhatsApp campaign'
                                  : 'Excluded: only customers who opted into marketing can be selected'
                              }
                              className="h-4 w-4 rounded border-[#C9D6C6] accent-[#548B55] disabled:opacity-35"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#252A25]">
                              {c.full_name || 'Valued Guest'}
                            </p>
                            <p className="text-[11px] text-[#747B74]">
                              Last: {formatOrderDateTime(c.last_order_at)}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs font-medium tabular-nums text-[#244B32]">
                            {c.phone_e164 || formatPkPhoneE164(c.phone_normalized)}
                          </td>
                          <td className="px-4 py-3 text-center tabular-nums text-[#252A25]">
                            {c.total_orders}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#252A25]">
                            {formatPKR(c.total_spent)}
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => void handleConsentToggle(c, !eligible)}
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                                eligible
                                  ? 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]'
                                  : 'border-[#E5EDE3] bg-[#F3F5F3] text-[#747B74]'
                              }`}
                            >
                              {eligible
                                ? 'Opted In'
                                : c.marketing_opt_out_at
                                  ? 'Opted Out'
                                  : 'Not Opted In'}
                            </button>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => void openOrderHistory(c)}
                              className="rounded-lg border border-[#E5EDE3] px-2.5 py-1 text-xs font-medium text-[#5C635C] hover:bg-[#F3F8F1]"
                            >
                              Orders
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'campaign' ? (
        <div className="space-y-6">
          {/* Active Queue Workspace (Full-width when running) */}
          {activeQueue && (
            <section className="rounded-2xl border border-[#B8DCB9] bg-[#FFFFFF] p-5 shadow-xs sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5EDE3] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-heading text-lg font-semibold text-[#244B32]">
                      Campaign Queue: {activeQueue.campaign.name}
                    </h2>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        queuePaused
                          ? 'border-[#F3DFB1] bg-[#FEF7E6] text-[#8A5A10]'
                          : 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]'
                      }`}
                    >
                      {queuePaused ? 'Paused' : 'Active'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#747B74]">
                    Uses official <code>wa.me</code> links in your connected WhatsApp Web browser
                    session. Messages are <strong>never sent automatically</strong> — review each
                    message, press Send in WhatsApp, then click <strong>Mark as Sent</strong>.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTogglePause()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#D5E6D2] bg-[#F3F8F1] px-3 py-1.5 text-xs font-medium text-[#244B32] hover:bg-[#E9F2E5]"
                  >
                    {queuePaused ? (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        Resume
                      </>
                    ) : (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        Pause
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveQueue(null)}
                    className="rounded-xl border border-[#E5EDE3] p-1.5 text-[#747B74] hover:bg-[#F3F8F1]"
                    aria-label="Close active queue"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {statusSyncNote && (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#F3DFB1] bg-[#FEF7E6] p-3 text-xs text-[#8A5A10]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{statusSyncNote}</span>
                </div>
              )}

              {popupBlocked && (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#F3DFB1] bg-[#FEF7E6] p-3 text-xs text-[#8A5A10]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Your browser blocked automatic tab opening. Click{' '}
                    <strong>Open in WhatsApp Web</strong> below to launch one customer conversation
                    at a time.
                  </span>
                </div>
              )}

              {/* Honest Progress Counts */}
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[#E5EDE3] bg-[#FAFDF9] px-3.5 py-2.5">
                  <p className="text-[11px] text-[#747B74]">Pending</p>
                  <p className="font-heading text-lg font-semibold tabular-nums text-[#252A25]">
                    {queueCounts.queued}
                  </p>
                </div>
                <div className="rounded-xl border border-[#F3DFB1] bg-[#FEF7E6]/60 px-3.5 py-2.5">
                  <p className="text-[11px] text-[#8A5A10]">Opened</p>
                  <p className="font-heading text-lg font-semibold tabular-nums text-[#8A5A10]">
                    {queueCounts.opened}
                  </p>
                </div>
                <div className="rounded-xl border border-[#B8DCB9] bg-[#E6F4E7]/60 px-3.5 py-2.5">
                  <p className="text-[11px] text-[#244B32]">Manually Confirmed</p>
                  <p className="font-heading text-lg font-semibold tabular-nums text-[#244B32]">
                    {queueCounts.confirmed}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E0E6DF] bg-[#F3F5F3] px-3.5 py-2.5">
                  <p className="text-[11px] text-[#5C635C]">Skipped</p>
                  <p className="font-heading text-lg font-semibold tabular-nums text-[#5C635C]">
                    {queueCounts.skipped + queueCounts.failed}
                  </p>
                </div>
              </div>

              {/* Current Recipient Focus Card */}
              {currentRecipient && (
                <div className="mt-5 grid grid-cols-1 gap-5 rounded-2xl border border-[#D5E6D2] bg-[#F3F8F1]/60 p-4 sm:p-5 lg:grid-cols-12">
                  <div className="space-y-3 lg:col-span-7">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wider text-[#747B74]">
                          Customer {queueIndex + 1} of {activeQueue.recipients.length}
                        </p>
                        <p className="font-heading text-lg font-semibold text-[#252A25]">
                          {currentRecipient.customer_name ||
                            customerNameById.get(currentRecipient.customer_id) ||
                            'Valued Guest'}
                        </p>
                        <p className="text-xs font-medium tabular-nums text-[#244B32]">
                          {formatPkPhoneE164(currentRecipient.phone_normalized)}
                        </p>
                      </div>
                      <span
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                          getBadge(currentRecipient.status).className
                        }`}
                      >
                        {getBadge(currentRecipient.status).label}
                      </span>
                    </div>

                    <div className="rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] p-3.5 text-sm whitespace-pre-wrap leading-relaxed text-[#252A25]">
                      {currentRecipient.rendered_message}
                    </div>
                  </div>

                  <div className="flex flex-col justify-between gap-3 lg:col-span-5">
                    <div className="space-y-2.5">
                      {currentWaUrl && currentRecipient.status !== 'failed' ? (
                        <a
                          href={currentWaUrl}
                          target="karachi_foods_wa_chat"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            if (queuePaused) {
                              e.preventDefault();
                              showToast('Resume the campaign first to open WhatsApp chats.', 'info');
                              return;
                            }
                            e.preventDefault();
                            void openRecipientInWhatsAppWeb(
                              activeQueue.campaign.id,
                              currentRecipient
                            );
                          }}
                          className="btn-accent flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium shadow-xs"
                        >
                          <ExternalLink className="h-4 w-4" />
                          Open in WhatsApp Web
                        </a>
                      ) : (
                        <div className="rounded-xl border border-[#F3CACA] bg-[#FDF1F1] p-3 text-xs text-[#9F2B2B]">
                          {currentRecipient.error_message ||
                            'This phone number is not valid for WhatsApp.'}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={
                            queuePaused ||
                            currentRecipient.status === 'failed' ||
                            currentRecipient.status === 'manually_confirmed'
                          }
                          onClick={() => void handleMarkStatus(currentRecipient, 'manually_confirmed')}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#244B32] bg-[#244B32] px-3 py-2 text-xs font-medium text-white hover:bg-[#1E3F2A] disabled:opacity-45"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Mark as Sent
                        </button>
                        <button
                          type="button"
                          disabled={queuePaused || currentRecipient.status === 'skipped'}
                          onClick={() => void handleMarkStatus(currentRecipient, 'skipped')}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D5E6D2] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#5C635C] hover:bg-[#F3F8F1] disabled:opacity-45"
                        >
                          <SkipForward className="h-3.5 w-3.5" />
                          Skip
                        </button>
                      </div>
                      <p className="text-[11px] leading-relaxed text-[#747B74]">
                        Click <strong>Mark as Sent</strong> only after you personally press Send in
                        WhatsApp Web.
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#DCE8D9] pt-3">
                      <button
                        type="button"
                        disabled={queueIndex <= 0}
                        onClick={() => setQueueIndex((i) => Math.max(0, i - 1))}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#252A25] hover:bg-[#F3F8F1] disabled:opacity-40"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Previous Customer
                      </button>
                      <button
                        type="button"
                        disabled={queueIndex >= activeQueue.recipients.length - 1}
                        onClick={() =>
                          setQueueIndex((i) =>
                            Math.min(activeQueue.recipients.length - 1, i + 1)
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#252A25] hover:bg-[#F3F8F1] disabled:opacity-40"
                      >
                        Next Customer
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Compact Queue List */}
              <div className="mt-4 max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {activeQueue.recipients.map((rec, idx) => {
                  const badge = getBadge(rec.status);
                  const active = idx === queueIndex;
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => setQueueIndex(idx)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-left text-xs transition ${
                        active
                          ? 'border-[#548B55] bg-[#F3F8F1]'
                          : 'border-[#E5EDE3] bg-[#FAFDF9] hover:bg-[#F3F8F1]/60'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="w-5 shrink-0 text-[11px] tabular-nums text-[#747B74]">
                          {idx + 1}.
                        </span>
                        <span className="truncate font-medium text-[#252A25]">
                          {rec.customer_name ||
                            customerNameById.get(rec.customer_id) ||
                            'Valued Guest'}
                        </span>
                        <span className="hidden shrink-0 tabular-nums text-[#747B74] sm:inline">
                          {formatPkPhoneE164(rec.phone_normalized)}
                        </span>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                      >
                        {rec.status === 'manually_confirmed' && (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {badge.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Composer Grid */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs lg:col-span-7">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-heading text-lg font-semibold text-[#252A25]">
                    Compose Free WhatsApp Campaign
                  </h2>
                  <p className="mt-0.5 text-xs text-[#747B74]">
                    <strong>{eligibleSelected.length}</strong> opted-in customer
                    {eligibleSelected.length === 1 ? '' : 's'} selected · Non-opted-in customers are
                    automatically excluded.
                  </p>
                </div>
                <span className="rounded-lg border border-[#B8DCB9] bg-[#E6F4E7] px-2.5 py-1 text-[11px] font-medium text-[#244B32]">
                  Free wa.me Mode
                </span>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                    Campaign Name
                  </label>
                  <input
                    type="text"
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    placeholder="e.g. Weekend Karahi Special"
                    className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                  />
                </div>

                {templates.length > 0 && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5C635C]">
                      Starter Template (optional)
                    </label>
                    <select
                      value={selectedTemplateId}
                      onChange={(e) => handleApplyTemplate(e.target.value)}
                      className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                    >
                      <option value="">Write a custom message or pick a template...</option>
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-[#5C635C]">
                      Personalized Message *
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {VARIABLE_TOKENS.map((token) => (
                        <button
                          key={token}
                          type="button"
                          onClick={() => handleInsertVariable(token)}
                          className="rounded-md border border-[#D5E6D2] bg-[#F3F8F1] px-2 py-0.5 text-[11px] font-medium text-[#244B32] hover:bg-[#E6F4E7]"
                        >
                          {token}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    rows={5}
                    value={messageBody}
                    onChange={(e) => setMessageBody(e.target.value)}
                    className="w-full rounded-xl border border-[#E5EDE3] px-3.5 py-2.5 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                  />
                </div>

                {/* ONE MAIN START CAMPAIGN BUTTON */}
                <button
                  type="button"
                  disabled={startingCampaign || eligibleSelected.length === 0 || !messageBody.trim()}
                  onClick={() => void handleStartCampaign()}
                  className="btn-accent flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-medium shadow-sm"
                >
                  {startingCampaign ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Start Campaign ({eligibleSelected.length} Customer
                  {eligibleSelected.length === 1 ? '' : 's'})
                </button>

                <p className="text-[11px] leading-relaxed text-[#747B74]">
                  No paid WhatsApp API or token required. Uses official click-to-chat{' '}
                  <code>wa.me</code> links with your own browser WhatsApp Web session. You review
                  and manually press Send for each customer.
                </p>
              </div>
            </div>

            {/* Live Personalized Preview */}
            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-2xl border border-[#E5EDE3] bg-[#F3F8F1]/60 p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-heading text-sm font-semibold text-[#252A25]">
                    Personalized Preview
                  </h3>
                  {previewPool.length > 1 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewIdx((i) => (i - 1 + previewPool.length) % previewPool.length)
                        }
                        className="rounded-lg border border-[#DCE8D9] bg-[#FFFFFF] p-1 text-[#5C635C] hover:bg-[#E9F2E5]"
                        aria-label="Previous preview customer"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewIdx((i) => (i + 1) % previewPool.length)}
                        className="rounded-lg border border-[#DCE8D9] bg-[#FFFFFF] p-1 text-[#5C635C] hover:bg-[#E9F2E5]"
                        aria-label="Next preview customer"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="mt-3 rounded-2xl border border-[#D5E6D2] bg-[#FFFFFF] p-4 text-sm whitespace-pre-wrap leading-relaxed text-[#252A25]">
                  {messagePreview}
                </div>
                {sampleRecipient ? (
                  <p className="mt-2.5 text-[11px] text-[#747B74]">
                    Previewing for{' '}
                    <strong className="text-[#252A25]">
                      {sampleRecipient.full_name || 'Valued Guest'}
                    </strong>{' '}
                    ({formatPkPhoneE164(sampleRecipient.phone_normalized)})
                  </p>
                ) : (
                  <p className="mt-2.5 text-[11px] text-[#747B74]">
                    No opted-in customer records yet to preview personalized fields.
                  </p>
                )}
              </div>

              {eligibleSelected.length === 0 && (
                <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-4 text-xs text-[#5C635C]">
                  Go to the <strong>Customer List</strong> tab to select one or more opted-in
                  customers, or click <strong>Select All Opted-In</strong>.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E5EDE3] bg-[#F3F8F1]/60 text-xs font-medium uppercase tracking-wider text-[#747B74]">
                <tr>
                  <th className="px-4 py-3">Campaign</th>
                  <th className="px-4 py-3">Workflow</th>
                  <th className="px-4 py-3 text-center">Recipients</th>
                  <th className="px-4 py-3 text-center">Opened</th>
                  <th className="px-4 py-3 text-center">Confirmed</th>
                  <th className="px-4 py-3 text-right">Resume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3EC]">
                {campaigns.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-[#747B74]">
                      No campaigns created yet.
                    </td>
                  </tr>
                ) : (
                  campaigns.map((camp) => (
                    <tr key={camp.id} className="hover:bg-[#FAFDF9]">
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#252A25]">{camp.name}</p>
                        <p className="text-[11px] text-[#747B74]">
                          {formatOrderDateTime(camp.created_at)}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#5C635C]">
                        Free WhatsApp Web Queue
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums">
                        {camp.total_recipients}
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums text-[#8A5A10]">
                        {camp.opened_count}
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums text-[#244B32]">
                        {camp.confirmed_count ?? 0}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void inspectCampaign(camp)}
                          className="rounded-lg border border-[#E5EDE3] px-3 py-1 text-xs font-medium text-[#244B32] hover:bg-[#F3F8F1]"
                        >
                          Open Queue
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Customer Order History Modal */}
      {historyCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#252A25]/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#E5EDE3] pb-3">
              <div>
                <h3 className="font-heading text-lg font-semibold text-[#252A25]">
                  {historyCustomer.full_name || 'Valued Guest'}
                </h3>
                <p className="text-xs text-[#747B74]">
                  {formatPkPhoneE164(historyCustomer.phone_normalized)} ·{' '}
                  {historyCustomer.total_orders} orders · {formatPKR(historyCustomer.total_spent)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryCustomer(null)}
                className="rounded-lg p-1.5 text-[#747B74] hover:bg-[#F3F8F1]"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {loadingHistory ? (
                <div className="flex items-center justify-center py-8 text-sm text-[#747B74]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#548B55]" />
                  Loading order history...
                </div>
              ) : historyOrders.length === 0 ? (
                <p className="py-6 text-center text-sm text-[#747B74]">No linked orders found.</p>
              ) : (
                historyOrders.map((o) => (
                  <div
                    key={o.id}
                    className="rounded-xl border border-[#E5EDE3] bg-[#FAFDF9] p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between font-medium text-[#252A25]">
                      <span>{o.order_number}</span>
                      <span className="tabular-nums text-[#244B32]">
                        {formatPKR(o.total_amount)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[#747B74]">{formatOrderDateTime(o.created_at)}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}
