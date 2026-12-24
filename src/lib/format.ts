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
    textClass: 'text-amber-300',
    bgClass: 'bg-amber-500/12',
    borderClass: 'border-amber-500/30',
  },
  confirmed: {
    label: 'Confirmed',
    customerLabel: 'Order Confirmed',
    textClass: 'text-sky-300',
    bgClass: 'bg-sky-500/12',
    borderClass: 'border-sky-500/30',
  },
  preparing: {
    label: 'Preparing',
    customerLabel: 'Preparing',
    textClass: 'text-accent',
    bgClass: 'bg-accent-soft',
    borderClass: 'border-accent-soft',
  },
  ready: {
    label: 'Ready',
    customerLabel: 'Ready',
    textClass: 'text-emerald-300',
    bgClass: 'bg-emerald-500/12',
    borderClass: 'border-emerald-500/30',
  },
  completed: {
    label: 'Completed',
    customerLabel: 'Completed',
    textClass: 'text-zinc-300',
    bgClass: 'bg-zinc-500/12',
    borderClass: 'border-zinc-500/30',
  },
  cancelled: {
    label: 'Cancelled',
    customerLabel: 'Cancelled',
    textClass: 'text-rose-300',
    bgClass: 'bg-rose-500/12',
    borderClass: 'border-rose-500/30',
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
