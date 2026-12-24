import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function normalizeSupabaseUrl(raw: string): string {
  const cleaned = cleanEnvValue(raw).replace(/\/+$/, '');
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
    return cleaned;
  } catch {
    return cleaned;
  }
}

const supabaseUrl = normalizeSupabaseUrl(
  import.meta.env.VITE_SUPABASE_URL as string | undefined || ''
);
const rawAnonKey = cleanEnvValue(
  import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
);
const keyHasWhitespace = /\s/.test(rawAnonKey);
const supabaseAnonKey = rawAnonKey.replace(/\s+/g, '');

const looksLikePrivateKey =
  supabaseAnonKey.startsWith('sb_secret_') ||
  supabaseAnonKey.startsWith('sbp_') ||
  supabaseAnonKey.startsWith('postgres://') ||
  supabaseAnonKey.startsWith('postgresql://');

const looksLikePlaceholder =
  !supabaseAnonKey ||
  keyHasWhitespace ||
  /YOUR_SUPABASE|PASTE_MY_SUPABASE|APNE\s*SUPABASE|PUBLISHABLE\/ANON/i.test(rawAnonKey);

const looksLikeValidPublicKey =
  supabaseAnonKey.startsWith('sb_publishable_') ||
  /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(supabaseAnonKey);

export const isSupabaseConfigured: boolean = Boolean(
  supabaseUrl &&
    /^https?:\/\//i.test(supabaseUrl) &&
    !supabaseUrl.includes('YOUR_SUPABASE') &&
    !supabaseUrl.includes('PASTE_MY_SUPABASE') &&
    !looksLikePrivateKey &&
    !looksLikePlaceholder &&
    looksLikeValidPublicKey
);

let client: SupabaseClient | null = null;

if (isSupabaseConfigured) {
  client = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
}

export const supabase: SupabaseClient | null = client;

export function requireSupabase(): SupabaseClient {
  if (looksLikePrivateKey) {
    throw new Error(
      'VITE_SUPABASE_ANON_KEY appears to be a private/secret key or token. Use only the public anon or publishable key from Supabase Dashboard → Project Settings → API.'
    );
  }
  if (!supabase) {
    throw new Error(
      'Supabase is not configured yet. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment variables.'
    );
  }
  return supabase;
}

export function getReadableError(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const rawMessage =
    !error
      ? ''
      : typeof error === 'string'
        ? error
        : error instanceof Error && error.message
          ? error.message
          : typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string'
            ? (error as { message: string }).message
            : '';

  if (/invalid api key/i.test(rawMessage)) {
    return 'Invalid Supabase API key. Check that VITE_SUPABASE_ANON_KEY is the exact public anon/publishable key matching your VITE_SUPABASE_URL project (no extra quotes, spaces, or secret/service_role keys).';
  }

  return rawMessage || fallback;
}
