import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchPublicSettings } from '../services/menuService';
import { isSupabaseConfigured } from '../services/supabase';
import { sanitizeImageUrl } from '../lib/validation';
import { DEFAULT_RESTAURANT_SLUG } from '../lib/format';
import type { RestaurantSettings } from '../types/database';

export const DEFAULT_ACCENT_COLOR = '#7A263A';

export const ACCENT_PRESETS: Array<{ label: string; value: string }> = [
  { label: 'Midnight Burgundy', value: '#7A263A' },
  { label: 'Claret Wine', value: '#8E2B42' },
  { label: 'Muted Copper', value: '#C58B68' },
  { label: 'Deep Plum', value: '#5B2B46' },
  { label: 'Oxblood', value: '#6E1F2A' },
  { label: 'Slate Pine', value: '#2F5249' },
];

// Map any legacy default gold/brown value stored in DB to Midnight Luxury burgundy
const RETIRED_THEME_DEFAULTS = new Set(['#D4A24C', '#79523D']);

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
}

const DEFAULT_BRANDING: BrandingState = {
  restaurantName: 'Karachi Foods',
  tagline: 'Charcoal-fired heritage, served late into the night.',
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
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return { r, g, b };
}

function lightenHex(hex: string, amount = 0.14): string {
  const { r, g, b } = hexToRgb(hex);
  const mix = (c: number) => Math.min(255, Math.round(c + (255 - c) * amount));
  const toHex = (c: number) => c.toString(16).padStart(2, '0');
  return `#${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`.toUpperCase();
}

function contrastInk(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.56 ? '#111112' : '#F5F0E8';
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
  };
}

function applyDocumentBranding(b: BrandingState) {
  const root = document.documentElement;
  const accent = normalizeHexColor(b.accentColor);
  const { r, g, b: blue } = hexToRgb(accent);
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-hover', lightenHex(accent, 0.12));
  root.style.setProperty('--accent-rgb', `${r}, ${g}, ${blue}`);
  root.style.setProperty('--accent-ink', contrastInk(accent));

  document.title = b.restaurantName;

  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc && b.tagline) {
    metaDesc.setAttribute('content', `${b.restaurantName} — ${b.tagline}`);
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
