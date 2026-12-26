import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, ShieldCheck, AlertCircle } from 'lucide-react';
import { signInStaff } from '../../services/staffService';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { isSupabaseConfigured } from '../../services/supabase';
import { DEFAULT_RESTAURANT_SLUG } from '../../lib/format';
import { HERO_FOOD_IMAGE } from '../../components/ui/FoodImage';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { refreshProfile } = useAuth();
  const { branding } = useBranding();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = (location.state as { from?: string } | null)?.from || '/dashboard';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await signInStaff(email, password);
      await refreshProfile();
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[#FFFFFF] lg:grid-cols-12">
      {/* Form Column */}
      <div className="flex flex-col justify-between px-6 py-8 sm:px-12 lg:col-span-5">
        <div className="flex items-center justify-between">
          <Link
            to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5C635C] transition hover:text-[#244B32]"
          >
            <ArrowLeft className="h-4 w-4" />
            Customer Menu
          </Link>
        </div>

        <div className="mx-auto w-full max-w-sm py-12">
          <div className="mb-6 flex items-center gap-3">
            {branding.logoUrl ? (
              <img
                src={branding.logoUrl}
                alt={branding.restaurantName}
                className="h-11 w-11 rounded-xl border border-[#E5EDE3] object-cover"
              />
            ) : (
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#244B32] font-heading text-lg font-semibold text-white">
                {(branding.restaurantName || 'K').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div>
              <p className="font-heading text-lg font-semibold text-[#252A25]">
                {branding.restaurantName}
              </p>
              <p className="text-xs text-[#747B74]">Staff &amp; Admin Portal</p>
            </div>
          </div>

          <h1 className="font-heading text-2xl font-semibold text-[#252A25]">Sign in</h1>
          <p className="mt-1.5 text-sm text-[#747B74]">
            Manage kitchen orders, waiter calls, payments, menu items, and customer campaigns.
          </p>

          {!isSupabaseConfigured && (
            <div className="mt-5 space-y-2 rounded-xl border border-[#F3DFB1] bg-[#FEF7E6] p-3.5 text-xs text-[#8A5A10]">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Supabase is not connected yet. Configure <code>VITE_SUPABASE_URL</code> and{' '}
                  <code>VITE_SUPABASE_ANON_KEY</code> to enable staff sign-in.
                </span>
              </div>
              <Link
                to="/setup"
                className="inline-flex font-semibold text-[#244B32] underline underline-offset-2 hover:text-[#548B55]"
              >
                Open Database Setup Guide →
              </Link>
            </div>
          )}

          {error && (
            <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#F3CACA] bg-[#FDF1F1] p-3 text-xs text-[#9F2B2B]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#5C635C]">
                Staff Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@karachifoods.pk"
                className="w-full rounded-xl border border-[#E5EDE3] bg-[#F3F8F1]/40 px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#5C635C]">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-xl border border-[#E5EDE3] bg-[#F3F8F1]/40 px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
              />
            </div>

            <button
              type="submit"
              disabled={loading || !isSupabaseConfigured}
              className="btn-accent mt-2 flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-medium shadow-sm"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                'Sign In to Console'
              )}
            </button>
          </form>
        </div>

        <p className="flex items-center gap-1.5 text-xs text-[#747B74]">
          <ShieldCheck className="h-4 w-4 text-[#548B55]" />
          Protected by role-based Supabase authentication.
        </p>
      </div>

      {/* Bright Editorial Photo Column */}
      <div className="relative hidden overflow-hidden bg-[#F3F8F1] lg:col-span-7 lg:block">
        <img
          src={HERO_FOOD_IMAGE}
          alt={branding.restaurantName}
          className="h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#244B32]/80 via-[#244B32]/15 to-transparent" />
        <div className="absolute inset-x-10 bottom-10 max-w-lg text-white">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-[#D5E6D2]">
            Live Kitchen &amp; Table Operations
          </p>
          <h2 className="mt-2 font-heading text-3xl font-semibold leading-tight">
            Fresh hospitality backed by fast, organized service.
          </h2>
        </div>
      </div>
    </div>
  );
}
