import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { SupabaseNotice } from '../ui/SupabaseNotice';

export function ProtectedRoute({
  children,
  requireAdmin = false,
}: {
  children: React.ReactNode;
  requireAdmin?: boolean;
}) {
  const { isConfigured, loading, isStaff, isAdmin } = useAuth();
  const location = useLocation();

  if (!isConfigured) {
    return (
      <div className="min-h-screen bg-[#111112] px-4 py-12 sm:px-6">
        <div className="mx-auto max-w-2xl">
          <SupabaseNotice
            audience="staff"
            title="Connect Supabase to access staff dashboard"
            message="Staff login and management routes require a live Supabase project with Authentication, PostgreSQL tables, and RLS policies configured. Follow the setup guide to connect your database."
          />
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#111112]">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#2D2A2E] border-t-[#C58B68]" />
          <p className="mt-3 text-sm text-[#AAA4A0]">Verifying staff session...</p>
        </div>
      </div>
    );
  }

  if (!isStaff) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div className="min-h-screen bg-[#111112] px-4 py-16">
        <div className="mx-auto max-w-md rounded-xl border border-[#2D2A2E] bg-[#1C1B1D] p-8 text-center">
          <h1 className="font-display text-2xl font-semibold text-[#F5F0E8]">
            Admin access required
          </h1>
          <p className="mt-2 text-sm text-[#AAA4A0]">
            Your staff account does not have permission to edit restaurant configuration or catalog settings.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
