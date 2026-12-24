import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { SupabaseNotice } from '../../components/ui/SupabaseNotice';
import { DEFAULT_RESTAURANT_SLUG } from '../../lib/format';

export function LoginPage() {
  const { signIn, isStaff, isConfigured, loading } = useAuth();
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
    <div className="flex min-h-screen flex-col justify-center bg-[#FAF7F2] px-4 py-12 sm:px-6">
      <div className="mx-auto w-full max-w-md">
        <Link
          to={`/menu/${DEFAULT_RESTAURANT_SLUG}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6B584C] hover:text-[#2C1C14]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Karachi Foods Menu
        </Link>

        <div className="mt-6 rounded-3xl border border-[#E6DDD1] bg-white p-7 shadow-sm sm:p-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F8F3EE] text-[#79523D]">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-semibold text-[#2C1C14]">
            Staff Portal Login
          </h1>
          <p className="mt-1 text-sm text-[#6B584C]">
            DineFlow Pakistan · Karachi Foods Management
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
                <label htmlFor="login-email" className="block text-sm font-medium text-[#2C1C14]">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="staff@karachifoods.pk"
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm text-[#2C1C14] placeholder:text-[#8E7C70] focus:border-[#79523D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#79523D]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-[#2C1C14]"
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
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 text-sm text-[#2C1C14] placeholder:text-[#8E7C70] focus:border-[#79523D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#79523D]/15"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[#EBCACA] bg-[#FDF2F2] p-3 text-sm text-[#9B2C2C]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#79523D] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#664432] disabled:opacity-60"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          )}
        </div>

        <p className="mt-5 text-center text-xs text-[#6B584C]">
          Need setup help?{' '}
          <Link to="/setup" className="font-medium text-[#79523D] hover:underline">
            View installation & Supabase guide
          </Link>
        </p>
      </div>
    </div>
  );
}
