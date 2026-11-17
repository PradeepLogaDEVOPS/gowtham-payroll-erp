'use client';

import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { cn } from '@/lib/utils';

export default function AppShellLayout({ children }: { children: ReactNode }) {
  const { user, userDoc, loading } = useAuth();
  const router = useRouter();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const handleToggleSidebar = useCallback(() => {
    setSidebarCollapsed((v) => !v);
  }, []);

  const handleNavigateSidebar = useCallback(() => {
    setMobileSidebarOpen(false);
  }, []);

  const handleOpenMobileSidebar = useCallback(() => {
    setMobileSidebarOpen(true);
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      const hasCookie = typeof document !== 'undefined' && document.cookie.includes('__session=');
      if (!hasCookie) {
        router.replace('/login');
      }
    }
  }, [loading, user, router]);

  const hasSessionCookie = typeof document !== 'undefined' && document.cookie.includes('__session=');

  if (loading || (!user && hasSessionCookie)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="h-10 w-10 rounded-xl bg-slate-900 flex items-center justify-center">
            <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
          </div>
          <p className="text-slate-500 text-sm">Loading Gowtham Enterprises Payroll ERP…</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  if (userDoc && !userDoc.isActive) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md bg-white border border-slate-200 rounded-xl p-6 text-center">
          <h1 className="text-lg font-semibold text-slate-900">Access restricted</h1>
          <p className="text-sm text-slate-500 mt-2">
            Your account is signed in, but your profile has been deactivated. Please contact a Super Admin.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Sidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onToggle={handleToggleSidebar}
        onNavigate={handleNavigateSidebar}
      />

      {mobileSidebarOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 bg-black/50 z-30 md:hidden"
          onClick={handleNavigateSidebar}
        />
      ) : null}

      <div
        className={cn(
          'flex flex-col min-h-screen transition-[margin] duration-300',
          sidebarCollapsed ? 'md:ml-16' : 'md:ml-64'
        )}
      >
        <Header onMenuClick={handleOpenMobileSidebar} />
        <main className="flex-1 p-4 sm:p-6">{children}</main>
        <footer className="py-3 px-6 border-t border-slate-100 bg-white">
          <p className="text-slate-400 text-xs text-center">
            © {new Date().getFullYear()} Qelanto Technologies · Gowtham Enterprises Payroll ERP
          </p>
        </footer>
      </div>
    </div>
  );
}
