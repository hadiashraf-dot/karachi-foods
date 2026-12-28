import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchPublicSettings } from '../services/menuService';
import { isSupabaseConfigured } from '../services/supabase';
import { sanitizeImageUrl } from '../lib/validation';
import { DEFAULT_RESTAURANT_SLUG } from '../lib/format';
import type { RestaurantSettings } from '../types/database';

export const DEFAULT_ACCENT_COLOR = '#548B55';
export const DEFAULT_RESTAURANT_NAME = 'Karachi Foods';

export function getBrandInitial(name: string | null | undefined): string {
  const trimmed = (name || '').trim();
  const source = trimmed || DEFAULT_RESTAURANT_NAME;
  return source.slice(0, 1).toUpperCase();
}

export const ACCENT_PRESETS: Array<{ label: string; value: string }> = [
  { label: 'Fresh Leaf Green', value: '#548B55' },
  { label: 'Forest Green', value: '#244B32' },
  { label: 'Garden Herb', value: '#4A7C59' },
  { label: 'Deep Basil', value: '#346747' },
  { label: 'Sage Pine', value: '#5E8068' },
  { label: 'Olive Grove', value: '#607D3B' },
];

// Map any legacy default dark/gold/burgundy value stored in DB to the fresh natural green theme
const RETIRED_THEME_DEFAULTS = new Set([
  '#D4A24C',
  '#79523D',
  '#7A263A',
  '#8E2B42',
  '#C58B68',
  '#6E1F2A',
  '#5B2B46',
]);

export interface BrandingState {
  restaurantName: string;
  tagline: string;
  logoUrl: string | null;
  accentColor: string;
  address: string;
  phone: string;
  description: string;
  openingHours: string;
  currency: 'PKR';
  taxPercent: number;
  serviceChargePercent: number;
  isAcceptingOrders: boolean;
  dineInEnabled: boolean;
  takeawayEnabled: boolean;
  requireTablePin: boolean;
  googleReviewUrl: string | null;
  easypaisaAccountTitle: string;
  easypaisaAccountNumber: string;
  bankName: string;
  bankAccountTitle: string;
  bankAccountNumber: string;
  bankIban: string;
  paymentInstructions: string;
  onlinePaymentsEnabled: boolean;
  reviewsEnabled: boolean;
  waiterCallsEnabled: boolean;
  marketingConsentLabel: string;
  whatsappCloudEnabled: boolean;
}

const DEFAULT_BRANDING: BrandingState = {
  restaurantName: DEFAULT_RESTAURANT_NAME,
  tagline: 'Fresh charcoal BBQ, karahi, and traditional Pakistani cuisine.',
  logoUrl: null,
  accentColor: DEFAULT_ACCENT_COLOR,
  address: 'Karachi, Pakistan',
  phone: '',
  description: '',
  openingHours: '12:00 PM – 12:00 AM',
  currency: 'PKR',
  taxPercent: 0,
  serviceChargePercent: 0,
  isAcceptingOrders: true,
  dineInEnabled: true,
  takeawayEnabled: true,
  requireTablePin: false,
  googleReviewUrl: null,
  easypaisaAccountTitle: '',
  easypaisaAccountNumber: '',
  bankName: '',
  bankAccountTitle: '',
  bankAccountNumber: '',
  bankIban: '',
  paymentInstructions:
    'After completing your transfer, enter the transaction/reference ID and upload a receipt screenshot. Our team will verify and confirm your payment shortly.',
  onlinePaymentsEnabled: true,
  reviewsEnabled: true,
  waiterCallsEnabled: true,
  marketingConsentLabel:
    'Yes, I agree to receive occasional offers, new menu updates, and greetings on WhatsApp. You can opt out anytime.',
  whatsappCloudEnabled: false,
};

interface BrandingContextValue {
  branding: BrandingState;
  settings: RestaurantSettings | null;
  loading: boolean;
  refreshBranding: () => Promise<void>;
  applySettings: (next: RestaurantSettings) => void;
}

const BrandingContext = createContext<BrandingContextValue | null>(null);

export function normalizeHexColor(value: string | null | undefined): string {
  if (!value) return DEFAULT_ACCENT_COLOR;
  const trimmed = value.trim().toUpperCase();
  if (RETIRED_THEME_DEFAULTS.has(trimmed)) return DEFAULT_ACCENT_COLOR;
  if (/^#[0-9A-F]{6}$/.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_ACCENT_COLOR;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function darkenHex(hex: string, amount = 0.14): string {
  const { r, g, b } = hexToRgb(hex);
  const mix = (c: number) => Math.max(0, Math.round(c * (1 - amount)));
  const toHex = (c: number) => c.toString(16).padStart(2, '0');
  return `#${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`.toUpperCase();
}

function contrastInk(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#252A25' : '#FFFFFF';
}

function sanitizeSafeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function settingsToBranding(s: RestaurantSettings): BrandingState {
  const name = (s.restaurant_name || '').trim() || DEFAULT_BRANDING.restaurantName;
  const rawTagline = (s.tagline || '').trim();
  const fallbackTagline = (s.description || '').trim().slice(0, 120) || DEFAULT_BRANDING.tagline;
  return {
    restaurantName: name,
    tagline: rawTagline || fallbackTagline,
    logoUrl: sanitizeImageUrl(s.logo_url),
    accentColor: normalizeHexColor(s.accent_color),
    address: (s.address || '').trim(),
    phone: (s.phone || '').trim(),
    description: (s.description || '').trim(),
    openingHours: (s.opening_hours || '').trim(),
    currency: s.currency || 'PKR',
    taxPercent: Number(s.tax_percent) || 0,
    serviceChargePercent: Number(s.service_charge_percent) || 0,
    isAcceptingOrders: s.is_accepting_orders !== false,
    dineInEnabled: s.dine_in_enabled !== false,
    takeawayEnabled: s.takeaway_enabled !== false,
    requireTablePin: Boolean(s.require_table_pin),
    googleReviewUrl: sanitizeSafeExternalUrl(s.google_review_url),
    easypaisaAccountTitle: (s.easypaisa_account_title || '').trim(),
    easypaisaAccountNumber: (s.easypaisa_account_number || '').trim(),
    bankName: (s.bank_name || '').trim(),
    bankAccountTitle: (s.bank_account_title || '').trim(),
    bankAccountNumber: (s.bank_account_number || '').trim(),
    bankIban: (s.bank_iban || '').trim(),
    paymentInstructions: (s.payment_instructions || '').trim() || DEFAULT_BRANDING.paymentInstructions,
    onlinePaymentsEnabled: s.online_payments_enabled !== false,
    reviewsEnabled: s.reviews_enabled !== false,
    waiterCallsEnabled: s.waiter_calls_enabled !== false,
    marketingConsentLabel:
      (s.marketing_consent_label || '').trim() || DEFAULT_BRANDING.marketingConsentLabel,
    whatsappCloudEnabled: Boolean(s.whatsapp_cloud_enabled),
  };
}

function applyDocumentBranding(b: BrandingState) {
  const root = document.documentElement;
  const accent = normalizeHexColor(b.accentColor);
  const { r, g, b: blue } = hexToRgb(accent);
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-hover', darkenHex(accent, 0.14));
  root.style.setProperty('--accent-dark', '#244B32');
  root.style.setProperty('--accent-rgb', `${r}, ${g}, ${blue}`);
  root.style.setProperty('--accent-ink', contrastInk(accent));

  document.title = b.restaurantName;

  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc && b.tagline) {
    metaDesc.setAttribute('content', `${b.restaurantName} — ${b.tagline}`);
  }

  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle) {
    ogTitle.setAttribute('content', b.restaurantName);
  }

  const ogDesc = document.querySelector('meta[property="og:description"]');
  if (ogDesc && b.tagline) {
    ogDesc.setAttribute('content', `${b.restaurantName} — ${b.tagline}`);
  }

  if (b.logoUrl) {
    let iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!iconLink) {
      iconLink = document.createElement('link');
      iconLink.rel = 'icon';
      document.head.appendChild(iconLink);
    }
    iconLink.href = b.logoUrl;
  }
}

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<RestaurantSettings | null>(null);
  const [branding, setBranding] = useState<BrandingState>(DEFAULT_BRANDING);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);

  const applySettings = useCallback((next: RestaurantSettings) => {
    setSettings(next);
    const derived = settingsToBranding(next);
    setBranding(derived);
    applyDocumentBranding(derived);
  }, []);

  const refreshBranding = useCallback(async () => {
    if (!isSupabaseConfigured) {
      applyDocumentBranding(DEFAULT_BRANDING);
      setLoading(false);
      return;
    }
    try {
      const fresh = await fetchPublicSettings(DEFAULT_RESTAURANT_SLUG);
      applySettings(fresh);
    } catch {
      applyDocumentBranding(DEFAULT_BRANDING);
    } finally {
      setLoading(false);
    }
  }, [applySettings]);

  useEffect(() => {
    void refreshBranding();
  }, [refreshBranding]);

  const value = useMemo<BrandingContextValue>(
    () => ({
      branding,
      settings,
      loading,
      refreshBranding,
      applySettings,
    }),
    [branding, settings, loading, refreshBranding, applySettings]
  );

  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

export function useBranding(): BrandingContextValue {
  const ctx = useContext(BrandingContext);
  if (!ctx) {
    throw new Error('useBranding must be used within BrandingProvider');
  }
  return ctx;
}
