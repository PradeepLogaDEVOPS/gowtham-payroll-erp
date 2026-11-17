'use client';

import React, { memo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Building2,
  Users,
  CalendarDays,
  IndianRupee,
  CreditCard,
  FileText,
  Settings,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const navItems = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Client Companies', href: '/clients', icon: Building2 },
  { label: 'Employees', href: '/employees', icon: Users },
  { label: 'Attendance', href: '/attendance', icon: CalendarDays },
  { label: 'Salary Structures', href: '/salary', icon: IndianRupee },
  { label: 'Payroll Engine', href: '/payroll', icon: CreditCard },
  { label: 'Reports & Payslips', href: '/reports', icon: FileText },
  { label: 'Settings', href: '/settings', icon: Settings },
];

interface SidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onToggle: () => void;
  onNavigate: () => void;
}

export const Sidebar = memo(function Sidebar({ collapsed, mobileOpen, onToggle, onNavigate }: SidebarProps) {
  const pathname = usePathname();

  return (
    <aside
      className={cn(
        'fixed left-0 top-0 h-screen bg-[#0E1726] text-white z-40 flex flex-col transition-all duration-300 ease-in-out border-r border-slate-800 shadow-xl',
        collapsed ? 'w-16' : 'w-64',
        'max-md:-translate-x-full',
        mobileOpen && 'max-md:translate-x-0 max-md:w-64'
      )}
    >
      {/* Brand Header */}
      <div className="flex items-center h-16 px-4 border-b border-slate-800/80 shrink-0 bg-[#0B1320]">
        <div className="bg-gradient-to-tr from-blue-600 to-indigo-500 rounded-xl p-2 shrink-0 shadow-md shadow-blue-500/20">
          <Building2 className="h-5 w-5 text-white" />
        </div>
        {(!collapsed || mobileOpen) && (
          <div className="ml-3 overflow-hidden">
            <p className="text-white font-bold text-sm leading-tight truncate">Gowtham Enterprises</p>
            <p className="text-blue-400 text-[11px] font-medium truncate">Facility Payroll ERP</p>
          </div>
        )}
      </div>

      {/* Navigation List */}
      <nav className="flex-1 pt-4 pb-2 overflow-y-auto px-2 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.href === '/dashboard' ? pathname === '/dashboard' : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              title={collapsed ? item.label : undefined}
              onClick={onNavigate}
              className={cn(
                'group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 relative',
                isActive
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
              )}
            >
              <Icon
                size={18}
                className={cn(
                  'shrink-0 transition-colors',
                  isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                )}
              />
              {(!collapsed || mobileOpen) && <span className="truncate">{item.label}</span>}
              {isActive && !collapsed && (
                <span className="ml-auto w-1.5 h-1.5 rounded-full bg-white shadow-xs" />
              )}
            </Link>
          );
        })}
      </nav>

      {/* Developer Footnote & Collapse Button */}
      {(!collapsed || mobileOpen) && (
        <div className="px-4 py-3 mx-2 mb-2 rounded-lg bg-slate-900/60 border border-slate-800/60">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-medium">
            <ShieldCheck className="h-3.5 w-3.5 text-blue-400 shrink-0" />
            <span>Qelanto Technologies</span>
          </div>
          <p className="text-[10px] text-slate-500 mt-0.5">Production ERP v1.0</p>
        </div>
      )}

      <div className="border-t border-slate-800/80 p-2 hidden md:block bg-[#0B1320]">
        <button
          onClick={onToggle}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors text-xs font-medium"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <>
              <ChevronLeft className="h-4 w-4" />
              <span>Collapse Sidebar</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
});
