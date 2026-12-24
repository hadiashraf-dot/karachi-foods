import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { HERO_FOOD_IMAGE } from '../../components/ui/FoodImage';
import { SupabaseNotice } from '../../components/ui/SupabaseNotice';
import { DEFAULT_RESTAURANT_SLUG } from '../../lib/format';

export function LoginPage() {
  const { signIn, isStaff, isConfigured, loading } = useAuth();
  const { branding } = useBranding();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || '/dashboard';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loading && isStaff) {
    return <Navigate to={from} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      await signIn(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[#111112] text-[#F5F0E8] lg:grid-cols-12">
      {/* Editorial Atmospheric Photo Column (Desktop) */}
      <div className="relative hidden overflow-hidden border-r border-[#2D2A2E] lg:col-span-6 lg:block xl:col-span-7">
        <img
          src={HERO_FOOD_IMAGE}
          alt={branding.restaurantName}
          className="h-full w-full object-cover"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(17,17,18,0.45) 0%, rgba(17,17,18,0.28) 45%, rgba(17,17,18,0.88) 100%)',
          }}
        />
        <div className="absolute inset-x-0 bottom-0 p-10 xl:p-14">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-copper">
            House Operations Portal
          </p>
          <h2 className="mt-2 font-display text-4xl font-semibold leading-tight text-[#F5F0E8] xl:text-5xl">
            {branding.restaurantName}
          </h2>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-[#E8E0D5]/85">
            {branding.tagline ||
              'Live kitchen workflow, guest records, table QR ordering, and house analytics in one refined workspace.'}
          </p>
        </div>
      </div>

      {/* Sign-In Form Column */}
      <div className="flex flex-col justify-center px-5 py-12 sm:px-10 lg:col-span-6 xl:col-span-5">
        <div className="mx-auto w-full max-w-md">
          <Link
            to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#AAA4A0] transition-colors hover:text-[#F5F0E8]"
          >
            <ArrowLeft className="h-4 w-4 text-copper" />
            Back to {branding.restaurantName} Menu
          </Link>

          <div className="mt-6 rounded-2xl border border-[#2D2A2E] bg-[#1C1B1D] p-7 shadow-2xl sm:p-8">
            <div className="flex items-center gap-3.5">
              {branding.logoUrl ? (
                <img
                  src={branding.logoUrl}
                  alt={branding.restaurantName}
                  className="h-12 w-12 rounded-xl border border-[#3F393D] bg-[#111112] object-cover"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-copper-soft bg-copper-soft text-copper">
                  <Lock className="h-5 w-5" />
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold uppercase tracking-[0.18em] text-copper">
                  Staff Portal
                </p>
                <h1 className="truncate font-display text-2xl font-semibold text-[#F5F0E8]">
                  {branding.restaurantName}
                </h1>
              </div>
            </div>

            <p className="mt-4 text-sm text-[#AAA4A0]">
              Sign in with your authorized staff account to manage kitchen orders, menu, and settings.
            </p>

            {!isConfigured ? (
              <div className="mt-6">
                <SupabaseNotice
                  audience="staff"
                  title="Supabase is not connected"
                  message="Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable staff authentication."
                />
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-sm font-medium text-[#F5F0E8]">
                    Email Address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@restaurant.com"
                    className="ring-accent mt-1.5 min-h-[46px] w-full rounded-xl border border-[#2D2A2E] bg-[#111112] px-3.5 text-sm text-[#F5F0E8] placeholder:text-[#7D7672] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-sm font-medium text-[#F5F0E8]"
                  >
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="ring-accent mt-1.5 min-h-[46px] w-full rounded-xl border border-[#2D2A2E] bg-[#111112] px-3.5 text-sm text-[#F5F0E8] placeholder:text-[#7D7672] focus:outline-none"
                  />
                </div>

                {error && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-sm text-rose-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="bg-accent flex min-h-[48px] w-full items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold tracking-wide text-accent-ink transition-colors disabled:opacity-60"
                >
                  {submitting ? 'Signing in...' : 'Sign In'}
                </button>
              </form>
            )}
          </div>

          <p className="mt-5 text-center text-xs text-[#7D7672]">
            Need setup help?{' '}
            <Link to="/setup" className="font-semibold text-copper hover:underline">
              View installation &amp; Supabase guide
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
