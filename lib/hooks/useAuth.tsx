'use client';

import { useState, useEffect, useCallback, useMemo, createContext, useContext, type ReactNode } from 'react';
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const configured = false;

  const verifyWithServer = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/v1/auth/me', {
        cache: 'no-store',
        credentials: 'same-origin',
        signal,
      });
      if (signal?.aborted) return;

      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (signal?.aborted) return;
        if (json?.ok && json.user && json.user.isActive !== false) {
          const u = json.user;
          const displayName = u.displayName || u.display_name || u.email?.split('@')[0] || 'User';
          setUser({
            id: u.id,
            uid: u.id,
            email: u.email,
            displayName,
            getIdToken: async () => 'session-token',
          });
          setUserDoc({
            uid: u.id,
            email: u.email,
            displayName,
            role: u.role as UserRole,
            assignedClientIds: u.assignedClientIds || [],
            isActive: Boolean(u.isActive),
          });
          return;
        }
      }

      // Unauthenticated, expired, revoked, or deactivated
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('gowtham_erp_auth_user');
        } catch {}
      }
      setUser(null);
      setUserDoc(null);
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) return;
      setUser(null);
      setUserDoc(null);
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  const refreshSession = useCallback(async () => {
    await verifyWithServer();
  }, [verifyWithServer]);

  useEffect(() => {
    const controller = new AbortController();
    verifyWithServer(controller.signal);

    const handleAuthChange = () => {
      verifyWithServer();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(EVENT_AUTH_CHANGE, handleAuthChange);
      window.addEventListener('storage', handleAuthChange);
    }

    return () => {
      controller.abort();
      if (typeof window !== 'undefined') {
        window.removeEventListener(EVENT_AUTH_CHANGE, handleAuthChange);
        window.removeEventListener('storage', handleAuthChange);
      }
    };
  }, [verifyWithServer]);

  const logout = useCallback(async () => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('gowtham_erp_auth_user');
      } catch {}
    }
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    setUser(null);
    setUserDoc(null);
    notifyAuthChange();
  }, []);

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
      router.replace('/login');
    }
  }, [value.loading, value.user, router]);

  return value;
}
