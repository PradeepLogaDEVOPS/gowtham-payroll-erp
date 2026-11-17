'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { Bell, LogOut, User, ChevronDown, Menu } from 'lucide-react';
import React, { useState, useRef, useEffect, memo } from 'react';
import { toast } from '@/components/ui/use-toast';
import { ROLE_LABELS } from '@/lib/auth/roles';

const PAGE_TITLES: Record<string, string> = {
  dashboard: 'Dashboard',
  clients: 'Client Companies',
  employees: 'Employee Management',
  attendance: 'Attendance Management',
  salary: 'Salary Management',
  payroll: 'Payroll Management',
  reports: 'Reports & Payslips',
  settings: 'Settings & Configuration',
};

export const Header = memo(function Header({ onMenuClick }: { onMenuClick: () => void }) {
  const pathname = usePathname();
  const { userDoc, logout } = useAuth();
  const router = useRouter();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const segment = pathname.split('/').filter(Boolean)[0] || 'dashboard';
  const pageTitle = PAGE_TITLES[segment] || segment;

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleLogout = async () => {
    try {
      await logout();
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
      } else {
        router.replace('/login');
      }
    } catch {
      toast({
        variant: 'destructive',
        title: 'Sign out failed',
        description: 'Please try again.',
      });
    }
  };

  const displayName = userDoc?.displayName || userDoc?.email || 'User';
  const roleLabel = userDoc?.role ? ROLE_LABELS[userDoc.role] : 'Unprovisioned';

  return (
    <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 flex items-center justify-between px-4 sm:px-6">
      <div className="flex items-center gap-4">
        <button
          onClick={onMenuClick}
          className="md:hidden p-2 rounded-lg hover:bg-slate-100 text-slate-600"
          aria-label="Open navigation"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-slate-800 font-semibold text-lg leading-tight">{pageTitle}</h1>
          <p className="text-slate-400 text-xs">Gowtham Enterprises · Qelanto Payroll ERP</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {/* Development / Demo Mode Indicator */}
        <div className="hidden sm:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 border border-amber-300/80 text-amber-900 text-xs font-medium">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
          </span>
          <span className="font-semibold">Demo Mode (Local Auth)</span>
        </div>

        <button
          className="relative p-2 rounded-lg hover:bg-slate-100 text-slate-500"
          title="Notifications"
          type="button"
        >
          <Bell className="h-5 w-5" />
        </button>

        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setDropdownOpen(!dropdownOpen)}
            className="flex items-center gap-2.5 pl-2 pr-3 py-1.5 rounded-lg hover:bg-slate-100"
            type="button"
          >
            <div className="h-8 w-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm font-semibold shrink-0">
              {displayName.charAt(0).toUpperCase()}
            </div>
            <div className="hidden sm:block text-left">
              <p className="text-slate-800 text-sm font-medium leading-tight">{displayName}</p>
              <p className="text-slate-400 text-xs">{roleLabel}</p>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 hidden sm:block" />
          </button>

          {dropdownOpen && (
            <div className="absolute right-0 top-full mt-2 w-56 bg-white rounded-xl shadow-lg border border-slate-100 py-1 z-50">
              <div className="px-4 py-3 border-b border-slate-50">
                <p className="text-slate-800 text-sm font-semibold truncate">{displayName}</p>
                <p className="text-slate-500 text-xs truncate">{userDoc?.email}</p>
              </div>
              <button
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-600 hover:bg-slate-50"
                onClick={() => {
                  setDropdownOpen(false);
                  router.push('/settings');
                }}
                type="button"
              >
                <User className="h-4 w-4 text-slate-400" />
                Profile & settings
              </button>
              <div className="border-t border-slate-50 mt-1">
                <button
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50"
                  onClick={handleLogout}
                  type="button"
                >
                  <LogOut className="h-4 w-4" />
                  Sign out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
});
