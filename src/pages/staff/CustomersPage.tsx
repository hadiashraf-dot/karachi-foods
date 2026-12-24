import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Database,
  ExternalLink,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { TableRowsSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import {
  buildWhatsAppClickToChatUrl,
  createClickToChatCampaign,
  deleteWhatsAppTemplate,
  fetchCampaignRecipients,
  fetchCrmCustomers,
  fetchCustomerOrderHistory,
  fetchMarketingCampaigns,
  fetchWhatsAppTemplates,
  markRecipientOpenedInWhatsApp,
  renderWhatsAppMessage,
  saveWhatsAppTemplate,
  toWhatsAppNumber,
  updateCustomerConsent,
} from '../../services/crmService';
import { getReadableError } from '../../services/supabase';
import { formatOrderDateTime, formatPKR } from '../../lib/format';
import type {
  CustomerRecord,
  MarketingCampaign,
  MarketingCampaignRecipient,
  StaffOrder,
  WhatsAppTemplate,
  WhatsAppTemplateCategory,
} from '../../types/database';

type CrmTab = 'customers' | 'messages' | 'campaigns' | 'templates';
type CustomerFilter = 'all' | 'new' | 'returning' | 'recent' | 'inactive';

const TEMPLATE_CATEGORIES: Array<{ value: WhatsAppTemplateCategory; label: string }> = [
  { value: 'thank_you', label: 'Thank You' },
  { value: 'new_item', label: 'New Menu Item' },
  { value: 'promo', label: 'Promotional Offer' },
  { value: 'discount', label: 'Discount' },
  { value: 'greeting', label: 'Eid / Ramadan Greeting' },
  { value: 'custom', label: 'Custom' },
];

const VARIABLES = ['{customer_name}', '{restaurant_name}', '{last_order}', '{order_number}'];

function daysSince(iso: string): number {
  const diff = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
}

export function CustomersPage() {
  const { profile } = useAuth();
  const { branding } = useBranding();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<CrmTab>('customers');
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [campaigns, setCampaigns] = useState<MarketingCampaign[]>([]);

  // Customers tab state
  const [searchQuery, setSearchQuery] = useState('');
  const [customerFilter, setCustomerFilter] = useState<CustomerFilter>('all');
  const [expandedCustomerId, setExpandedCustomerId] = useState<string | null>(null);
  const [orderHistoryMap, setOrderHistoryMap] = useState<Record<string, StaffOrder[]>>({});
  const [loadingHistoryId, setLoadingHistoryId] = useState<string | null>(null);

  // WhatsApp composer state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [campaignName, setCampaignName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [messageBody, setMessageBody] = useState(
    'Assalam-o-Alaikum {customer_name}! Thank you for ordering from {restaurant_name}. We hope you enjoyed your meal and look forward to serving you again!'
  );
  const [isTransactionalSend, setIsTransactionalSend] = useState(false);
  const [creatingCampaign, setCreatingCampaign] = useState(false);
  const [activeQueue, setActiveQueue] = useState<{
    campaign: MarketingCampaign;
    recipients: MarketingCampaignRecipient[];
  } | null>(null);

  // Campaigns tab state
  const [expandedCampaignId, setExpandedCampaignId] = useState<string | null>(null);
  const [campaignRecipientsMap, setCampaignRecipientsMap] = useState<
    Record<string, MarketingCampaignRecipient[]>
  >({});

  // Templates tab modal state
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<WhatsAppTemplate | null>(null);
  const [tplTitle, setTplTitle] = useState('');
  const [tplCategory, setTplCategory] = useState<WhatsAppTemplateCategory>('promo');
  const [tplBody, setTplBody] = useState('');
  const [tplTransactional, setTplTransactional] = useState(false);
  const [savingTpl, setSavingTpl] = useState(false);
  const [deletingTpl, setDeletingTpl] = useState<WhatsAppTemplate | null>(null);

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
      const isSupported = custRes.supported && tplRes.supported && campRes.supported;
      setSupported(isSupported);
      setCustomers(custRes.customers);
      setTemplates(tplRes.templates);
      setCampaigns(campRes.campaigns);
    } catch (err) {
      setError(getReadableError(err, 'Unable to load customer records.'));
    } finally {
      setLoading(false);
    }
  }, [profile?.restaurant_id]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers]
  );

  const kpis = useMemo(() => {
    const newCount = customers.filter((c) => c.total_orders <= 1).length;
    const returningCount = customers.filter((c) => c.total_orders >= 2).length;
    const totalOrders = customers.reduce((s, c) => s + c.total_orders, 0);
    const optedIn = customers.filter((c) => c.marketing_opt_in).length;
    return { total: customers.length, newCount, returningCount, totalOrders, optedIn };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (customerFilter === 'new' && c.total_orders > 1) return false;
      if (customerFilter === 'returning' && c.total_orders < 2) return false;
      if (customerFilter === 'recent' && daysSince(c.last_order_at) > 14) return false;
      if (customerFilter === 'inactive' && daysSince(c.last_order_at) < 30) return false;
      if (!q) return true;
      return (
        (c.full_name || '').toLowerCase().includes(q) ||
        c.phone_display.toLowerCase().includes(q) ||
        c.phone_normalized.includes(q)
      );
    });
  }, [customers, searchQuery, customerFilter]);

  const eligibleMessageCustomers = useMemo(() => {
    if (isTransactionalSend) {
      return customers.filter((c) => Boolean(toWhatsAppNumber(c.phone_normalized)));
    }
    return customers.filter(
      (c) => c.marketing_opt_in && Boolean(toWhatsAppNumber(c.phone_normalized))
    );
  }, [customers, isTransactionalSend]);

  const toggleExpandCustomer = async (customer: CustomerRecord) => {
    if (expandedCustomerId === customer.id) {
      setExpandedCustomerId(null);
      return;
    }
    setExpandedCustomerId(customer.id);
    if (!orderHistoryMap[customer.id] && profile?.restaurant_id) {
      setLoadingHistoryId(customer.id);
      try {
        const list = await fetchCustomerOrderHistory(
          profile.restaurant_id,
          customer.phone_normalized
        );
        setOrderHistoryMap((prev) => ({ ...prev, [customer.id]: list }));
      } catch (err) {
        showToast(getReadableError(err, 'Unable to load order history.'), 'error');
      } finally {
        setLoadingHistoryId(null);
      }
    }
  };

  const handleToggleConsent = async (customer: CustomerRecord) => {
    try {
      const updated = await updateCustomerConsent(customer.id, !customer.marketing_opt_in);
      setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      showToast(
        updated.marketing_opt_in
          ? 'Customer opted in to WhatsApp updates.'
          : 'Customer opted out of promotional messages.'
      );
    } catch (err) {
      showToast(getReadableError(err, 'Failed to update consent.'), 'error');
    }
  };

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    const tpl = templates.find((t) => t.id === templateId);
    if (tpl) {
      setMessageBody(tpl.body);
      setIsTransactionalSend(tpl.is_transactional);
      if (!campaignName.trim()) setCampaignName(tpl.title);
      setSelectedIds(new Set());
    }
  };

  const toggleSelectCustomer = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllEligible = () => {
    if (selectedIds.size === eligibleMessageCustomers.length && eligibleMessageCustomers.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(eligibleMessageCustomers.map((c) => c.id)));
    }
  };

  const handlePrepareQueue = async () => {
    if (!profile?.restaurant_id || !profile.id) return;
    const chosen = eligibleMessageCustomers.filter((c) => selectedIds.has(c.id));
    if (chosen.length === 0) {
      showToast('Select at least one eligible customer.', 'error');
      return;
    }
    if (!messageBody.trim()) {
      showToast('Enter a WhatsApp message first.', 'error');
      return;
    }
    const label = campaignName.trim() || `WhatsApp ${new Date().toLocaleDateString('en-PK')}`;

    setCreatingCampaign(true);
    try {
      const res = await createClickToChatCampaign({
        restaurantId: profile.restaurant_id,
        createdBy: profile.id,
        name: label,
        messageBody: messageBody.trim(),
        templateId: selectedTemplateId || null,
        restaurantName: branding.restaurantName,
        recipients: chosen,
      });
      setActiveQueue(res);
      setCampaigns((prev) => [res.campaign, ...prev]);
      showToast(`Prepared ${res.recipients.length} WhatsApp link(s). Press Send inside WhatsApp.`);
    } catch (err) {
      showToast(getReadableError(err, 'Failed to create campaign queue.'), 'error');
    } finally {
      setCreatingCampaign(false);
    }
  };

  const handleOpenWhatsAppLink = async (
    campaignId: string,
    recipient: MarketingCampaignRecipient
  ) => {
    const url = buildWhatsAppClickToChatUrl(recipient.phone_normalized, recipient.rendered_message);
    if (!url) {
      showToast('Invalid Pakistani phone number for WhatsApp.', 'error');
      return;
    }
    // Open wa.me in a new tab for user to review & press Send personally
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);

    try {
      await markRecipientOpenedInWhatsApp(campaignId, recipient.id);
      setActiveQueue((prev) => {
        if (!prev || prev.campaign.id !== campaignId) return prev;
        const nextRecs = prev.recipients.map((r) =>
          r.id === recipient.id
            ? { ...r, status: 'opened_in_whatsapp' as const, opened_at: new Date().toISOString() }
            : r
        );
        return {
          campaign: {
            ...prev.campaign,
            opened_count: nextRecs.filter((r) => r.status === 'opened_in_whatsapp').length,
          },
          recipients: nextRecs,
        };
      });
      setCampaignRecipientsMap((prev) => {
        if (!prev[campaignId]) return prev;
        return {
          ...prev,
          [campaignId]: prev[campaignId].map((r) =>
            r.id === recipient.id
              ? { ...r, status: 'opened_in_whatsapp' as const, opened_at: new Date().toISOString() }
              : r
          ),
        };
      });
      setCampaigns((prev) =>
        prev.map((camp) =>
          camp.id === campaignId ? { ...camp, opened_count: camp.opened_count + (recipient.status === 'opened_in_whatsapp' ? 0 : 1) } : camp
        )
      );
    } catch (err) {
      showToast(getReadableError(err, 'Could not record opened status.'), 'error');
    }
  };

  const toggleExpandCampaign = async (campaignId: string) => {
    if (expandedCampaignId === campaignId) {
      setExpandedCampaignId(null);
      return;
    }
    setExpandedCampaignId(campaignId);
    if (!campaignRecipientsMap[campaignId]) {
      try {
        const list = await fetchCampaignRecipients(campaignId);
        setCampaignRecipientsMap((prev) => ({ ...prev, [campaignId]: list }));
      } catch (err) {
        showToast(getReadableError(err, 'Unable to load campaign recipients.'), 'error');
      }
    }
  };

  const openTemplateModal = (tpl?: WhatsAppTemplate) => {
    if (tpl) {
      setEditingTpl(tpl);
      setTplTitle(tpl.title);
      setTplCategory(tpl.category);
      setTplBody(tpl.body);
      setTplTransactional(tpl.is_transactional);
    } else {
      setEditingTpl(null);
      setTplTitle('');
      setTplCategory('promo');
      setTplBody('');
      setTplTransactional(false);
    }
    setTplModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.restaurant_id || !tplTitle.trim() || !tplBody.trim()) return;
    setSavingTpl(true);
    try {
      await saveWhatsAppTemplate(
        {
          restaurant_id: profile.restaurant_id,
          title: tplTitle.trim(),
          category: tplCategory,
          body: tplBody.trim(),
          is_transactional: tplTransactional,
        },
        editingTpl?.id
      );
      showToast(editingTpl ? 'Template updated.' : 'Template created.');
      setTplModalOpen(false);
      await loadAll();
    } catch (err) {
      showToast(getReadableError(err, 'Unable to save template.'), 'error');
    } finally {
      setSavingTpl(false);
    }
  };

  const handleConfirmDeleteTemplate = async () => {
    if (!deletingTpl) return;
    try {
      await deleteWhatsAppTemplate(deletingTpl.id);
      showToast('Template deleted.');
      setDeletingTpl(null);
      await loadAll();
    } catch (err) {
      showToast(getReadableError(err, 'Failed to delete template.'), 'error');
    }
  };

  const previewCustomer =
    eligibleMessageCustomers.find((c) => selectedIds.has(c.id)) || customers[0] || null;
  const previewText = renderWhatsAppMessage(messageBody, {
    customerName: previewCustomer?.full_name || 'Hamza',
    restaurantName: branding.restaurantName,
    lastOrder: previewCustomer?.last_order_summary || 'Chicken Karahi',
    orderNumber: previewCustomer?.last_order_number || 'DF-1001',
  });

  return (
    <StaffLayout
      title="Customers & Marketing"
      subtitle="Real customer records, consent management, and personal WhatsApp click-to-chat outreach"
      actions={
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] px-3.5 text-xs font-medium text-[#F5F0E8] hover:bg-[#242225] whitespace-nowrap"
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

      {!supported ? (
        <div className="rounded-2xl border border-accent-soft bg-[#1C1B1D] p-6 sm:p-8">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-copper-soft text-copper">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-semibold text-[#F5F0E8]">
                Run the Customer CRM migration to activate
              </h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#AAA4A0]">
                No fake customers are displayed. Execute{' '}
                <code className="rounded bg-[#111112] px-1.5 py-0.5 font-mono text-xs text-copper">
                  supabase/migrations/20261224_customer_crm_whatsapp.sql
                </code>{' '}
                in your Supabase SQL Editor to create the admin-only{' '}
                <code className="font-mono text-xs">customers</code>,{' '}
                <code className="font-mono text-xs">whatsapp_templates</code>, and campaign log tables,
                automatically sync real orders by normalized phone number, and protect customer PII with RLS.
              </p>
              <Link
                to="/setup"
                className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-accent px-4 text-xs font-bold text-copper-ink"
              >
                Open Setup Guide to Copy SQL
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* 4 Separate Tabs */}
          <div className="no-scrollbar mb-6 flex items-center gap-2 overflow-x-auto border-b border-[#2D2A2E] pb-3">
            {(
              [
                { id: 'customers', label: 'Customers', icon: Users },
                { id: 'messages', label: 'WhatsApp Messages', icon: MessageCircle },
                { id: 'campaigns', label: 'Campaigns', icon: Send },
                { id: 'templates', label: 'Message Templates', icon: Pencil },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === id
                    ? 'border-accent bg-accent text-accent-ink'
                    : 'border-[#2D2A2E] bg-[#1C1B1D] text-[#AAA4A0] hover:border-[#3F393D] hover:text-[#F5F0E8]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {loading ? (
            <TableRowsSkeleton rows={6} />
          ) : activeTab === 'customers' ? (
            <div className="space-y-5">
              {/* Customer KPI Ledger */}
              <div className="grid grid-cols-2 divide-x divide-y divide-[#2D2A2E] overflow-hidden rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] lg:grid-cols-4 lg:divide-y-0">
                <div className="p-5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#AAA4A0]">Total Customers</p>
                  <p className="mt-1.5 font-display text-3xl font-semibold text-[#F5F0E8] tabular-nums">
                    {kpis.total}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#AAA4A0]">New Customers</p>
                  <p className="mt-1.5 font-display text-3xl font-semibold text-[#E8E0D5] tabular-nums">
                    {kpis.newCount}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#AAA4A0]">Returning Customers</p>
                  <p className="mt-1.5 font-display text-3xl font-semibold text-copper tabular-nums">
                    {kpis.returningCount}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#AAA4A0]">Total Customer Orders</p>
                  <p className="mt-1.5 font-display text-3xl font-semibold text-emerald-300 tabular-nums">
                    {kpis.totalOrders}
                  </p>
                </div>
              </div>

              {/* Search & Segment Filters */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full sm:max-w-sm">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7D7672]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name or 03XXXXXXXXX..."
                    className="ring-accent min-h-[42px] w-full rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] pl-10 pr-4 text-sm text-[#F5F0E8] placeholder:text-[#7D7672] focus:outline-none"
                  />
                </div>
                <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                  {(
                    [
                      { value: 'all', label: 'All' },
                      { value: 'new', label: 'New' },
                      { value: 'returning', label: 'Returning' },
                      { value: 'recent', label: 'Ordered Recently' },
                      { value: 'inactive', label: 'Inactive 30d+' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.value}
                      type="button"
                      onClick={() => setCustomerFilter(f.value)}
                      className={`min-h-[36px] shrink-0 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        customerFilter === f.value
                          ? 'border-accent bg-accent text-accent-ink'
                          : 'border-[#2D2A2E] bg-[#1C1B1D] text-[#AAA4A0] hover:text-[#F5F0E8]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredCustomers.length === 0 ? (
                <div className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] px-6 py-12 text-center">
                  <p className="font-display text-base font-semibold text-[#F5F0E8]">
                    No customers match this filter
                  </p>
                  <p className="mt-1 text-sm text-[#7D7672]">
                    Customer profiles are created automatically when real orders include a phone number.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredCustomers.map((c) => {
                    const expanded = expandedCustomerId === c.id;
                    const history = orderHistoryMap[c.id] || [];
                    return (
                      <article
                        key={c.id}
                        className="overflow-hidden rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D]"
                      >
                        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <h3 className="font-display text-lg font-semibold text-[#F5F0E8]">
                                {c.full_name || 'Guest Customer'}
                              </h3>
                              <span className="font-mono text-xs text-copper tabular-nums">
                                {c.phone_display}
                              </span>
                              <span className="text-xs text-[#7D7672]">
                                {c.total_orders >= 2 ? 'Returning' : 'New'} · {c.total_orders} order
                                {c.total_orders === 1 ? '' : 's'}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-[#AAA4A0]">
                              Spent <strong className="text-[#F5F0E8] tabular-nums">{formatPKR(c.total_spent)}</strong>
                              {' · '}Last order{' '}
                              <span className="tabular-nums">{formatOrderDateTime(c.last_order_at)}</span>
                              {c.last_order_summary ? ` · ${c.last_order_summary}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleToggleConsent(c)}
                              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                c.marketing_opt_in
                                  ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
                                  : 'border-[#3F393D] bg-[#242225] text-[#AAA4A0] hover:text-[#F5F0E8]'
                              }`}
                            >
                              {c.marketing_opt_in ? (
                                <>
                                  <UserCheck className="h-3.5 w-3.5" />
                                  Opted In
                                </>
                              ) : (
                                'No Marketing Consent'
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setSelectedIds(new Set([c.id]));
                                setIsTransactionalSend(true);
                                setActiveTab('messages');
                              }}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-copper-soft bg-copper-soft px-3 text-xs font-semibold text-copper whitespace-nowrap"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              WhatsApp
                            </button>

                            <button
                              type="button"
                              onClick={() => void toggleExpandCustomer(c)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#2D2A2E] bg-[#242225] px-3 text-xs font-medium text-[#F5F0E8]"
                            >
                              History
                              {expanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="border-t border-[#2D2A2E] bg-[#161517] px-4 py-3.5 text-xs">
                            <p className="mb-2 text-[#7D7672]">
                              First order: <span className="tabular-nums text-[#AAA4A0]">{formatOrderDateTime(c.first_order_at)}</span>
                            </p>
                            {loadingHistoryId === c.id ? (
                              <p className="text-[#7D7672]">Loading order history...</p>
                            ) : history.length === 0 ? (
                              <p className="text-[#7D7672]">No matching orders found.</p>
                            ) : (
                              <ul className="divide-y divide-[#2D2A2E]">
                                {history.map((o) => (
                                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                                    <div>
                                      <span className="font-mono font-bold text-[#F5F0E8]">
                                        {o.order_number}
                                      </span>
                                      <span className="ml-2 text-[#7D7672] tabular-nums">
                                        {formatOrderDateTime(o.created_at)}
                                      </span>
                                      <p className="text-[#AAA4A0]">
                                        {(o.order_items || [])
                                          .map((i) => `${i.quantity}x ${i.item_name_snapshot}`)
                                          .join(', ')}
                                      </p>
                                    </div>
                                    <span className="font-mono font-semibold text-copper tabular-nums">
                                      {formatPKR(o.total_amount)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeTab === 'messages' ? (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Composer Column */}
              <div className="space-y-5 lg:col-span-7">
                <div className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-5">
                  <div className="flex items-start gap-2.5 rounded-xl border border-copper-soft bg-copper-soft p-3 text-xs leading-relaxed text-[#F5F0E8]">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-copper" />
                    <span>
                      <strong>Click-to-Chat Mode (Personal WhatsApp Number):</strong> Prepares prefilled{' '}
                      <code className="font-mono">wa.me</code> links so you review and press Send yourself.
                      We track whether each link was <em>Opened in WhatsApp</em>—never fake delivery or read receipts.
                    </span>
                  </div>

                  <div className="mt-4 space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-[#E8E0D5]">
                          Campaign / Batch Name
                        </label>
                        <input
                          type="text"
                          value={campaignName}
                          onChange={(e) => setCampaignName(e.target.value)}
                          placeholder="e.g. Weekend BBQ Offer"
                          className="ring-accent mt-1.5 min-h-[42px] w-full rounded-xl border border-[#2D2A2E] bg-[#111112] px-3.5 text-sm text-[#F5F0E8] placeholder:text-[#7D7672] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#E8E0D5]">
                          Load Template
                        </label>
                        <select
                          value={selectedTemplateId}
                          onChange={(e) => handleSelectTemplate(e.target.value)}
                          className="ring-accent mt-1.5 min-h-[42px] w-full rounded-xl border border-[#2D2A2E] bg-[#111112] px-3 text-sm text-[#F5F0E8] focus:outline-none"
                        >
                          <option value="">Custom message</option>
                          {templates.map((tpl) => (
                            <option key={tpl.id} value={tpl.id}>
                              {tpl.title} ({tpl.is_transactional ? 'Transactional' : 'Promo'})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#AAA4A0]">
                      <input
                        type="checkbox"
                        checked={isTransactionalSend}
                        onChange={(e) => {
                          setIsTransactionalSend(e.target.checked);
                          setSelectedIds(new Set());
                        }}
                        className="mt-0.5 h-4 w-4 rounded border-[#3F393D] accent-[var(--accent)]"
                      />
                      <span>
                        Order-related / transactional thank-you only (allows messaging customers without promotional opt-in). Unchecked restricts list strictly to opted-in customers.
                      </span>
                    </label>

                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-medium text-[#E8E0D5]">Message Text</label>
                        <div className="flex flex-wrap gap-1.5">
                          {VARIABLES.map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => setMessageBody((prev) => `${prev}${prev ? ' ' : ''}${v}`)}
                              className="rounded-md border border-[#2D2A2E] bg-[#111112] px-2 py-0.5 font-mono text-[10px] text-copper hover:border-accent-soft"
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                      </div>
                      <textarea
                        rows={4}
                        value={messageBody}
                        onChange={(e) => setMessageBody(e.target.value)}
                        className="ring-accent mt-1.5 w-full rounded-xl border border-[#2D2A2E] bg-[#111112] px-3.5 py-2.5 text-sm text-[#F5F0E8] focus:outline-none"
                      />
                    </div>

                    <div className="rounded-xl border border-[#2D2A2E] bg-[#111112] p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7D7672]">
                        Message Preview
                      </p>
                      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#E8E0D5]">
                        {previewText}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Active Click-to-Chat Queue */}
                {activeQueue && (
                  <div className="rounded-2xl border border-accent-soft bg-[#1C1B1D] p-5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-lg font-semibold text-[#F5F0E8]">
                          Send Queue: {activeQueue.campaign.name}
                        </h3>
                        <p className="text-xs text-[#AAA4A0] tabular-nums">
                          {activeQueue.campaign.opened_count} / {activeQueue.recipients.length} opened in WhatsApp
                        </p>
                      </div>
                    </div>

                    <ul className="mt-4 divide-y divide-[#2D2A2E]">
                      {activeQueue.recipients.map((rec) => {
                        const cust = customerMap.get(rec.customer_id);
                        const opened = rec.status === 'opened_in_whatsapp';
                        return (
                          <li
                            key={rec.id}
                            className="flex flex-wrap items-center justify-between gap-3 py-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#F5F0E8]">
                                {cust?.full_name || 'Guest Customer'} ·{' '}
                                <span className="font-mono text-xs text-[#AAA4A0]">
                                  {rec.phone_normalized}
                                </span>
                              </p>
                              <p
                                className={`text-xs ${
                                  opened
                                    ? 'text-emerald-300'
                                    : rec.status === 'failed'
                                      ? 'text-rose-300'
                                      : 'text-[#7D7672]'
                                }`}
                              >
                                {opened
                                  ? 'Opened in WhatsApp (press Send in WhatsApp)'
                                  : rec.status === 'failed'
                                    ? rec.error_message || 'Invalid number'
                                    : 'Ready to open'}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={rec.status === 'failed'}
                              onClick={() => void handleOpenWhatsAppLink(activeQueue.campaign.id, rec)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-copper-ink disabled:opacity-40 whitespace-nowrap"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              {opened ? 'Open Again' : 'Open WhatsApp'}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>

              {/* Recipient Selection Column */}
              <div className="lg:col-span-5">
                <div className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-[#F5F0E8]">
                        Eligible Recipients ({eligibleMessageCustomers.length})
                      </h3>
                      <p className="text-[11px] text-[#7D7672]">
                        {isTransactionalSend
                          ? 'Transactional: all valid phone numbers'
                          : `Promotional: opted-in only (${kpis.optedIn} total)`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleSelectAllEligible}
                      className="text-xs font-semibold text-copper hover:underline whitespace-nowrap"
                    >
                      {selectedIds.size === eligibleMessageCustomers.length &&
                      eligibleMessageCustomers.length > 0
                        ? 'Clear All'
                        : 'Select All'}
                    </button>
                  </div>

                  {eligibleMessageCustomers.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-dashed border-[#2D2A2E] p-6 text-center text-xs text-[#7D7672]">
                      {isTransactionalSend
                        ? 'No customers with valid Pakistani phone numbers yet.'
                        : 'No customers have opted in to promotional WhatsApp messages yet. Customers can opt in on the checkout page.'}
                    </div>
                  ) : (
                    <ul className="kds-scroll mt-3 max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
                      {eligibleMessageCustomers.map((c) => {
                        const checked = selectedIds.has(c.id);
                        return (
                          <li key={c.id}>
                            <button
                              type="button"
                              onClick={() => toggleSelectCustomer(c.id)}
                              className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-xs transition-colors ${
                                checked
                                  ? 'border-accent bg-accent-soft text-[#F5F0E8]'
                                  : 'border-[#2D2A2E] bg-[#111112] text-[#AAA4A0] hover:border-[#3F393D]'
                              }`}
                            >
                              {checked ? (
                                <CheckSquare className="h-4 w-4 shrink-0 text-copper" />
                              ) : (
                                <Square className="h-4 w-4 shrink-0 text-[#665F5B]" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-semibold text-[#F5F0E8]">
                                  {c.full_name || 'Guest Customer'}
                                </p>
                                <p className="font-mono text-[11px] text-[#7D7672]">
                                  {c.phone_display} · {c.total_orders} orders
                                </p>
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <button
                    type="button"
                    disabled={creatingCampaign || selectedIds.size === 0}
                    onClick={() => void handlePrepareQueue()}
                    className="mt-4 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-accent-ink transition-colors disabled:opacity-40"
                  >
                    <MessageCircle className="h-4 w-4" />
                    {creatingCampaign
                      ? 'Preparing Links...'
                      : `Prepare WhatsApp Queue (${selectedIds.size})`}
                  </button>
                </div>
              </div>
            </div>
          ) : activeTab === 'campaigns' ? (
            <div className="space-y-3">
              {campaigns.length === 0 ? (
                <div className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] px-6 py-12 text-center">
                  <p className="font-display text-base font-semibold text-[#F5F0E8]">
                    No campaigns yet
                  </p>
                  <p className="mt-1 text-sm text-[#7D7672]">
                    Prepare your first message batch in the WhatsApp Messages tab.
                  </p>
                </div>
              ) : (
                campaigns.map((camp) => {
                  const expanded = expandedCampaignId === camp.id;
                  const recs = campaignRecipientsMap[camp.id] || [];
                  return (
                    <article
                      key={camp.id}
                      className="overflow-hidden rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D]"
                    >
                      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h3 className="font-display text-lg font-semibold text-[#F5F0E8]">
                              {camp.name}
                            </h3>
                            <span className="text-xs font-semibold text-copper">
                              {camp.channel === 'cloud_api' ? 'Cloud API' : 'Click-to-Chat'}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-1 text-xs text-[#AAA4A0]">
                            {camp.message_body}
                          </p>
                          <p className="mt-1 text-xs text-[#7D7672] tabular-nums">
                            {formatOrderDateTime(camp.created_at)} · Selected: {camp.total_recipients}{' '}
                            · Opened in WhatsApp: {camp.opened_count} · API Delivered:{' '}
                            {camp.channel === 'cloud_api' ? camp.delivered_count : 'N/A'} · Failed:{' '}
                            {camp.failed_count}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void toggleExpandCampaign(camp.id)}
                          className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-[#2D2A2E] bg-[#242225] px-3 text-xs font-medium text-[#F5F0E8]"
                        >
                          Recipients
                          {expanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>

                      {expanded && (
                        <div className="border-t border-[#2D2A2E] bg-[#161517] px-4 py-3 text-xs">
                          {recs.length === 0 ? (
                            <p className="text-[#7D7672]">Loading recipients...</p>
                          ) : (
                            <ul className="divide-y divide-[#2D2A2E]">
                              {recs.map((rec) => (
                                <li
                                  key={rec.id}
                                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                                >
                                  <div>
                                    <span className="font-mono text-[#F5F0E8]">
                                      {rec.phone_normalized}
                                    </span>
                                    <span className="ml-2 text-[#AAA4A0]">
                                      {rec.status.replace(/_/g, ' ')}
                                    </span>
                                  </div>
                                  {rec.status !== 'failed' && (
                                    <button
                                      type="button"
                                      onClick={() => void handleOpenWhatsAppLink(camp.id, rec)}
                                      className="inline-flex items-center gap-1 font-semibold text-copper hover:underline"
                                    >
                                      <ExternalLink className="h-3 w-3" />
                                      Open WhatsApp
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => openTemplateModal()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-bold text-copper-ink"
                >
                  <Plus className="h-4 w-4" />
                  New Template
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {templates.map((tpl) => (
                  <article
                    key={tpl.id}
                    className="flex flex-col rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-lg font-semibold text-[#F5F0E8]">
                          {tpl.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#7D7672]">
                          {TEMPLATE_CATEGORIES.find((c) => c.value === tpl.category)?.label || tpl.category}
                          {' · '}
                          <span className={tpl.is_transactional ? 'text-copper' : 'text-copper'}>
                            {tpl.is_transactional ? 'Transactional' : 'Promotional (Opt-In Only)'}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openTemplateModal(tpl)}
                          aria-label={`Edit ${tpl.title}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#AAA4A0] hover:bg-[#242225] hover:text-[#F5F0E8]"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingTpl(tpl)}
                          aria-label={`Delete ${tpl.title}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#AAA4A0] hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <p className="mt-3 flex-1 whitespace-pre-wrap text-sm leading-relaxed text-[#AAA4A0]">
                      {tpl.body}
                    </p>

                    <button
                      type="button"
                      onClick={() => {
                        handleSelectTemplate(tpl.id);
                        setActiveTab('messages');
                      }}
                      className="mt-4 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-copper-soft bg-copper-soft px-4 text-xs font-bold text-copper"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Use in Composer
                    </button>
                  </article>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Template Modal */}
      {tplModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#2D2A2E] px-6 py-4">
              <h2 className="font-display text-xl font-semibold text-[#F5F0E8]">
                {editingTpl ? 'Edit Template' : 'New WhatsApp Template'}
              </h2>
              <button
                type="button"
                onClick={() => setTplModalOpen(false)}
                className="rounded-lg p-1.5 text-[#AAA4A0] hover:bg-[#242225]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTemplate} className="space-y-4 px-6 py-5">
              <div>
                <label className="block text-sm font-medium text-[#E8E0D5]">Template Title *</label>
                <input
                  type="text"
                  required
                  value={tplTitle}
                  onChange={(e) => setTplTitle(e.target.value)}
                  className="ring-accent mt-1 min-h-[42px] w-full rounded-xl border border-[#2D2A2E] bg-[#111112] px-3.5 text-sm text-[#F5F0E8] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[#E8E0D5]">Category</label>
                <select
                  value={tplCategory}
                  onChange={(e) => setTplCategory(e.target.value as WhatsAppTemplateCategory)}
                  className="ring-accent mt-1 min-h-[42px] w-full rounded-xl border border-[#2D2A2E] bg-[#111112] px-3 text-sm text-[#F5F0E8] focus:outline-none"
                >
                  {TEMPLATE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-[#E8E0D5]">Message Body *</label>
                <textarea
                  rows={4}
                  required
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  placeholder="Use {customer_name}, {restaurant_name}, {last_order}, {order_number}"
                  className="ring-accent mt-1 w-full rounded-xl border border-[#2D2A2E] bg-[#111112] px-3.5 py-2.5 text-sm text-[#F5F0E8] placeholder:text-[#7D7672] focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[#AAA4A0]">
                <input
                  type="checkbox"
                  checked={tplTransactional}
                  onChange={(e) => setTplTransactional(e.target.checked)}
                  className="h-4 w-4 rounded border-[#3F393D] accent-[var(--accent)]"
                />
                Transactional order message (not promotional marketing)
              </label>

              <div className="flex justify-end gap-2.5 border-t border-[#2D2A2E] pt-4">
                <button
                  type="button"
                  onClick={() => setTplModalOpen(false)}
                  className="min-h-[40px] rounded-xl border border-[#3F393D] bg-[#242225] px-4 text-xs font-medium text-[#F5F0E8]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTpl}
                  className="min-h-[40px] rounded-xl bg-accent px-5 text-xs font-bold text-copper-ink disabled:opacity-50"
                >
                  {savingTpl ? 'Saving...' : 'Save Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingTpl)}
        title="Delete template?"
        description={`"${deletingTpl?.title || ''}" will be removed. Past campaigns keep their message history.`}
        confirmLabel="Delete Template"
        destructive
        onConfirm={() => void handleConfirmDeleteTemplate()}
        onCancel={() => setDeletingTpl(null)}
      />
    </StaffLayout>
  );
}
