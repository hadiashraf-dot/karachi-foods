import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, LogIn } from 'lucide-react';
import { DEFAULT_RESTAURANT_SLUG } from '../lib/format';
import { DatabaseSetupGuide } from '../components/setup/DatabaseSetupGuide';

export function SetupGuidePage() {
  return (
    <div className="min-h-screen bg-[#FAFDF9] pb-16 text-[#252A25]">
      <header className="sticky top-0 z-20 border-b border-[#E5EDE3] bg-[#FFFFFF]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5C635C] transition hover:text-[#244B32]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Menu
          </Link>
          <span className="font-heading text-base font-semibold text-[#252A25]">
            Database Setup
          </span>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#244B32] hover:bg-[#F3F8F1]"
          >
            <LogIn className="h-3.5 w-3.5" />
            Staff Login
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="mb-6">
          <h1 className="font-heading text-2xl font-semibold text-[#252A25] sm:text-3xl">
            Database Setup &amp; Connection Guide
          </h1>
          <p className="mt-1.5 text-sm text-[#5C635C]">
            Connect your Supabase project safely, check migration readiness, and keep existing
            restaurant records untouched.
          </p>
        </div>
        <DatabaseSetupGuide />
      </main>
    </div>
  );
}
