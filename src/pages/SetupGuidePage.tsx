import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Circle, Copy, ShieldCheck } from 'lucide-react';
import { useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';
import { isSupabaseConfigured } from '../services/supabase';
import { DEFAULT_RESTAURANT_SLUG, getPublicAppOrigin, isLocalhostOrigin } from '../lib/format';
import schemaSql from '../../supabase/schema.sql?raw';
import seedSql from '../../supabase/seed.sql?raw';
import securityMigrationSql from '../../supabase/migrations/20261224_security_hardening.sql?raw';
import kdsBrandingMigrationSql from '../../supabase/migrations/20261224_kds_branding_antispam.sql?raw';
import crmMigrationSql from '../../supabase/migrations/20261224_customer_crm_whatsapp.sql?raw';

const ENV_SNIPPET = `VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
VITE_APP_URL=https://karachi-foods-liart.vercel.app
VITE_RESTAURANT_SLUG=karachi-foods
# Optional: Cloudflare Turnstile site key for checkout anti-bot widget
# VITE_TURNSTILE_SITE_KEY=YOUR_TURNSTILE_SITE_KEY`;

const ADMIN_SQL_SNIPPET = `INSERT INTO public.profiles (id, restaurant_id, full_name, email, role, is_active)
SELECT
  u.id,
  r.id,
  'Restaurant Admin',
  u.email,
  'super_admin',
  true
FROM auth.users u
CROSS JOIN public.restaurants r
WHERE lower(u.email) = lower('admin@yourrestaurant.com')
  AND r.slug = 'karachi-foods'
ON CONFLICT (id) DO UPDATE SET role = 'super_admin', is_active = true;`;

const MIGRATIONS = [
  {
    id: 'security',
    filename: 'supabase/migrations/20261224_security_hardening.sql',
    description: 'Hardens RLS policies, staff authorization checks, and secure order status RPCs.',
    sql: securityMigrationSql,
  },
  {
    id: 'kds-branding',
    filename: 'supabase/migrations/20261224_kds_branding_antispam.sql',
    description:
      'Adds tagline, accent_color, require_table_pin, private table verification PINs, order rate limiting, and updated place_order RPC.',
    sql: kdsBrandingMigrationSql,
  },
  {
    id: 'crm-whatsapp',
    filename: 'supabase/migrations/20261224_customer_crm_whatsapp.sql',
    description:
      'Adds marketing_opt_in, admin-only customers/campaigns/templates tables, automatic phone-normalized order sync triggers, and starter WhatsApp templates.',
    sql: crmMigrationSql,
  },
];

export function SetupGuidePage() {
  const { branding } = useBranding();
  const { showToast } = useToast();
  const appOrigin = getPublicAppOrigin();
  const hasPublicOrigin = !isLocalhostOrigin(appOrigin);
  const hasTurnstile = Boolean(import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim());

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied.`);
    } catch {
      showToast('Copy failed. Please select and copy manually.', 'info');
    }
  };

  return (
    <div className="min-h-screen bg-[#111112] px-4 py-8 text-[#F5F0E8] sm:px-6 sm:py-12">
      <div className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#AAA4A0] transition-colors hover:text-[#F5F0E8]"
          >
            <ArrowLeft className="h-4 w-4 text-copper" />
            Back to {branding.restaurantName} Menu
          </Link>
          <Link
            to="/login"
            className="text-sm font-semibold text-copper hover:underline"
          >
            Staff Login
          </Link>
        </div>

        <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.18em] text-copper">
          Technical Reference
        </p>
        <h1 className="mt-1 font-display text-3xl font-semibold text-[#F5F0E8]">
          Supabase Setup &amp; Migration Guide
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#AAA4A0]">
          {branding.restaurantName} connects directly to live Supabase PostgreSQL, Auth, Realtime, and Storage. Run the idempotent scripts below in order without losing existing data.
        </p>

        {/* Live Status Checklist */}
        <section className="mt-6 rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-5 sm:p-6">
          <h2 className="font-display text-lg font-semibold text-[#F5F0E8]">
            Environment Check
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li className="flex items-center gap-2.5">
              {isSupabaseConfigured ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-[#7D7672]" />
              )}
              <span className="text-[#F5F0E8]">
                Supabase credentials ({isSupabaseConfigured ? 'Detected' : 'Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY'})
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              {hasPublicOrigin ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-[#7D7672]" />
              )}
              <span className="text-[#F5F0E8]">
                Public QR code URL ({hasPublicOrigin ? appOrigin : 'Set VITE_APP_URL before printing table QR codes'})
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              {hasTurnstile ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-[#7D7672]" />
              )}
              <span className="text-[#F5F0E8]">
                Cloudflare Turnstile widget ({hasTurnstile ? 'Configured (VITE_TURNSTILE_SITE_KEY)' : 'Optional — not configured'})
              </span>
            </li>
          </ul>
        </section>

        {/* Steps */}
        <div className="mt-6 space-y-5">
          <section className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-copper" />
              <h2 className="font-display text-lg font-semibold text-[#F5F0E8]">
                1. Upgrade Existing Database (Safe Incremental Migrations)
              </h2>
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-[#AAA4A0]">
              If your live database already has tables and orders, open <strong className="text-[#F5F0E8]">Supabase Dashboard &rarr; SQL Editor &rarr; New query</strong> and run these three idempotent, non-destructive migrations in order:
            </p>
            <div className="mt-4 space-y-3">
              {MIGRATIONS.map((m, idx) => (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2D2A2E] bg-[#161517] px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-xs font-semibold text-[#F5F0E8]">
                      {idx + 1}) {m.filename}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#AAA4A0]">
                      {m.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText(m.sql, m.filename.split('/').pop() || 'Migration')}
                    className="bg-accent inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-accent-ink transition-colors"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy SQL
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-5 sm:p-6">
            <h2 className="font-display text-lg font-semibold text-[#F5F0E8]">
              2. Fresh Installation Only (Schema &amp; Seed)
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#AAA4A0]">
              For a brand-new empty Supabase project only, run these two scripts first before applying the migrations above:
            </p>
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2D2A2E] bg-[#161517] px-4 py-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-[#F5F0E8]">
                    1) supabase/schema.sql
                  </p>
                  <p className="mt-0.5 text-xs text-[#AAA4A0]">
                    Creates base tables, RLS policies, RPC functions, Storage bucket, and Realtime.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(schemaSql, 'schema.sql')}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-[#3F393D] bg-[#242225] px-3.5 text-xs font-medium text-[#F5F0E8] transition-colors hover:bg-[#2C292D]"
                >
                  <Copy className="h-3.5 w-3.5 text-copper" />
                  Copy schema.sql
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2D2A2E] bg-[#161517] px-4 py-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-[#F5F0E8]">
                    2) supabase/seed.sql
                  </p>
                  <p className="mt-0.5 text-xs text-[#AAA4A0]">
                    Seeds starter settings, 6 categories, Tables 01–10, and starter menu items.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(seedSql, 'seed.sql')}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-[#3F393D] bg-[#242225] px-3.5 text-xs font-medium text-[#F5F0E8] transition-colors hover:bg-[#2C292D]"
                >
                  <Copy className="h-3.5 w-3.5 text-copper" />
                  Copy seed.sql
                </button>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#F5F0E8]">
                  3. Configure Environment Variables
                </h2>
                <p className="mt-1 text-sm text-[#AAA4A0]">
                  Add these frontend-safe variables to your local <code className="font-mono text-xs text-copper">.env.local</code>, AI Studio Secrets, and Vercel Environment Variables. Never place a <code className="font-mono text-xs text-[#F5F0E8]">service_role</code> key or WhatsApp API secret token in frontend code.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyText(ENV_SNIPPET, 'Environment template')}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[#3F393D] bg-[#242225] px-3 text-xs font-medium text-[#F5F0E8] transition-colors hover:bg-[#2C292D]"
              >
                <Copy className="h-3.5 w-3.5 text-copper" />
                Copy
              </button>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl border border-[#2D2A2E] bg-[#111112] p-4 font-mono text-xs leading-relaxed text-[#E8E0D5]">
              {ENV_SNIPPET}
            </pre>
          </section>

          <section className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#F5F0E8]">
                  4. Create Your First Super Admin
                </h2>
                <p className="mt-1 text-sm text-[#AAA4A0]">
                  In Supabase Dashboard &rarr; <strong className="text-[#F5F0E8]">Authentication &rarr; Users</strong>, create a staff user with email &amp; password, then run:
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyText(ADMIN_SQL_SNIPPET, 'Admin SQL snippet')}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[#3F393D] bg-[#242225] px-3 text-xs font-medium text-[#F5F0E8] transition-colors hover:bg-[#2C292D]"
              >
                <Copy className="h-3.5 w-3.5 text-copper" />
                Copy
              </button>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl border border-[#2D2A2E] bg-[#111112] p-4 font-mono text-xs leading-relaxed text-[#E8E0D5]">
              {ADMIN_SQL_SNIPPET}
            </pre>
          </section>

          <section className="rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-5 sm:p-6">
            <h2 className="font-display text-lg font-semibold text-[#F5F0E8]">
              5. WhatsApp &amp; Security Notes
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#AAA4A0]">
              Personal WhatsApp sending uses Click-to-Chat (<code className="font-mono text-xs text-copper">wa.me</code>) so you review and send messages directly from your own WhatsApp number. Automated bulk messaging with delivery receipts requires Meta WhatsApp Business Cloud API credentials kept strictly inside a server-side Supabase Edge Function or backend endpoint. Public table QR codes cannot alone prove physical presence — enable Table Verification PIN inside Settings for dine-in verification.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
