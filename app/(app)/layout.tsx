'use client';

import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { cn } from '@/lib/utils';

const SIDEBAR_PREF_KEY = 'ge_sidebar_collapsed';

export default function AppShellLayout({ children }: { children: ReactNode }) {
  const { user, userDoc, loading } = useAuth();
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Hydrate browser-only preferences after mount to guarantee SSR/client parity
  useEffect(() => {
    try {
      setSidebarCollapsed(localStorage.getItem(SIDEBAR_PREF_KEY) === 'true');
    } catch { /* ignore */ }
    setMounted(true);
  }, []);

  const handleToggleSidebar = useCallback(() => {
    setSidebarCollapsed((v) => {
      const next = !v;
      try { localStorage.setItem(SIDEBAR_PREF_KEY, String(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const handleNavigateSidebar = useCallback(() => {
    setMobileSidebarOpen(false);
  }, []);

  const handleOpenMobileSidebar = useCallback(() => {
    setMobileSidebarOpen(true);
  }, []);

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.replace('/login');
    }
  }, [mounted, loading, user, router]);

  if (!mounted || loading || !user) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ background: '#F5F7FA' }}
      >
        <div className="flex flex-col items-center gap-4">
          {/* Logo mark skeleton */}
          <div
            className="h-12 w-12 rounded-xl flex items-center justify-center"
            style={{ background: '#14263F' }}
          >
            <svg
              className="animate-spin h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              style={{ color: '#C5A46D' }}
            >
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
              />
            </svg>
          </div>
          <div className="text-center">
            <p
              className="font-semibold text-sm"
              style={{ color: '#14263F' }}
            >
              Gowtham Enterprises
            </p>
            <p className="text-xs mt-0.5" style={{ color: '#758196' }}>
              Loading your workspace…
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!user) return null;

  if (userDoc && !userDoc.isActive) {
    return (
      <div
        className="min-h-screen flex items-center justify-center p-6"
        style={{ background: '#F5F7FA' }}
      >
        <div
          className="max-w-md bg-white border border-slate-200 rounded-xl p-8 text-center shadow-brand-md"
        >
          <div
            className="h-12 w-12 rounded-full flex items-center justify-center mx-auto mb-4"
            style={{ background: 'rgba(197,164,109,0.1)', border: '1px solid rgba(197,164,109,0.3)' }}
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="#C5A46D" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>
          <h1 className="text-lg font-bold" style={{ color: '#14263F' }}>Access Restricted</h1>
          <p className="text-sm mt-2" style={{ color: '#758196' }}>
            Your account is deactivated. Please contact a Super Admin.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <Sidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onToggle={handleToggleSidebar}
        onNavigate={handleNavigateSidebar}
      />

      {/* Mobile overlay */}
      {mobileSidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 bg-black/40 z-30 md:hidden backdrop-blur-sm"
          onClick={handleNavigateSidebar}
        />
      )}

      {/* Main content area */}
      <div
        className={cn(
          'flex flex-col min-h-screen',
          sidebarCollapsed ? 'md:ml-16' : 'md:ml-64',
          'print:ml-0'
        )}
      >
        <Header onMenuClick={handleOpenMobileSidebar} />

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto print:p-0 print:max-w-none">
          {children}
        </main>

        <footer
          className="py-3 px-6 border-t border-slate-200 bg-white"
        >
          <p className="text-xs text-center text-slate-500 font-medium">
            © {new Date().getFullYear()} Gowtham Enterprises · Facility Payroll ERP · Developed by Qelanto Technologies
          </p>
        </footer>
      </div>
    </div>
  );
}
