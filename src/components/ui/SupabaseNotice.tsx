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
      <div className="mx-auto max-w-xl rounded-2xl border border-[#E6DDD1] bg-white p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#F8F3EE] text-[#79523D]">
          <Database className="h-6 w-6" />
        </div>
        <h2 className="mt-4 font-display text-2xl font-semibold text-[#2C1C14]">
          {title || 'Online ordering is being prepared'}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#6B584C]">
          {message ||
            'Our live digital menu is not connected to the database yet. Please ask your server for assistance or check back shortly.'}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/setup"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#79523D] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#664432] whitespace-nowrap"
          >
            Database Setup Guide
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            to="/login"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-[#E6DDD1] bg-white px-5 py-2.5 text-sm font-medium text-[#2C1C14] transition-colors hover:bg-[#F3EDE3] whitespace-nowrap"
          >
            Staff Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#DECBB8] bg-[#F8F3EE] p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#79523D]">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-lg font-semibold text-[#2C1C14]">
              {title || 'Supabase credentials required'}
            </h3>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#6B584C]">
              {message ||
                'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment and run supabase/schema.sql in your Supabase SQL Editor. No simulated data is displayed while disconnected.'}
            </p>
          </div>
        </div>
        <Link
          to="/setup"
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#79523D] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#664432] whitespace-nowrap"
        >
          View Setup Steps
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
