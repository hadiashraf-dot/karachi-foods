import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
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
    <div className="flex min-h-screen flex-col justify-center bg-[#0B0B0D] px-4 py-12 text-[#F5F5F4] sm:px-6">
      <div className="mx-auto w-full max-w-md">
        <Link
          to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#A1A1AA] transition-colors hover:text-[#F5F5F4]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {branding.restaurantName} Menu
        </Link>

        <div className="mt-6 rounded-3xl border border-[#27272E] bg-[#141417] p-7 shadow-2xl sm:p-8">
          <div className="flex items-center gap-3.5">
            {branding.logoUrl ? (
              <img
                src={branding.logoUrl}
                alt={branding.restaurantName}
                className="h-12 w-12 rounded-xl border border-[#27272E] bg-[#0F0F12] object-cover"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[rgba(var(--accent-rgb),0.3)] bg-[rgba(var(--accent-rgb),0.12)] text-[var(--accent)]">
                <Lock className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-accent truncate text-xs font-semibold uppercase tracking-wider">
                Staff Portal
              </p>
              <h1 className="truncate font-display text-xl font-semibold text-[#F5F5F4]">
                {branding.restaurantName}
              </h1>
            </div>
          </div>

          <p className="mt-4 text-sm text-[#A1A1AA]">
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
                <label htmlFor="login-email" className="block text-sm font-medium text-[#F5F5F4]">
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
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#27272E] bg-[#0F0F12] px-3.5 text-sm text-[#F5F5F4] placeholder:text-[#71717A] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[rgba(var(--accent-rgb),0.2)]"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-[#F5F5F4]"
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
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#27272E] bg-[#0F0F12] px-3.5 text-sm text-[#F5F5F4] placeholder:text-[#71717A] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[rgba(var(--accent-rgb),0.2)]"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="bg-accent flex min-h-[48px] w-full items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          )}
        </div>

        <p className="mt-5 text-center text-xs text-[#71717A]">
          Need setup help?{' '}
          <Link to="/setup" className="text-accent font-medium hover:underline">
            View installation &amp; Supabase guide
          </Link>
        </p>
      </div>
    </div>
  );
}
