'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { Bell, LogOut, User, ChevronDown, Menu, ChevronRight } from 'lucide-react';
import React, { useState, useRef, useEffect, memo, useMemo, useCallback } from 'react';
import { toast } from '@/components/ui/use-toast';
import { ROLE_LABELS } from '@/lib/auth/roles';

/* ── Route → readable label map ── */
const SEGMENT_LABELS: Record<string, string> = {
  dashboard:   'Dashboard',
  clients:     'Client Management',
  employees:   'Employee Management',
  attendance:  'Attendance',
  salary:      'Salary Structure',
  payroll:     'Payroll Processing',
  payslips:    'Payslips',
  deductions:  'Deductions',
  reports:     'Reports',
  users:       'User Management',
  settings:    'Settings',
  'audit-logs':'Audit Logs',
};

function useBreadcrumbs(pathname: string) {
  return useMemo(() => {
    const parts = pathname.split('/').filter(Boolean);
    return parts.map((seg, idx) => {
      const href = '/' + parts.slice(0, idx + 1).join('/');
      const label = SEGMENT_LABELS[seg] || seg.replace(/-/g, ' ');
      return { href, label, isLast: idx === parts.length - 1 };
    });
  }, [pathname]);
}

const UserDropdown = memo(function UserDropdown({
  userDoc,
  logout,
}: {
  userDoc: any;
  logout: () => Promise<void>;
}) {
  const router = useRouter();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dropdownOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [dropdownOpen]);

  const handleLogout = useCallback(async () => {
    setDropdownOpen(false);
    try {
      await logout();
      router.replace('/login');
    } catch {
      toast({ variant: 'destructive', title: 'Sign out failed', description: 'Please try again.' });
    }
  }, [logout, router]);

  const displayName = useMemo(() => userDoc?.displayName || userDoc?.email || 'User', [userDoc?.displayName, userDoc?.email]);
  const roleLabel   = useMemo(() => userDoc?.role ? (ROLE_LABELS as Record<string, string>)[userDoc.role] || 'Unprovisioned' : 'Unprovisioned', [userDoc?.role]);
  const initials    = useMemo(() => displayName.charAt(0).toUpperCase(), [displayName]);

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setDropdownOpen((prev) => !prev)}
        className="flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-lg hover:bg-slate-100 transition-colors"
        type="button"
        aria-haspopup="true"
        aria-expanded={dropdownOpen}
      >
        {/* Avatar */}
        <div
          className="h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
          style={{ background: '#14263F' }}
        >
          {initials}
        </div>
        <div className="hidden sm:block text-left">
          <p className="text-[#253247] text-xs font-semibold leading-tight truncate max-w-[120px]">
            {displayName}
          </p>
          <p className="text-slate-400 text-[11px] leading-tight">{roleLabel}</p>
        </div>
        <ChevronDown
          className={`h-3 w-3 text-slate-400 hidden sm:block transition-transform duration-150 ${
            dropdownOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {dropdownOpen && (
        <div
          className="absolute right-0 top-full mt-2 w-56 bg-white rounded-xl shadow-brand-lg border border-slate-100 py-1 z-50 animate-slide-in"
          role="menu"
        >
          {/* User info */}
          <div className="px-4 py-3 border-b border-slate-50">
            <p className="text-[#14263F] text-sm font-semibold truncate">{displayName}</p>
            <p className="text-slate-400 text-xs truncate">{userDoc?.email}</p>
            <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[rgba(197,164,109,0.12)] text-[#C5A46D] border border-[rgba(197,164,109,0.3)]">
              {roleLabel}
            </span>
          </div>
          {/* Profile link */}
          <button
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-600 hover:bg-slate-50 transition-colors"
            onClick={() => { setDropdownOpen(false); router.push('/settings'); }}
            type="button"
            role="menuitem"
          >
            <User className="h-4 w-4 text-slate-400" />
            Profile &amp; Settings
          </button>
          <div className="border-t border-slate-50 mt-1">
            <button
              className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 transition-colors"
              onClick={handleLogout}
              type="button"
              role="menuitem"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

export const Header = memo(function Header({ onMenuClick }: { onMenuClick: () => void }) {
  const pathname = usePathname();
  const { userDoc, logout } = useAuth();
  const router = useRouter();

  const breadcrumbs = useBreadcrumbs(pathname);

  return (
    <header
      className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 flex items-center justify-between px-4 sm:px-6"
      style={{ boxShadow: '0 1px 3px rgba(20,38,63,0.06)' }}
    >
      {/* Left — menu button + breadcrumbs */}
      <div className="flex items-center gap-3 min-w-0">
        {/* Mobile hamburger */}
        <button
          onClick={onMenuClick}
          className="md:hidden p-2 rounded-lg hover:bg-slate-100 text-slate-500 shrink-0"
          aria-label="Open navigation"
          type="button"
        >
          <Menu className="h-5 w-5" />
        </button>

        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 min-w-0">
          <img
            src="/gowtham-ge-logo.png"
            alt="Gowtham Enterprises"
            className="h-8 w-auto object-contain shrink-0"
          />
          {breadcrumbs.length > 0 && (
            <>
              <span className="text-slate-400 text-xs font-medium hidden sm:inline shrink-0">
                GE ERP
              </span>
              {breadcrumbs.map((crumb) => (
                <React.Fragment key={crumb.href}>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-300 shrink-0 hidden sm:inline" />
                  {crumb.isLast ? (
                    <h1
                      className="text-[#14263F] font-semibold text-sm leading-tight truncate"
                      aria-current="page"
                    >
                      {crumb.label}
                    </h1>
                  ) : (
                    <button
                      type="button"
                      onClick={() => router.push(crumb.href)}
                      className="text-slate-500 hover:text-[#14263F] text-xs font-medium transition-colors truncate hidden sm:inline"
                    >
                      {crumb.label}
                    </button>
                  )}
                </React.Fragment>
              ))}
              {/* Mobile: show only page title */}
              <h1 className="text-[#14263F] font-semibold text-sm sm:hidden truncate">
                {breadcrumbs[breadcrumbs.length - 1]?.label}
              </h1>
            </>
          )}
        </nav>
      </div>

      {/* Right — actions */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Dev mode pill */}
        <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold select-none">
          <span className="relative flex h-1.5 w-1.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-amber-500" />
          </span>
          Local Dev
        </div>

        {/* Notifications bell */}
        <button
          className="p-2 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 relative transition-colors"
          title="Notifications"
          type="button"
          aria-label="Notifications"
        >
          <Bell className="h-4.5 w-4.5" style={{ width: '18px', height: '18px' }} />
        </button>

        {/* Profile dropdown */}
        <UserDropdown userDoc={userDoc} logout={logout} />
      </div>
    </header>
  );
});
