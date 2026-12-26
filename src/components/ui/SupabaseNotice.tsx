import React from 'react';
import { Link } from 'react-router-dom';
import { Database, ArrowRight } from 'lucide-react';

interface SupabaseNoticeProps {
  title?: string;
  description?: string;
}

export function SupabaseNotice({
  title = 'Database connection needed',
  description = 'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment variables and run the SQL migrations in Supabase.',
}: SupabaseNoticeProps) {
  return (
    <div className="mx-auto my-12 max-w-xl rounded-2xl border border-[#E5EDE3] bg-[#F3F8F1] p-8 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D5E6D2] bg-[#FFFFFF] text-[#244B32]">
        <Database className="h-6 w-6" />
      </div>
      <h2 className="font-heading text-xl font-semibold text-[#252A25]">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-[#5C635C]">{description}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/setup"
          className="btn-accent inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium"
        >
          Open Setup Guide
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
