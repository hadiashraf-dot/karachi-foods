import { Database, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

interface SupabaseNoticeProps {
  audience?: 'customer' | 'staff';
  title?: string;
  message?: string;
}

export function SupabaseNotice({
  audience = 'staff',
  title,
  message,
}: SupabaseNoticeProps) {
  if (audience === 'customer') {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-[#C58B68]/30 bg-[#C58B68]/10 text-[#C58B68]">
          <Database className="h-5 w-5" />
        </div>
        <h2 className="mt-5 font-display text-2xl font-semibold text-[#F5F0E8]">
          {title || 'Online ordering is being prepared'}
        </h2>
        <p className="mt-2.5 text-sm leading-relaxed text-[#AAA4A0]">
          {message ||
            'Our live digital menu is not connected to the database yet. Please ask your server for assistance or check back shortly.'}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/setup"
            className="bg-accent inline-flex min-h-[44px] items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap"
          >
            Database Setup Guide
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            to="/login"
            className="inline-flex min-h-[44px] items-center rounded-lg border border-[#3F393D] bg-[#111112] px-5 py-2.5 text-sm font-medium text-[#F5F0E8] transition-colors hover:bg-[#242225] whitespace-nowrap"
          >
            Staff Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#C58B68]/35 bg-[#1C1B1D] p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#C58B68]/30 bg-[#C58B68]/12 text-[#C58B68]">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-lg font-semibold text-[#F5F0E8]">
              {title || 'Supabase credentials required'}
            </h3>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#AAA4A0]">
              {message ||
                'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment and run the SQL scripts in your Supabase SQL Editor. No simulated data is displayed while disconnected.'}
            </p>
          </div>
        </div>
        <Link
          to="/setup"
          className="bg-accent inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap"
        >
          View Setup Steps
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
