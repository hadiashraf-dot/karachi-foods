import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Circle, Copy } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { isSupabaseConfigured } from '../services/supabase';
import { DEFAULT_RESTAURANT_SLUG, getPublicAppOrigin, isLocalhostOrigin } from '../lib/format';
import schemaSql from '../../supabase/schema.sql?raw';
import seedSql from '../../supabase/seed.sql?raw';

const ENV_SNIPPET = `VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
VITE_APP_URL=https://your-production-domain.vercel.app
VITE_RESTAURANT_SLUG=karachi-foods`;

const ADMIN_SQL_SNIPPET = `INSERT INTO public.profiles (id, restaurant_id, full_name, email, role, is_active)
SELECT
  u.id,
  r.id,
  'Karachi Foods Admin',
  u.email,
  'super_admin',
  true
FROM auth.users u
CROSS JOIN public.restaurants r
WHERE lower(u.email) = lower('admin@karachifoods.pk')
  AND r.slug = 'karachi-foods'
ON CONFLICT (id) DO UPDATE SET role = 'super_admin', is_active = true;`;

export function SetupGuidePage() {
  const { showToast } = useToast();
  const appOrigin = getPublicAppOrigin();
  const hasPublicOrigin = !isLocalhostOrigin(appOrigin);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied.`);
    } catch {
      showToast('Copy failed. Please select and copy manually.', 'info');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6B584C] hover:text-[#2C1C14]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Menu
          </Link>
          <Link
            to="/login"
            className="text-sm font-medium text-[#79523D] hover:underline"
          >
            Staff Login
          </Link>
        </div>

        <h1 className="mt-5 font-display text-3xl font-semibold text-[#2C1C14]">
          Supabase Setup &amp; Deployment Guide
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#6B584C]">
          DineFlow Pakistan for Karachi Foods uses real Supabase PostgreSQL, Auth, Realtime, and Storage. Complete the checklist below to connect your live backend.
        </p>

        {/* Live Status Checklist */}
        <section className="mt-6 rounded-2xl border border-[#E6DDD1] bg-white p-5 sm:p-6">
          <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
            Environment Check
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li className="flex items-center gap-2.5">
              {isSupabaseConfigured ? (
                <CheckCircle2 className="h-4 w-4 text-[#1B5E40]" />
              ) : (
                <Circle className="h-4 w-4 text-[#8E7C70]" />
              )}
              <span className="text-[#2C1C14]">
                Supabase credentials ({isSupabaseConfigured ? 'Detected' : 'Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY'})
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              {hasPublicOrigin ? (
                <CheckCircle2 className="h-4 w-4 text-[#1B5E40]" />
              ) : (
                <Circle className="h-4 w-4 text-[#8E7C70]" />
              )}
              <span className="text-[#2C1C14]">
                Public QR code URL ({hasPublicOrigin ? appOrigin : 'Set VITE_APP_URL before printing table QR codes'})
              </span>
            </li>
          </ul>
        </section>

        {/* Steps */}
        <div className="mt-6 space-y-5">
          <section className="rounded-2xl border border-[#E6DDD1] bg-white p-5 sm:p-6">
            <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
              1. Create Database Schema &amp; Seed Catalog
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#6B584C]">
              Open your Supabase project &rarr; <strong>SQL Editor &rarr; New query</strong>, then copy and run these two SQL scripts in order:
            </p>
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-4 py-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-[#2C1C14]">
                    1) supabase/schema.sql
                  </p>
                  <p className="mt-0.5 text-xs text-[#6B584C]">
                    Creates tables, RLS policies, RPC functions, Storage bucket, and Realtime.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(schemaSql, 'schema.sql')}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg bg-[#79523D] px-3.5 text-xs font-semibold text-white hover:bg-[#664432]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy schema.sql
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-4 py-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-[#2C1C14]">
                    2) supabase/seed.sql
                  </p>
                  <p className="mt-0.5 text-xs text-[#6B584C]">
                    Seeds Karachi Foods settings, 6 categories, Tables 01–10, and starter menu items.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(seedSql, 'seed.sql')}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg bg-[#79523D] px-3.5 text-xs font-semibold text-white hover:bg-[#664432]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy seed.sql
                </button>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-[#E6DDD1] bg-white p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
                  2. Configure Environment Variables
                </h2>
                <p className="mt-1 text-sm text-[#6B584C]">
                  Add these frontend-safe variables to your local <code className="font-mono text-xs">.env</code> file and Vercel Environment Variables. Never place a <code className="font-mono text-xs">service_role</code> key in frontend code.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyText(ENV_SNIPPET, 'Environment template')}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[#E6DDD1] px-3 text-xs font-medium text-[#2C1C14] hover:bg-[#F3EDE3]"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl bg-[#2C1C14] p-4 font-mono text-xs leading-relaxed text-[#FAF7F2]">
              {ENV_SNIPPET}
            </pre>
          </section>

          <section className="rounded-2xl border border-[#E6DDD1] bg-white p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
                  3. Create Your First Super Admin
                </h2>
                <p className="mt-1 text-sm text-[#6B584C]">
                  In Supabase Dashboard &rarr; <strong>Authentication &rarr; Users</strong>, create a staff user with email &amp; password, copy their UUID, and run:
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyText(ADMIN_SQL_SNIPPET, 'Admin SQL snippet')}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[#E6DDD1] px-3 text-xs font-medium text-[#2C1C14] hover:bg-[#F3EDE3]"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl bg-[#2C1C14] p-4 font-mono text-xs leading-relaxed text-[#FAF7F2]">
              {ADMIN_SQL_SNIPPET}
            </pre>
          </section>

          <section className="rounded-2xl border border-[#E6DDD1] bg-white p-5 sm:p-6">
            <h2 className="font-display text-lg font-semibold text-[#2C1C14]">
              4. Deploy to Vercel
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#6B584C]">
              This project includes <code className="font-mono text-xs">vercel.json</code> for SPA route fallback so refreshing <code className="font-mono text-xs">/menu/karachi-foods</code>, <code className="font-mono text-xs">/track</code>, or <code className="font-mono text-xs">/dashboard</code> works cleanly. Push to GitHub, import into Vercel, add the environment variables above, and deploy.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
