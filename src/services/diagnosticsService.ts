import { isSupabaseConfigured, supabase } from './supabase';

export type EnvVarState = 'configured' | 'missing' | 'invalid' | 'warning' | 'default';

export interface EnvVarStatus {
  name: string;
  required: boolean;
  state: EnvVarState;
  label: string;
  note: string;
}

export interface TableCheckResult {
  table: string;
  group: 'core' | 'crm' | 'upgrade' | 'security';
  migration: string;
  label: string;
  exists: boolean;
  restricted?: boolean;
  error?: string;
}

export type ReadinessLevel =
  | 'ready'
  | 'needs_upgrade'
  | 'fresh_required'
  | 'disconnected'
  | 'connection_error';

export interface DatabaseDiagnosticReport {
  checkedAt: string;
  readiness: ReadinessLevel;
  headline: string;
  summary: string;
  latencyMs: number | null;
  envChecks: EnvVarStatus[];
  tableChecks: TableCheckResult[];
  troubleshooting: string[];
}

function cleanRaw(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

/**
 * Inspects public frontend environment variables and returns strictly
 * boolean/status-only results. NEVER returns or logs raw variable values.
 */
export function getEnvVarStatuses(): EnvVarStatus[] {
  const urlRaw = cleanRaw(import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const keyRaw = cleanRaw(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);
  const appUrlRaw = cleanRaw(import.meta.env.VITE_APP_URL as string | undefined);
  const slugRaw = cleanRaw(import.meta.env.VITE_RESTAURANT_SLUG as string | undefined);

  // VITE_SUPABASE_URL check (status only)
  let urlCheck: EnvVarStatus;
  if (!urlRaw || /YOUR_SUPABASE|PASTE_MY_SUPABASE|YOUR_PROJECT_REF/i.test(urlRaw)) {
    urlCheck = {
      name: 'VITE_SUPABASE_URL',
      required: true,
      state: 'missing',
      label: 'Missing',
      note: 'Add your Supabase Project URL (https://<project-ref>.supabase.co).',
    };
  } else {
    try {
      const parsed = new URL(urlRaw);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Invalid protocol');
      }
      const hasExtraPath = parsed.pathname && parsed.pathname !== '/' && /\/rest\/v1/i.test(parsed.pathname);
      urlCheck = hasExtraPath
        ? {
            name: 'VITE_SUPABASE_URL',
            required: true,
            state: 'warning',
            label: 'Configured (trimmed)',
            note: 'A trailing API path was automatically normalized to the project origin. Prefer using the base Project URL.',
          }
        : {
            name: 'VITE_SUPABASE_URL',
            required: true,
            state: 'configured',
            label: 'Configured',
            note: 'Valid Supabase URL format detected.',
          };
    } catch {
      urlCheck = {
        name: 'VITE_SUPABASE_URL',
        required: true,
        state: 'invalid',
        label: 'Invalid format',
        note: 'Expected a valid https:// project URL from Supabase Settings → API.',
      };
    }
  }

  // VITE_SUPABASE_ANON_KEY check (status only — never reveals key)
  const keyCompact = keyRaw.replace(/\s+/g, '');
  const looksPrivate =
    keyCompact.startsWith('sb_secret_') ||
    keyCompact.startsWith('sbp_') ||
    keyCompact.startsWith('postgres://') ||
    keyCompact.startsWith('postgresql://');
  const looksPlaceholder =
    !keyCompact ||
    /\s/.test(keyRaw) ||
    /YOUR_SUPABASE|PASTE_MY_SUPABASE|YOUR_PUBLIC_ANON_KEY|PUBLISHABLE\/ANON/i.test(keyRaw);
  const looksValidPublic =
    keyCompact.startsWith('sb_publishable_') ||
    /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(keyCompact);

  let keyCheck: EnvVarStatus;
  if (looksPrivate) {
    keyCheck = {
      name: 'VITE_SUPABASE_ANON_KEY',
      required: true,
      state: 'invalid',
      label: 'Unsafe key detected',
      note: 'Do not use a private/secret or service_role key in the frontend. Replace with the public anon or publishable key immediately.',
    };
  } else if (looksPlaceholder) {
    keyCheck = {
      name: 'VITE_SUPABASE_ANON_KEY',
      required: true,
      state: 'missing',
      label: 'Missing',
      note: 'Add the public anon/publishable frontend key from Supabase Settings → API.',
    };
  } else if (!looksValidPublic) {
    keyCheck = {
      name: 'VITE_SUPABASE_ANON_KEY',
      required: true,
      state: 'invalid',
      label: 'Unrecognized format',
      note: 'Use the public anon JWT or sb_publishable_ key with no spaces or extra quotes.',
    };
  } else {
    keyCheck = {
      name: 'VITE_SUPABASE_ANON_KEY',
      required: true,
      state: 'configured',
      label: 'Configured',
      note: 'Public frontend key format detected (value hidden for safety).',
    };
  }

  // VITE_APP_URL check (status only)
  let appUrlCheck: EnvVarStatus;
  if (!appUrlRaw || /your-production-domain/i.test(appUrlRaw)) {
    appUrlCheck = {
      name: 'VITE_APP_URL',
      required: false,
      state: 'warning',
      label: 'Not set (fallback active)',
      note: 'Set your production domain so printed table QR codes always open the live menu.',
    };
  } else if (/^https?:\/\//i.test(appUrlRaw)) {
    appUrlCheck = {
      name: 'VITE_APP_URL',
      required: false,
      state: 'configured',
      label: 'Configured',
      note: 'Valid base URL format detected for table QR code generation.',
    };
  } else {
    appUrlCheck = {
      name: 'VITE_APP_URL',
      required: false,
      state: 'invalid',
      label: 'Invalid format',
      note: 'Include https:// at the start of your production app URL.',
    };
  }

  // VITE_RESTAURANT_SLUG check (status only)
  const slugCheck: EnvVarStatus = slugRaw
    ? {
        name: 'VITE_RESTAURANT_SLUG',
        required: false,
        state: 'configured',
        label: 'Configured',
        note: 'Custom restaurant slug is set.',
      }
    : {
        name: 'VITE_RESTAURANT_SLUG',
        required: false,
        state: 'default',
        label: 'Using default',
        note: 'Optional. Defaults to karachi-foods when omitted.',
      };

  return [urlCheck, keyCheck, appUrlCheck, slugCheck];
}

const READINESS_TABLES: Array<{
  table: string;
  group: TableCheckResult['group'];
  migration: string;
  label: string;
}> = [
  { table: 'restaurants', group: 'core', migration: 'schema.sql', label: 'Restaurants' },
  { table: 'restaurant_settings', group: 'core', migration: 'schema.sql', label: 'Restaurant Settings' },
  { table: 'categories', group: 'core', migration: 'schema.sql', label: 'Menu Categories' },
  { table: 'menu_items', group: 'core', migration: 'schema.sql', label: 'Menu Items' },
  { table: 'restaurant_tables', group: 'core', migration: 'schema.sql', label: 'Tables & QR' },
  { table: 'orders', group: 'core', migration: 'schema.sql', label: 'Orders' },
  {
    table: 'customers',
    group: 'crm',
    migration: '20261224_customer_crm_whatsapp.sql',
    label: 'Customers CRM',
  },
  {
    table: 'marketing_campaigns',
    group: 'crm',
    migration: '20261224_customer_crm_whatsapp.sql',
    label: 'WhatsApp Campaigns',
  },
  {
    table: 'waiter_calls',
    group: 'upgrade',
    migration: '20261226_fresh_theme_payments_reviews_waiter.sql',
    label: 'Live Waiter Calls',
  },
  {
    table: 'customer_reviews',
    group: 'upgrade',
    migration: '20261226_fresh_theme_payments_reviews_waiter.sql',
    label: 'Customer Reviews',
  },
];

function isMissingTableError(
  error: { code?: string; message?: string },
  status?: number
): boolean {
  return (
    status === 404 ||
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(error.message || '')
  );
}

function isMissingRpcError(error: { code?: string; message?: string }, status?: number): boolean {
  return (
    status === 404 ||
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    /could not find the function|function .* does not exist/i.test(error.message || '')
  );
}

function isAuthOrPermissionError(
  error: { code?: string; message?: string },
  status?: number
): boolean {
  return (
    error.code === '42501' ||
    status === 401 ||
    status === 403 ||
    /permission denied|row-level security|not allowed|insufficient privilege/i.test(
      error.message || ''
    )
  );
}

function isFatalKeyOrNetworkError(error: { message?: string }): boolean {
  return /invalid api key|no api key|jwt expired|fetch failed|networkerror/i.test(
    error.message || ''
  );
}

/**
 * Runs a safe, read-only database connectivity & schema readiness check using
 * the existing Supabase client. Never modifies rows or executes DDL/SQL.
 */
export async function runDatabaseConnectionTest(): Promise<DatabaseDiagnosticReport> {
  const checkedAt = new Date().toISOString();
  const envChecks = getEnvVarStatuses();

  if (!isSupabaseConfigured || !supabase) {
    const missingNames = envChecks
      .filter((e) => e.required && e.state !== 'configured' && e.state !== 'warning')
      .map((e) => e.name);

    return {
      checkedAt,
      readiness: 'disconnected',
      headline: 'Supabase is not connected',
      summary: missingNames.length
        ? `Missing or invalid required configuration: ${missingNames.join(', ')}. Database-backed ordering, tracking, and staff sign-in are disabled until configured.`
        : 'Required environment variables are not ready. Add them in AI Studio Secrets or Vercel Environment Variables and reload.',
      latencyMs: null,
      envChecks,
      tableChecks: [],
      troubleshooting: [
        'Confirm both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are added in AI Studio Secrets (and Vercel Environment Variables for production).',
        'Use only the public anon or publishable key — never a service_role or secret key.',
        'Remove extra quotes or whitespace around values, then restart/redeploy.',
      ],
    };
  }

  const start = performance.now();
  const checks: TableCheckResult[] = [];
  let fatalNetworkError: string | null = null;

  for (const spec of READINESS_TABLES) {
    try {
      // Zero-row GET returns real PostgREST error codes (42501 for protected tables,
      // PGRST205 for missing tables), unlike HEAD which can return blank 401/204 responses.
      const { error, status } = await supabase.from(spec.table).select('id').limit(0);

      if (!error) {
        checks.push({ ...spec, exists: true });
      } else if (isFatalKeyOrNetworkError(error)) {
        fatalNetworkError = error.message;
        checks.push({ ...spec, exists: false, error: error.message });
        break;
      } else if (isMissingTableError(error, status)) {
        checks.push({ ...spec, exists: false, error: 'Table not created yet' });
      } else if (isAuthOrPermissionError(error, status)) {
        // Table exists; direct anonymous reads are intentionally blocked by RLS/privileges.
        checks.push({ ...spec, exists: true, restricted: true });
      } else {
        checks.push({ ...spec, exists: false, error: error.message });
      }
    } catch (err) {
      fatalNetworkError = err instanceof Error ? err.message : 'Unable to reach Supabase.';
      checks.push({ ...spec, exists: false, error: fatalNetworkError });
      break;
    }
  }

  // Non-destructive RPC signature check for customer reviews (never inserts a row)
  if (!fatalNetworkError) {
    try {
      const { error, status } = await supabase.rpc('submit_customer_review', {
        p_tracking_code: 'INVALID',
        p_rating: 5,
        p_review_text: null,
      });

      if (error && isFatalKeyOrNetworkError(error)) {
        fatalNetworkError = error.message;
      } else if (error && isMissingRpcError(error, status)) {
        checks.push({
          table: 'rpc:submit_customer_review',
          group: 'upgrade',
          migration: 'p_tracking_code, p_rating, p_review_text',
          label: 'Review Submission RPC',
          exists: false,
          error: 'RPC missing or parameter mismatch',
        });
      } else if (error && isAuthOrPermissionError(error, status)) {
        checks.push({
          table: 'rpc:submit_customer_review',
          group: 'upgrade',
          migration: 'EXECUTE grant required for anon/authenticated',
          label: 'Review Submission RPC',
          exists: true,
          restricted: true,
          error: 'EXECUTE permission denied',
        });
      } else {
        // Validation error (e.g. "Order not found") or success confirms RPC exists & is executable
        checks.push({
          table: 'rpc:submit_customer_review',
          group: 'upgrade',
          migration: 'SECURITY DEFINER RPC active',
          label: 'Review Submission RPC',
          exists: true,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify RPC.';
      checks.push({
        table: 'rpc:submit_customer_review',
        group: 'upgrade',
        migration: 'SECURITY DEFINER RPC',
        label: 'Review Submission RPC',
        exists: false,
        error: msg,
      });
    }
  }

  const latencyMs = Math.round(performance.now() - start);

  if (fatalNetworkError) {
    return {
      checkedAt,
      readiness: 'connection_error',
      headline: 'Connection test failed',
      summary: `Could not complete a read-only check against Supabase: ${fatalNetworkError}`,
      latencyMs,
      envChecks,
      tableChecks: checks,
      troubleshooting: [
        'Double-check that VITE_SUPABASE_ANON_KEY belongs to the exact same Supabase project as VITE_SUPABASE_URL.',
        'Confirm the Supabase project is active (not paused on the free tier).',
        'Verify you are using the public anon/publishable key, not a service_role key.',
      ],
    };
  }

  const missingCore = checks.filter((c) => c.group === 'core' && !c.exists);
  const missingUpgrades = checks.filter(
    (c) => (c.group === 'crm' || c.group === 'upgrade') && !c.exists
  );

  if (missingCore.length > 0) {
    return {
      checkedAt,
      readiness: 'fresh_required',
      headline: 'Core database tables missing',
      summary:
        'Connected to Supabase, but core restaurant tables were not found. If this is a brand-new project, run schema.sql and seed.sql first, then apply the incremental migrations.',
      latencyMs,
      envChecks,
      tableChecks: checks,
      troubleshooting: [
        'If this is a fresh Supabase project, run supabase/schema.sql, then supabase/seed.sql, then each migration in chronological order.',
        'If this is an existing production database, verify you connected to the right Supabase project URL before running any SQL.',
      ],
    };
  }

  if (missingUpgrades.length > 0) {
    const missingFiles = Array.from(new Set(missingUpgrades.map((m) => m.migration)));
    return {
      checkedAt,
      readiness: 'needs_upgrade',
      headline: 'Upgrade migration recommended',
      summary: `Connected successfully (${latencyMs} ms). Existing core tables are intact. To enable missing features, run only: ${missingFiles.join(', ')}. Do NOT rerun schema.sql or seed.sql.`,
      latencyMs,
      envChecks,
      tableChecks: checks,
      troubleshooting: [
        'Existing orders, customers, and settings are preserved — never rerun schema.sql or seed.sql on a live database.',
        `Open Supabase SQL Editor and run the missing incremental file(s): ${missingFiles.join(', ')}.`,
        'Wait 5 seconds for PostgREST schema cache reload, then re-run this connection test.',
      ],
    };
  }

  const restrictedTables = checks.filter((c) => c.exists && c.restricted);
  const restrictedNote =
    restrictedTables.length > 0
      ? ` ${restrictedTables.length} protected resource${restrictedTables.length > 1 ? 's' : ''} (${restrictedTables.map((t) => t.table).join(', ')}) exist and are intentionally restricted by database permissions/RLS.`
      : '';

  return {
    checkedAt,
    readiness: 'ready',
    headline: 'Database connected and ready',
    summary: `All core, CRM, waiter-call, and review checks passed (${latencyMs} ms).${restrictedNote} Existing migrations are already installed — no SQL reruns needed.`,
    latencyMs,
    envChecks,
    tableChecks: checks,
    troubleshooting: [
      'Tables marked "Protected" exist and block direct anonymous reads as designed.',
      'Only run 20261226_free_whatsapp_manual_statuses.sql if you want database persistence for Manually Confirmed / Skipped WhatsApp campaign statuses.',
    ],
  };
}
