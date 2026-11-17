'use client';

import { useState, useEffect, useCallback, useMemo, createContext, useContext, type ReactNode } from 'react';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import type { UserRole } from '@/lib/types/domain';

export type { UserRole };

export interface UserDoc {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  assignedClientIds: string[];
  isActive: boolean;
}

export interface AuthUser {
  id: string;
  uid: string;
  email?: string;
  displayName?: string;
  getIdToken: () => Promise<string>;
}

export const EVENT_AUTH_CHANGE = 'gowtham_erp_auth_change';

export function notifyAuthChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(EVENT_AUTH_CHANGE));
  }
}

interface AuthContextValue {
  user: AuthUser | null;
  userDoc: UserDoc | null;
  loading: boolean;
  configured: boolean;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  userDoc: null,
  loading: true,
  configured: false,
  logout: async () => {},
  refreshSession: async () => {},
});

function getInitialAuth(): { user: AuthUser | null; userDoc: UserDoc | null } {
  if (typeof document === 'undefined') return { user: null, userDoc: null };
  const hasCookie = document.cookie.includes('__session=') || document.cookie.includes('sb-');
  if (!hasCookie) return { user: null, userDoc: null };

  let storedUser: any = null;
  try {
    const raw = localStorage.getItem('gowtham_erp_auth_user');
    if (raw) storedUser = JSON.parse(raw);
  } catch {}

  const uid = storedUser?.uid || storedUser?.id || 'admin-local';
  const email = storedUser?.email || 'admin@gowtham.local';
  const displayName = storedUser?.displayName || storedUser?.display_name || email.split('@')[0];
  const role = (storedUser?.role as UserRole) || 'superAdmin';
  const assignedClientIds = storedUser?.assignedClientIds || [];

  return {
    user: {
      id: uid,
      uid,
      email,
      displayName,
      getIdToken: async () => 'session-token',
    },
    userDoc: {
      uid,
      email,
      displayName,
      role,
      assignedClientIds,
      isActive: true,
    },
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const configured = isSupabaseConfigured();

  const loadUserProfile = useCallback(async (userId: string, userEmail: string) => {
    if (configured) {
      try {
        const supabase = getSupabaseBrowserClient();
        const { data: profile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .single();

        const { data: clientAccess } = await supabase
          .from('user_client_access')
          .select('client_id')
          .eq('user_id', userId);

        if (profile) {
          setUserDoc({
            uid: profile.id,
            email: profile.email || userEmail,
            displayName: profile.display_name || userEmail.split('@')[0],
            role: profile.role as UserRole,
            assignedClientIds: clientAccess ? clientAccess.map((c: { client_id: string }) => c.client_id) : [],
            isActive: profile.is_active !== false,
          });
          return;
        }
      } catch {
        // Fall back below
      }
    }

    // High-speed local ERP backend check with 2s timeout
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const res = await fetch('/api/v1/auth/me', { signal: controller.signal });
      clearTimeout(timeoutId);
      if (res.ok) {
        const json = await res.json();
        if (json.ok && json.user) {
          setUserDoc({
            uid: json.user.id,
            email: json.user.email || userEmail,
            displayName: json.user.displayName || userEmail.split('@')[0],
            role: (json.user.role as UserRole) || 'superAdmin',
            assignedClientIds: json.user.assignedClientIds || [],
            isActive: json.user.isActive !== false,
          });
          return;
        }
      }
    } catch {
      // Fall back below
    }

    // Instant local userDoc
    setUserDoc((prev) => prev || {
      uid: userId,
      email: userEmail,
      displayName: userEmail.split('@')[0],
      role: 'superAdmin',
      assignedClientIds: [],
      isActive: true,
    });
  }, [configured]);

  const refreshSession = useCallback(async () => {
    try {
      const hasSessionCookie = typeof document !== 'undefined' && (document.cookie.includes('__session=') || document.cookie.includes('sb-'));
      if (!hasSessionCookie) {
        setUser(null);
        setUserDoc(null);
        setLoading(false);
        return;
      }

      // 1. If Supabase configured, check session
      if (configured) {
        try {
          const supabase = getSupabaseBrowserClient();
          const { data: { session } } = await supabase.auth.getSession();
          if (session?.user) {
            const authUser: AuthUser = {
              id: session.user.id,
              uid: session.user.id,
              email: session.user.email,
              getIdToken: async () => session.access_token,
            };
            setUser(authUser);
            await loadUserProfile(session.user.id, session.user.email || '');
            setLoading(false);
            return;
          }
        } catch {
          // fall through to local session
        }
      }

      // 2. Local session recovery (Immediate, <2ms)
      let storedUser: any = null;
      if (typeof window !== 'undefined') {
        try {
          const raw = localStorage.getItem('gowtham_erp_auth_user');
          if (raw) storedUser = JSON.parse(raw);
        } catch {}
      }

      const uid = storedUser?.uid || storedUser?.id || 'admin-local';
      const email = storedUser?.email || 'admin@gowtham.local';
      const displayName = storedUser?.displayName || storedUser?.display_name || email.split('@')[0];
      const role = (storedUser?.role as UserRole) || 'superAdmin';
      const assignedClientIds = storedUser?.assignedClientIds || [];

      setUser({
        id: uid,
        uid,
        email,
        displayName,
        getIdToken: async () => 'admin-token',
      });

      setUserDoc({
        uid,
        email,
        displayName,
        role,
        assignedClientIds,
        isActive: true,
      });

      // Quick verify with /api/v1/auth/me in background
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 1500);
        const res = await fetch('/api/v1/auth/me', { signal: controller.signal });
        clearTimeout(timeoutId);
        if (res.ok) {
          const json = await res.json();
          if (json.ok && json.user) {
            setUserDoc({
              uid: json.user.id,
              email: json.user.email,
              displayName: json.user.displayName,
              role: json.user.role,
              assignedClientIds: json.user.assignedClientIds || [],
              isActive: json.user.isActive,
            });
          }
        } else if (res.status === 401) {
          // Explicitly unauthorized - clear session
          document.cookie = '__session=; path=/; max-age=0; SameSite=Strict';
          if (typeof window !== 'undefined') {
            localStorage.removeItem('gowtham_erp_auth_user');
          }
          setUser(null);
          setUserDoc(null);
        }
      } catch {}
    } catch {
      // Keep existing user if any
    } finally {
      setLoading(false);
    }
  }, [configured, loadUserProfile]);

  useEffect(() => {
    const init = getInitialAuth();
    if (init.user) {
      setUser(init.user);
      setUserDoc(init.userDoc);
      setLoading(false);
    }
    refreshSession();

    let subscription: { unsubscribe: () => void } | null = null;
    if (configured) {
      try {
        const supabase = getSupabaseBrowserClient();
        const { data } = supabase.auth.onAuthStateChange((_event, session) => {
          if (session?.user) {
            const authUser: AuthUser = {
              id: session.user.id,
              uid: session.user.id,
              email: session.user.email,
              getIdToken: async () => session.access_token,
            };
            setUser(authUser);
            loadUserProfile(session.user.id, session.user.email || '');
          } else {
            const hasSessionCookie = typeof document !== 'undefined' && document.cookie.includes('__session=');
            if (!hasSessionCookie) {
              setUser(null);
              setUserDoc(null);
            }
          }
        });
        subscription = data.subscription;
      } catch {}
    }

    const handleAuthChange = () => {
      refreshSession();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(EVENT_AUTH_CHANGE, handleAuthChange);
      window.addEventListener('storage', handleAuthChange);
    }

    return () => {
      subscription?.unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener(EVENT_AUTH_CHANGE, handleAuthChange);
        window.removeEventListener('storage', handleAuthChange);
      }
    };
  }, [configured, refreshSession, loadUserProfile]);

  const logout = useCallback(async () => {
    document.cookie = '__session=; path=/; max-age=0; SameSite=Strict';
    if (typeof window !== 'undefined') {
      localStorage.removeItem('gowtham_erp_auth_user');
    }
    if (configured) {
      try {
        const supabase = getSupabaseBrowserClient();
        await supabase.auth.signOut();
      } catch {}
    }
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST' });
    } catch {}
    setUser(null);
    setUserDoc(null);
    notifyAuthChange();
  }, [configured]);

  const authValue = useMemo(
    () => ({ user, userDoc, loading, configured, logout, refreshSession }),
    [user, userDoc, loading, configured, logout, refreshSession]
  );

  return (
    <AuthContext.Provider value={authValue}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

export function useRequireAuth() {
  const value = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!value.loading && !value.user) {
      const hasCookie = typeof document !== 'undefined' && document.cookie.includes('__session=');
      if (!hasCookie) {
        router.replace('/login');
      }
    }
  }, [value.loading, value.user, router]);

  return value;
}
