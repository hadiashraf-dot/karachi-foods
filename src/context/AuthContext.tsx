import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { isSupabaseConfigured, supabase, getReadableError } from '../services/supabase';
import { fetchStaffProfile, signInStaff, signOutStaff } from '../services/staffService';
import type { StaffProfile } from '../types/database';

interface AuthContextValue {
  profile: StaffProfile | null;
  loading: boolean;
  error: string | null;
  isConfigured: boolean;
  isStaff: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(null);

  const loadProfileForUser = useCallback(async (userId: string | undefined) => {
    if (!userId || !isSupabaseConfigured) {
      setProfile(null);
      setLoading(false);
      return;
    }
    try {
      setError(null);
      const data = await fetchStaffProfile(userId);
      if (data && data.is_active) {
        setProfile(data);
      } else {
        setProfile(null);
      }
    } catch (err) {
      setError(getReadableError(err, 'Unable to verify staff profile.'));
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      void loadProfileForUser(data.session?.user?.id);
    });

    const { data: subscriptionData } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      void loadProfileForUser(session?.user?.id);
    });

    return () => {
      active = false;
      subscriptionData.subscription.unsubscribe();
    };
  }, [loadProfileForUser]);

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null);
    setLoading(true);
    try {
      const nextProfile = await signInStaff(email, password);
      setProfile(nextProfile);
    } catch (err) {
      const msg = getReadableError(err, 'Sign-in failed. Please check your credentials.');
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    await signOutStaff();
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.getUser();
    await loadProfileForUser(data.user?.id);
  }, [loadProfileForUser]);

  const value = useMemo<AuthContextValue>(
    () => ({
      profile,
      loading,
      error,
      isConfigured: isSupabaseConfigured,
      isStaff: Boolean(profile && profile.is_active),
      isAdmin: Boolean(profile && profile.is_active && (profile.role === 'admin' || profile.role === 'super_admin')),
      isSuperAdmin: Boolean(profile && profile.is_active && profile.role === 'super_admin'),
      signIn,
      signOut,
      refreshProfile,
    }),
    [profile, loading, error, signIn, signOut, refreshProfile]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
