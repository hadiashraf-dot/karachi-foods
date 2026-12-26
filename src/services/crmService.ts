import { requireSupabase } from './supabase';
import type {
  CampaignRecipientStatus,
  CustomerRecord,
  MarketingCampaign,
  MarketingCampaignRecipient,
  StaffOrder,
  WhatsAppTemplate,
  WhatsAppTemplateCategory,
} from '../types/database';

function isMissingRelationError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(error.message || '')
  );
}

/**
 * Normalize Pakistani mobile numbers to canonical 03XXXXXXXXX (11 digits)
 * so CRM deduplication remains 100% compatible with existing customer rows.
 */
export function normalizePkPhoneForCrm(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return null;
  if (digits.length === 14 && digits.startsWith('00923')) {
    digits = `0${digits.slice(4)}`;
  } else if (digits.length === 12 && digits.startsWith('923')) {
    digits = `0${digits.slice(2)}`;
  } else if (digits.length === 10 && digits.startsWith('3')) {
    digits = `0${digits}`;
  }
  return digits.length >= 10 ? digits : null;
}

/**
 * Format Pakistani mobile number in international E.164 format (+923XXXXXXXXX).
 */
export function formatPkPhoneE164(raw: string | null | undefined): string {
  const norm = normalizePkPhoneForCrm(raw);
  if (!norm) return (raw || '').trim();
  if (norm.startsWith('03') && norm.length === 11) {
    return `+92${norm.slice(1)}`;
  }
  if (norm.startsWith('92') && norm.length >= 11) {
    return `+${norm}`;
  }
  return norm.startsWith('+') ? norm : `+${norm}`;
}

/**
 * Convert Pakistani phone number to international E.164 digits (without '+') for wa.me links.
 */
export function toWhatsAppNumber(raw: string | null | undefined): string | null {
  const norm = normalizePkPhoneForCrm(raw);
  if (!norm) return null;
  if (norm.startsWith('03') && norm.length === 11) {
    return `92${norm.slice(1)}`;
  }
  if (norm.startsWith('92') && norm.length >= 11) {
    return norm;
  }
  return null;
}

/**
 * Build a WhatsApp click-to-chat URL with prefilled encoded message.
 * Note: Clicking opens WhatsApp for manual review & send; it does NOT send automatically.
 */
export function buildWhatsAppClickToChatUrl(phone: string, message: string): string | null {
  const waNum = toWhatsAppNumber(phone);
  if (!waNum) return null;
  return `https://wa.me/${waNum}?text=${encodeURIComponent(message)}`;
}

/**
 * Interpolate supported dynamic template variables safely.
 */
export function renderWhatsAppMessage(
  templateBody: string,
  vars: {
    customerName?: string | null;
    restaurantName: string;
    lastOrder?: string | null;
    orderNumber?: string | null;
  }
): string {
  const safeName = (vars.customerName || '').trim() || 'Valued Guest';
  const safeOrder = (vars.lastOrder || '').trim() || 'your meal';
  const safeOrderNo = (vars.orderNumber || '').trim() || 'recent order';
  return templateBody
    .replace(/\{customer_name\}/gi, safeName)
    .replace(/\{restaurant_name\}/gi, vars.restaurantName)
    .replace(/\{last_order\}/gi, safeOrder)
    .replace(/\{order_number\}/gi, safeOrderNo);
}

export async function fetchCrmCustomers(restaurantId: string): Promise<{
  supported: boolean;
  customers: CustomerRecord[];
}> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('customers')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('last_order_at', { ascending: false })
    .limit(500);

  if (error) {
    if (isMissingRelationError(error)) {
      return { supported: false, customers: [] };
    }
    throw new Error(error.message);
  }

  return {
    supported: true,
    customers: ((data || []) as Array<Record<string, unknown>>).map((row) => ({
      ...(row as unknown as CustomerRecord),
      phone_e164:
        typeof row.phone_e164 === 'string' && row.phone_e164
          ? row.phone_e164
          : formatPkPhoneE164(String(row.phone_normalized || '')),
      total_orders: Number(row.total_orders) || 0,
      total_spent: Number(row.total_spent) || 0,
    })),
  };
}

export async function updateCustomerConsent(
  customerId: string,
  optIn: boolean
): Promise<CustomerRecord> {
  const sb = requireSupabase();
  const patch = optIn
    ? {
        marketing_opt_in: true,
        marketing_opt_in_at: new Date().toISOString(),
        marketing_opt_out_at: null,
        updated_at: new Date().toISOString(),
      }
    : {
        marketing_opt_in: false,
        marketing_opt_out_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

  const { data, error } = await sb
    .from('customers')
    .update(patch)
    .eq('id', customerId)
    .select()
    .single();

  if (error) throw new Error(error.message);
  return {
    ...(data as CustomerRecord),
    phone_e164: formatPkPhoneE164((data as CustomerRecord).phone_normalized),
    total_orders: Number((data as CustomerRecord).total_orders) || 0,
    total_spent: Number((data as CustomerRecord).total_spent) || 0,
  };
}

export async function fetchCustomerOrderHistory(
  restaurantId: string,
  phoneNormalized: string
): Promise<StaffOrder[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('orders')
    .select('*, order_items(*)')
    .eq('restaurant_id', restaurantId)
    .not('customer_phone', 'is', null)
    .order('created_at', { ascending: false })
    .limit(300);

  if (error) throw new Error(error.message);

  return ((data || []) as StaffOrder[])
    .filter((o) => normalizePkPhoneForCrm(o.customer_phone) === phoneNormalized)
    .map((order) => ({
      ...order,
      subtotal: Number(order.subtotal) || 0,
      tax_amount: Number(order.tax_amount) || 0,
      service_charge_amount: Number(order.service_charge_amount) || 0,
      total_amount: Number(order.total_amount) || 0,
      order_items: (order.order_items || []).map((item) => ({
        ...item,
        unit_price_snapshot: Number(item.unit_price_snapshot) || 0,
        options_price_delta: Number(item.options_price_delta) || 0,
        line_total: Number(item.line_total) || 0,
      })),
    }));
}

export async function fetchWhatsAppTemplates(restaurantId: string): Promise<{
  supported: boolean;
  templates: WhatsAppTemplate[];
}> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('whatsapp_templates')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: true });

  if (error) {
    if (isMissingRelationError(error)) {
      return { supported: false, templates: [] };
    }
    throw new Error(error.message);
  }

  return { supported: true, templates: (data || []) as WhatsAppTemplate[] };
}

export async function saveWhatsAppTemplate(
  payload: {
    restaurant_id: string;
    title: string;
    category: WhatsAppTemplateCategory;
    body: string;
    is_transactional: boolean;
  },
  existingId?: string
): Promise<WhatsAppTemplate> {
  const sb = requireSupabase();
  const query = existingId
    ? sb
        .from('whatsapp_templates')
        .update({ ...payload, updated_at: new Date().toISOString() })
        .eq('id', existingId)
        .select()
        .single()
    : sb.from('whatsapp_templates').insert(payload).select().single();

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as WhatsAppTemplate;
}

export async function deleteWhatsAppTemplate(id: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('whatsapp_templates').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function fetchMarketingCampaigns(restaurantId: string): Promise<{
  supported: boolean;
  campaigns: MarketingCampaign[];
}> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('marketing_campaigns')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    if (isMissingRelationError(error)) {
      return { supported: false, campaigns: [] };
    }
    throw new Error(error.message);
  }

  return { supported: true, campaigns: (data || []) as MarketingCampaign[] };
}

export async function fetchCampaignRecipients(
  campaignId: string
): Promise<MarketingCampaignRecipient[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('marketing_campaign_recipients')
    .select('*')
    .eq('campaign_id', campaignId)
    .order('created_at', { ascending: true });

  if (error) throw new Error(error.message);
  return (data || []) as MarketingCampaignRecipient[];
}

export async function createClickToChatCampaign(input: {
  restaurantId: string;
  createdBy: string;
  name: string;
  messageBody: string;
  templateId?: string | null;
  restaurantName: string;
  recipients: CustomerRecord[];
}): Promise<{
  campaign: MarketingCampaign;
  recipients: MarketingCampaignRecipient[];
}> {
  const sb = requireSupabase();

  const { data: campaignData, error: cErr } = await sb
    .from('marketing_campaigns')
    .insert({
      restaurant_id: input.restaurantId,
      name: input.name.trim(),
      channel: 'click_to_chat',
      message_body: input.messageBody.trim(),
      template_id: input.templateId || null,
      total_recipients: input.recipients.length,
      opened_count: 0,
      submitted_count: 0,
      delivered_count: 0,
      failed_count: 0,
      created_by: input.createdBy,
    })
    .select()
    .single();

  if (cErr) throw new Error(cErr.message);
  const campaign = campaignData as MarketingCampaign;

  const recipientRows = input.recipients.map((c) => {
    const rendered = renderWhatsAppMessage(input.messageBody, {
      customerName: c.full_name,
      restaurantName: input.restaurantName,
      lastOrder: c.last_order_summary,
      orderNumber: c.last_order_number,
    });
    const validNumber = Boolean(toWhatsAppNumber(c.phone_normalized));
    return {
      campaign_id: campaign.id,
      restaurant_id: input.restaurantId,
      customer_id: c.id,
      phone_normalized: c.phone_normalized,
      rendered_message: rendered,
      status: (validNumber ? 'queued' : 'failed') as CampaignRecipientStatus,
      error_message: validNumber ? null : 'Invalid Pakistani mobile number for WhatsApp.',
    };
  });

  const { data: recData, error: rErr } = await sb
    .from('marketing_campaign_recipients')
    .insert(recipientRows)
    .select();

  if (rErr) throw new Error(rErr.message);

  const failedCount = recipientRows.filter((r) => r.status === 'failed').length;
  if (failedCount > 0) {
    await sb
      .from('marketing_campaigns')
      .update({ failed_count: failedCount })
      .eq('id', campaign.id);
    campaign.failed_count = failedCount;
  }

  return {
    campaign,
    recipients: (recData || []) as MarketingCampaignRecipient[],
  };
}

export async function markRecipientOpenedInWhatsApp(
  campaignId: string,
  recipientId: string
): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb
    .from('marketing_campaign_recipients')
    .update({
      status: 'opened_in_whatsapp',
      opened_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', recipientId);

  if (error) throw new Error(error.message);
  await syncCampaignCounts(campaignId);
}

/**
 * Updates a campaign recipient's manual workflow status (opened_in_whatsapp,
 * manually_confirmed, skipped, or queued). Safely falls back to local queue
 * metadata if the optional 20261226_free_whatsapp_manual_statuses.sql migration
 * has not been applied to the existing database yet.
 */
export async function updateCampaignRecipientManualStatus(
  campaignId: string,
  recipientId: string,
  status: 'queued' | 'opened_in_whatsapp' | 'manually_confirmed' | 'skipped'
): Promise<{ persistedToDb: boolean }> {
  const sb = requireSupabase();
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status, updated_at: now };
  if (status === 'opened_in_whatsapp') patch.opened_at = now;
  if (status === 'manually_confirmed') patch.confirmed_at = now;
  if (status === 'skipped') patch.skipped_at = now;

  const { error } = await sb
    .from('marketing_campaign_recipients')
    .update(patch)
    .eq('id', recipientId);

  if (error) {
    // If column/constraint migration isn't applied yet, retry with minimal patch or return local-only signal
    const isConstraintOrColumnError =
      error.code === '23514' ||
      error.code === '42703' ||
      error.code === 'PGRST204' ||
      /check constraint|column .* does not exist/i.test(error.message || '');

    if (isConstraintOrColumnError) {
      if (status === 'manually_confirmed') {
        const retry = await sb
          .from('marketing_campaign_recipients')
          .update({ status: 'opened_in_whatsapp', updated_at: now })
          .eq('id', recipientId);
        if (!retry.error) {
          await syncCampaignCounts(campaignId);
        }
      }
      return { persistedToDb: false };
    }
    throw new Error(error.message);
  }

  await syncCampaignCounts(campaignId);
  return { persistedToDb: true };
}

export async function setCampaignPaused(
  campaignId: string,
  isPaused: boolean
): Promise<boolean> {
  const sb = requireSupabase();
  const { error } = await sb
    .from('marketing_campaigns')
    .update({ is_paused: isPaused })
    .eq('id', campaignId);

  if (error) {
    if (error.code === '42703' || error.code === 'PGRST204') {
      return false;
    }
    throw new Error(error.message);
  }
  return true;
}

async function syncCampaignCounts(campaignId: string): Promise<void> {
  const sb = requireSupabase();
  const { data } = await sb
    .from('marketing_campaign_recipients')
    .select('status')
    .eq('campaign_id', campaignId);

  const rows = (data || []) as Array<{ status: string }>;
  const openedCount = rows.filter(
    (r) => r.status === 'opened_in_whatsapp' || r.status === 'manually_confirmed'
  ).length;
  const confirmedCount = rows.filter((r) => r.status === 'manually_confirmed').length;
  const skippedCount = rows.filter((r) => r.status === 'skipped').length;
  const failedCount = rows.filter((r) => r.status === 'failed').length;

  // Update core columns that always exist
  await sb
    .from('marketing_campaigns')
    .update({ opened_count: openedCount, failed_count: failedCount })
    .eq('id', campaignId);

  // Best-effort update of optional columns added by 20261226_free_whatsapp_manual_statuses.sql
  await sb
    .from('marketing_campaigns')
    .update({ confirmed_count: confirmedCount, skipped_count: skippedCount })
    .eq('id', campaignId);
}

const LOCAL_QUEUE_KEY = 'kf_wa_manual_queue_state';

export function saveLocalQueueState(
  campaignId: string,
  state: {
    statuses: Record<string, CampaignRecipientStatus>;
    paused: boolean;
    currentIndex: number;
  }
): void {
  try {
    const raw = window.localStorage.getItem(LOCAL_QUEUE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    parsed[campaignId] = state;
    window.localStorage.setItem(LOCAL_QUEUE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalQueueState(campaignId: string): {
  statuses: Record<string, CampaignRecipientStatus>;
  paused: boolean;
  currentIndex: number;
} | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_QUEUE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<
      string,
      { statuses: Record<string, CampaignRecipientStatus>; paused: boolean; currentIndex: number }
    >;
    return parsed[campaignId] || null;
  } catch {
    return null;
  }
}

