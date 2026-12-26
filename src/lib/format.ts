import type { OrderStatus, PaymentMethod, PaymentStatus } from '../types/database';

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
    textClass: 'text-[#8A5A10]',
    bgClass: 'bg-[#FEF7E6]',
    borderClass: 'border-[#F3DFB1]',
  },
  confirmed: {
    label: 'Confirmed',
    customerLabel: 'Order Confirmed',
    textClass: 'text-[#244B32]',
    bgClass: 'bg-[#F3F8F1]',
    borderClass: 'border-[#D5E6D2]',
  },
  preparing: {
    label: 'Preparing',
    customerLabel: 'Preparing',
    textClass: 'text-[#1F5368]',
    bgClass: 'bg-[#EEF6F9]',
    borderClass: 'border-[#CCE2EC]',
  },
  ready: {
    label: 'Ready',
    customerLabel: 'Ready',
    textClass: 'text-[#244B32]',
    bgClass: 'bg-[#E6F4E7]',
    borderClass: 'border-[#B8DCB9]',
  },
  completed: {
    label: 'Completed',
    customerLabel: 'Completed',
    textClass: 'text-[#4B534B]',
    bgClass: 'bg-[#F3F5F3]',
    borderClass: 'border-[#E0E6DF]',
  },
  cancelled: {
    label: 'Cancelled',
    customerLabel: 'Cancelled',
    textClass: 'text-[#9F2B2B]',
    bgClass: 'bg-[#FDF1F1]',
    borderClass: 'border-[#F3CACA]',
  },
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash / Pay at Restaurant',
  easypaisa: 'Easypaisa',
  bank_transfer: 'Bank Transfer',
};

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; textClass: string; bgClass: string; borderClass: string }
> = {
  unpaid: {
    label: 'Unpaid',
    textClass: 'text-[#5A625A]',
    bgClass: 'bg-[#F4F6F4]',
    borderClass: 'border-[#E2E8E1]',
  },
  pending_verification: {
    label: 'Pending Verification',
    textClass: 'text-[#8A5A10]',
    bgClass: 'bg-[#FEF7E6]',
    borderClass: 'border-[#F3DFB1]',
  },
  paid: {
    label: 'Paid (Verified)',
    textClass: 'text-[#244B32]',
    bgClass: 'bg-[#E6F4E7]',
    borderClass: 'border-[#B8DCB9]',
  },
  rejected: {
    label: 'Rejected',
    textClass: 'text-[#9F2B2B]',
    bgClass: 'bg-[#FDF1F1]',
    borderClass: 'border-[#F3CACA]',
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
