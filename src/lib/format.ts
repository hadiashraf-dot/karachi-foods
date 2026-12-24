import type { OrderStatus } from '../types/database';

/**
 * Format any numeric value as Pakistani Rupees (PKR / Rs.).
 */
export function formatPKR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const rounded = Math.round(safe);
  return `Rs. ${rounded.toLocaleString('en-PK')}`;
}

export function formatOrderDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Karachi',
  });
}

export function formatOrderTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-PK', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Karachi',
  });
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; customerLabel: string; textClass: string; bgClass: string; borderClass: string }
> = {
  pending: {
    label: 'New',
    customerLabel: 'Order Placed',
    textClass: 'text-[#E3A982]',
    bgClass: 'bg-[#C58B68]/15',
    borderClass: 'border-[#C58B68]/35',
  },
  confirmed: {
    label: 'Confirmed',
    customerLabel: 'Order Confirmed',
    textClass: 'text-[#F5F0E8]',
    bgClass: 'bg-[#7A263A]/25',
    borderClass: 'border-[#7A263A]/50',
  },
  preparing: {
    label: 'Preparing',
    customerLabel: 'Preparing',
    textClass: 'text-[#D49C7A]',
    bgClass: 'bg-[#7A263A]/20',
    borderClass: 'border-[#C58B68]/40',
  },
  ready: {
    label: 'Ready',
    customerLabel: 'Ready',
    textClass: 'text-emerald-200',
    bgClass: 'bg-emerald-500/14',
    borderClass: 'border-emerald-500/35',
  },
  completed: {
    label: 'Completed',
    customerLabel: 'Completed',
    textClass: 'text-[#AAA4A0]',
    bgClass: 'bg-[#2C292D]',
    borderClass: 'border-[#3F393D]',
  },
  cancelled: {
    label: 'Cancelled',
    customerLabel: 'Cancelled',
    textClass: 'text-rose-200',
    bgClass: 'bg-rose-950/50',
    borderClass: 'border-rose-500/35',
  },
};

export const ORDER_TRACKING_STEPS: OrderStatus[] = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'completed',
];

export const DEFAULT_RESTAURANT_SLUG =
  (import.meta.env.VITE_RESTAURANT_SLUG as string | undefined)?.trim() || 'karachi-foods';

/**
 * Returns the deployed base URL used in generated QR codes and share links.
 * Prefers VITE_APP_URL so QR codes never accidentally embed localhost in production.
 */
export function getPublicAppOrigin(): string {
  const configured = (import.meta.env.VITE_APP_URL as string | undefined)?.trim();
  if (configured) {
    const cleaned = configured.replace(/^['"]+|['"]+$/g, '').trim().replace(/\/+$/, '');
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      return cleaned.replace(/\/menu(?:\/.*)?$/i, '').replace(/\/+$/, '');
    }
    return cleaned;
  }
  return window.location.origin.replace(/\/+$/, '');
}

export function isLocalhostOrigin(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(url);
}

export function buildTableMenuUrl(tableCode: string, slug: string = DEFAULT_RESTAURANT_SLUG): string {
  const origin = getPublicAppOrigin();
  return `${origin}/menu/${encodeURIComponent(slug)}?table=${encodeURIComponent(tableCode)}`;
}

export function buildTrackingUrl(code: string): string {
  const origin = getPublicAppOrigin();
  return `${origin}/track?code=${encodeURIComponent(code)}`;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}
