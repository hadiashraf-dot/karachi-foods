import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  getEnvVarStatuses,
  runDatabaseConnectionTest,
  type DatabaseDiagnosticReport,
  type EnvVarState,
} from '../../services/diagnosticsService';

type ScenarioTab = 'existing' | 'fresh' | 'installed';

const ENV_BADGE: Record<EnvVarState, { icon: React.ComponentType<{ className?: string }>; cls: string }> = {
  configured: {
    icon: CheckCircle2,
    cls: 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]',
  },
  warning: {
    icon: AlertTriangle,
    cls: 'border-[#F3DFB1] bg-[#FEF7E6] text-[#8A5A10]',
  },
  default: {
    icon: Info,
    cls: 'border-[#E5EDE3] bg-[#F3F8F1] text-[#5C635C]',
  },
  missing: {
    icon: XCircle,
    cls: 'border-[#F3CACA] bg-[#FDF1F1] text-[#9F2B2B]',
  },
  invalid: {
    icon: XCircle,
    cls: 'border-[#F3CACA] bg-[#FDF1F1] text-[#9F2B2B]',
  },
};

const SETUP_STEPS: Array<{ num: number; title: string; detail: string; note?: string }> = [
  {
    num: 1,
    title: 'Create a Supabase project',
    detail:
      'Sign in to Supabase, click New Project, choose a nearby region (e.g. Singapore / Mumbai), and set a strong database password. Skip this step if your Karachi Foods database already exists.',
  },
  {
    num: 2,
    title: 'Find your Project URL',
    detail:
      'Open Project Settings → API (or Data API) in Supabase and copy the Project URL (format: https://<your-project-ref>.supabase.co). Do not append /rest/v1/.',
  },
  {
    num: 3,
    title: 'Find the publishable / anon frontend key',
    detail:
      'On the same Supabase API Keys page, copy ONLY the public anon key or sb_publishable_ key. Never copy service_role or secret keys into frontend variables.',
  },
  {
    num: 4,
    title: 'Add VITE_SUPABASE_URL to AI Studio Secrets',
    detail:
      'Open AI Studio Settings / Secrets for this project and add a variable named VITE_SUPABASE_URL with your Project URL.',
  },
  {
    num: 5,
    title: 'Add VITE_SUPABASE_ANON_KEY to AI Studio Secrets',
    detail:
      'Add VITE_SUPABASE_ANON_KEY with the public anon or publishable key. Make sure there are no surrounding quotes or extra spaces.',
  },
  {
    num: 6,
    title: 'Configure VITE_APP_URL',
    detail:
      'Set VITE_APP_URL to your live website origin (for example, your production Vercel URL without a trailing slash) so every printed table QR code opens the correct live menu.',
  },
  {
    num: 7,
    title: 'Configure VITE_RESTAURANT_SLUG',
    detail:
      'Set VITE_RESTAURANT_SLUG to your restaurant slug (for example: karachi-foods). It defaults to karachi-foods if omitted.',
  },
  {
    num: 8,
    title: 'Add the same variables to Vercel Environment Variables',
    detail:
      'In Vercel, open your project → Settings → Environment Variables and add VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_APP_URL, and VITE_RESTAURANT_SLUG for Production (and Preview if desired).',
  },
  {
    num: 9,
    title: 'Redeploy after changing environment variables',
    detail:
      'Vite embeds VITE_* variables at build time. After adding or editing variables in Vercel, trigger a fresh deployment (Deployments → Redeploy) so the live site receives the updated config.',
  },
  {
    num: 10,
    title: 'Run schema and migrations in the right order (only when required)',
    detail:
      'Use the scenario selector below. For an existing production database, NEVER rerun schema.sql or seed.sql — only run missing incremental migrations in chronological order.',
  },
  {
    num: 11,
    title: 'Create the first authorized staff account',
    detail:
      'In Supabase → Authentication → Users, invite or create your admin email/password user. Then link that user ID to an active row in public.profiles with role set to super_admin or admin for your restaurant_id.',
    note: 'Never hardcode passwords or expose admin sign-up forms publicly.',
  },
  {
    num: 12,
    title: 'Test the database connection',
    detail:
      'Click "Run Connection Test" at the top of this page to confirm environment variables, table readiness, and latency without modifying any data.',
  },
];

export function DatabaseSetupGuide() {
  const [scenario, setScenario] = useState<ScenarioTab>('existing');
  const [testing, setTesting] = useState(false);
  const [report, setReport] = useState<DatabaseDiagnosticReport | null>(null);
  const envStatuses = report?.envChecks ?? getEnvVarStatuses();

  const runTest = useCallback(async () => {
    setTesting(true);
    try {
      const result = await runDatabaseConnectionTest();
      setReport(result);
    } finally {
      setTesting(false);
    }
  }, []);

  useEffect(() => {
    void runTest();
  }, [runTest]);

  const readinessBanner = report
    ? report.readiness === 'ready'
      ? {
          cls: 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]',
          icon: CheckCircle2,
          tag: 'Ready',
        }
      : report.readiness === 'needs_upgrade'
        ? {
            cls: 'border-[#F3DFB1] bg-[#FEF7E6] text-[#8A5A10]',
            icon: AlertTriangle,
            tag: 'Upgrade Migration Needed',
          }
        : {
            cls: 'border-[#F3CACA] bg-[#FDF1F1] text-[#9F2B2B]',
            icon: XCircle,
            tag:
              report.readiness === 'disconnected'
                ? 'Disconnected'
                : report.readiness === 'fresh_required'
                  ? 'Fresh Schema Required'
                  : 'Connection Error',
          }
    : null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Quick Dashboard Links + Run Test */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-heading text-lg font-semibold text-[#252A25]">
            Connection &amp; Readiness Check
          </h2>
          <p className="mt-0.5 text-xs text-[#747B74]">
            Read-only diagnostics. No secret values are ever displayed and no SQL is executed.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://supabase.com/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#F3F8F1] px-3 py-2 text-xs font-medium text-[#244B32] hover:bg-[#E6F4E7]"
          >
            Supabase Dashboard
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <a
            href="https://vercel.com/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#F3F8F1] px-3 py-2 text-xs font-medium text-[#244B32] hover:bg-[#E6F4E7]"
          >
            Vercel Dashboard
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            disabled={testing}
            onClick={() => void runTest()}
            className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium shadow-xs"
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Run Connection Test
          </button>
        </div>
      </div>

      {/* Readiness Banner */}
      {report && readinessBanner && (
        <section className={`rounded-2xl border p-5 ${readinessBanner.cls}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <readinessBanner.icon className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-heading text-base font-semibold">{report.headline}</p>
                  <span className="rounded-md bg-[#FFFFFF]/70 px-2 py-0.5 text-[11px] font-medium">
                    {readinessBanner.tag}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed opacity-90">{report.summary}</p>
              </div>
            </div>
            {report.latencyMs !== null && (
              <span className="rounded-lg bg-[#FFFFFF]/70 px-2.5 py-1 text-[11px] font-medium tabular-nums">
                {report.latencyMs} ms
              </span>
            )}
          </div>

          {report.troubleshooting.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-8 text-xs leading-relaxed opacity-90">
              {report.troubleshooting.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Environment Variable Status Indicators (NO values revealed) */}
      <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs sm:p-6">
        <h3 className="font-heading text-base font-semibold text-[#252A25]">
          Environment Variable Status
        </h3>
        <p className="mt-0.5 text-xs text-[#747B74]">
          Only configuration status is shown here — actual values remain hidden for security.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {envStatuses.map((env) => {
            const meta = ENV_BADGE[env.state];
            const Icon = meta.icon;
            return (
              <div
                key={env.name}
                className="flex flex-col justify-between rounded-xl border border-[#E5EDE3] bg-[#FAFDF9] p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <code className="text-xs font-semibold text-[#252A25]">{env.name}</code>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta.cls}`}
                  >
                    <Icon className="h-3 w-3" />
                    {env.label}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#5C635C]">{env.note}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Table Readiness Checklist (after test) */}
      {report && report.tableChecks.length > 0 && (
        <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-heading text-base font-semibold text-[#252A25]">
                Database Readiness Checklist
              </h3>
              <p className="mt-0.5 text-xs text-[#747B74]">
                Tables protected by Row-Level Security show as &ldquo;Protected (Present)&rdquo;
                when anonymous reads are blocked as designed.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {report.tableChecks.map((chk) => (
              <div
                key={chk.table}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#E5EDE3] bg-[#FAFDF9] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#252A25]">{chk.label}</p>
                  <p className="truncate text-[11px] text-[#747B74]">
                    {chk.table} · {chk.migration}
                  </p>
                </div>
                {chk.exists ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#B8DCB9] bg-[#E6F4E7] px-2 py-0.5 text-[11px] font-medium text-[#244B32]">
                    <CheckCircle2 className="h-3 w-3" />
                    {chk.restricted ? 'Protected' : 'Ready'}
                  </span>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#F3DFB1] bg-[#FEF7E6] px-2 py-0.5 text-[11px] font-medium text-[#8A5A10]">
                    <AlertTriangle className="h-3 w-3" />
                    Missing
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Scenario Distinction: Existing vs Fresh vs Already Installed */}
      <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs sm:p-6">
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5 text-[#548B55]" />
          <h3 className="font-heading text-base font-semibold text-[#252A25]">
            Choose Your Database Scenario
          </h3>
        </div>
        <p className="mt-1 text-xs text-[#747B74]">
          Select the situation that matches your project before running any SQL in Supabase.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              ['existing', 'Existing Production Upgrade'],
              ['fresh', 'Fresh Installation'],
              ['installed', 'Already Installed'],
            ] as Array<[ScenarioTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setScenario(key)}
              className={`rounded-xl px-4 py-2 text-xs font-medium transition ${
                scenario === key
                  ? 'bg-[#244B32] text-white'
                  : 'border border-[#E5EDE3] bg-[#F3F8F1] text-[#244B32] hover:bg-[#E6F4E7]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {scenario === 'existing' && (
          <div className="mt-4 space-y-3 rounded-xl border border-[#B8DCB9] bg-[#F3F8F1]/70 p-4 text-xs leading-relaxed text-[#252A25]">
            <p className="font-semibold text-[#244B32]">
              IMPORTANT: NEVER rerun <code>supabase/schema.sql</code> or{' '}
              <code>supabase/seed.sql</code> on an existing production database.
            </p>
            <p className="text-[#5C635C]">
              All incremental migrations below are additive and idempotent — they preserve existing
              orders, customers, staff accounts, restaurant settings, and security policies. Only
              run the files whose features are missing in the checklist above, in this order:
            </p>
            <ol className="list-decimal space-y-1.5 pl-5 font-medium text-[#244B32]">
              <li>
                <code>supabase/migrations/20261224_security_hardening.sql</code>{' '}
                <span className="font-normal text-[#5C635C]">(full tracking-code &amp; RLS hardening)</span>
              </li>
              <li>
                <code>supabase/migrations/20261224_kds_branding_antispam.sql</code>{' '}
                <span className="font-normal text-[#5C635C]">(dynamic branding, table PIN, rate limiting)</span>
              </li>
              <li>
                <code>supabase/migrations/20261224_customer_crm_whatsapp.sql</code>{' '}
                <span className="font-normal text-[#5C635C]">(customer CRM, consent, campaign tables)</span>
              </li>
              <li>
                <code>supabase/migrations/20261226_fresh_theme_payments_reviews_waiter.sql</code>{' '}
                <span className="font-normal text-[#5C635C]">(online payments, private receipts, reviews, Google URL, waiter calls, +92 normalization)</span>
              </li>
              <li>
                <code>supabase/migrations/20261226_free_whatsapp_manual_statuses.sql</code>{' '}
                <span className="font-normal text-[#5C635C]">(optional: adds Manually Confirmed, Skipped, and Pause persistence for free wa.me campaigns)</span>
              </li>
            </ol>
          </div>
        )}

        {scenario === 'fresh' && (
          <div className="mt-4 space-y-3 rounded-xl border border-[#F3DFB1] bg-[#FEF7E6]/70 p-4 text-xs leading-relaxed text-[#252A25]">
            <p className="font-semibold text-[#8A5A10]">
              Brand-new empty Supabase project ONLY:
            </p>
            <p className="text-[#5C635C]">
              Execute these files one by one inside Supabase Dashboard → SQL Editor in exact order:
            </p>
            <ol className="list-decimal space-y-1.5 pl-5 font-medium text-[#252A25]">
              <li>
                <code>supabase/schema.sql</code>
              </li>
              <li>
                <code>supabase/seed.sql</code>
              </li>
              <li>
                <code>supabase/migrations/20261224_security_hardening.sql</code>
              </li>
              <li>
                <code>supabase/migrations/20261224_kds_branding_antispam.sql</code>
              </li>
              <li>
                <code>supabase/migrations/20261224_customer_crm_whatsapp.sql</code>
              </li>
              <li>
                <code>supabase/migrations/20261226_fresh_theme_payments_reviews_waiter.sql</code>
              </li>
              <li>
                <code>supabase/migrations/20261226_free_whatsapp_manual_statuses.sql</code>
              </li>
            </ol>
          </div>
        )}

        {scenario === 'installed' && (
          <div className="mt-4 space-y-2 rounded-xl border border-[#E5EDE3] bg-[#FAFDF9] p-4 text-xs leading-relaxed text-[#5C635C]">
            <p className="font-semibold text-[#244B32]">No SQL changes needed.</p>
            <p>
              If the Database Readiness Checklist above shows all required tables as{' '}
              <strong>Ready</strong> or <strong>Protected</strong>, your database is already set up.
              Simply continue using the dashboard — there is no need to re-run any migration files.
            </p>
          </div>
        )}
      </section>

      {/* Beginner-Friendly 12-Step Setup Checklist */}
      <section className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs sm:p-6">
        <h3 className="font-heading text-base font-semibold text-[#252A25]">
          12-Step Beginner Setup Guide
        </h3>
        <p className="mt-0.5 text-xs text-[#747B74]">
          Follow these steps in order when connecting a project in AI Studio and Vercel.
        </p>

        <ol className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
          {SETUP_STEPS.map((step) => (
            <li
              key={step.num}
              className="rounded-xl border border-[#E5EDE3] bg-[#FAFDF9] p-4"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#244B32] text-xs font-semibold tabular-nums text-white">
                  {step.num}
                </span>
                <div className="min-w-0">
                  <p className="font-heading text-sm font-semibold text-[#252A25]">
                    {step.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#5C635C]">{step.detail}</p>
                  {step.note && (
                    <p className="mt-1.5 text-[11px] font-medium text-[#548B55]">{step.note}</p>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Security Safeguards Reminder */}
      <section className="flex items-start gap-3 rounded-2xl border border-[#C8DFC6] bg-[#F3F8F1] p-5 text-xs leading-relaxed text-[#244B32]">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#548B55]" />
        <div className="space-y-1">
          <p className="font-heading text-sm font-semibold text-[#244B32]">
            Security Rules
          </p>
          <p className="text-[#5C635C]">
            Never request, paste, or commit a <code>service_role</code> key or database password in
            frontend code, AI Studio public variables, or public tables. Only the public{' '}
            <code>anon</code> / <code>sb_publishable_</code> key belongs in{' '}
            <code>VITE_SUPABASE_ANON_KEY</code>. Payment receipt screenshots stay in a private
            bucket accessible only to authorized admins via temporary signed URLs.
          </p>
        </div>
      </section>
    </div>
  );
}
