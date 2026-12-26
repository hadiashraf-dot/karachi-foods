import React from 'react';
import { Navigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { isSupabaseConfigured } from '../../services/supabase';
import { getEnvVarStatuses } from '../../services/diagnosticsService';
import { ArrowRight, Database, Loader2, ShieldAlert } from 'lucide-react';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requireAdmin?: boolean;
}

export function ProtectedRoute({ children, requireAdmin = false }: ProtectedRouteProps) {
  const { loading, profile, isAdmin } = useAuth();
  const location = useLocation();

  if (!isSupabaseConfigured) {
    const missing = getEnvVarStatuses()
      .filter((e) => e.required && e.state !== 'configured' && e.state !== 'warning')
      .map((e) => e.name);

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F8F1] px-4 py-10">
        <div className="w-full max-w-lg rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] text-[#8A5A10]">
            <Database className="h-6 w-6" />
          </div>
          <h1 className="font-heading text-xl font-semibold text-[#252A25]">
            Staff Portal Disconnected
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5C635C]">
            Supabase authentication and restaurant records are unavailable because the required
            frontend configuration is missing or invalid:
          </p>
          {missing.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              {missing.map((name) => (
                <code
                  key={name}
                  className="rounded-lg border border-[#F3CACA] bg-[#FDF1F1] px-2.5 py-1 text-xs font-medium text-[#9F2B2B]"
                >
                  {name}
                </code>
              ))}
            </div>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/setup"
              className="btn-accent inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium"
            >
              Open Database Setup Guide
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FFFFFF]">
        <div className="flex items-center gap-3 text-sm font-medium text-[#747B74]">
          <Loader2 className="h-5 w-5 animate-spin text-[#548B55]" />
          Verifying staff session...
        </div>
      </div>
    );
  }

  if (!profile || !profile.is_active) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F8F1] px-4">
        <div className="w-full max-w-md rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] text-[#9F2B2B]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="font-heading text-xl font-semibold text-[#252A25]">Admin Access Required</h1>
          <p className="mt-2 text-sm text-[#747B74]">
            This section is restricted to restaurant administrators. Your current account has{' '}
            <span className="font-medium text-[#252A25]">{profile.role}</span> permissions.
          </p>
          <Link
            to="/dashboard"
            className="btn-accent mt-6 inline-flex rounded-xl px-5 py-2.5 text-sm font-medium"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
