'use client';

import React, { memo, useCallback, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Building2,
  Users,
  CalendarDays,
  IndianRupee,
  CreditCard,
  BarChart3,
  Settings,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';

/* ── Gowtham Enterprises Logo Mark ── */
function GowthamLogoMark({ size = 36 }: { size?: number }) {
  return (
    <div
      className="flex items-center justify-center rounded-lg bg-white/95 p-0.5 shadow-sm shrink-0"
      style={{ height: size, width: Math.round(size * 1.22) }}
    >
      <img
        src="/gowtham-ge-logo.png"
        alt="Gowtham Enterprises"
        className="h-full w-full object-contain block"
      />
    </div>
  );
}

/* ── Navigation items (flat, 8 modules) ── */
const NAV_ITEMS = [
  { label: 'Dashboard',         href: '/dashboard',  icon: LayoutDashboard, exact: true },
  { label: 'Client Companies',  href: '/clients',    icon: Building2 },
  { label: 'Employees',         href: '/employees',  icon: Users },
  { label: 'Attendance',        href: '/attendance', icon: CalendarDays },
  // divider inserted after index 3 (Attendance) in the render
  { label: 'Salary Structures', href: '/salary',     icon: IndianRupee },
  { label: 'Payroll Engine',    href: '/payroll',    icon: CreditCard },
  { label: 'Reports & Payslips',href: '/reports',    icon: BarChart3 },
  { label: 'Settings',          href: '/settings',   icon: Settings },
];

/** Index after which the divider is rendered (0-based: after Attendance = index 3) */
const DIVIDER_AFTER = 3;

const SIDEBAR_PREF_KEY = 'ge_sidebar_collapsed';

interface SidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onToggle: () => void;
  onNavigate: () => void;
}

export const Sidebar = memo(function Sidebar({
  collapsed,
  mobileOpen,
  onToggle,
  onNavigate,
}: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  // Clear pending destination once the pathname updates
  React.useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  function isActive(href: string, exact?: boolean) {
    if (exact || href === '/dashboard') return pathname === href;
    return pathname === href || pathname.startsWith(href + '/');
  }

  // Prefetch routes on hover/focus/touch in both dev and prod so click navigation is instant
  const handleLinkPrefetch = useCallback((href: string) => {
    router.prefetch(href);
  }, [router]);

  const expanded = !collapsed || mobileOpen;

  return (
    <aside
      className={cn(
        'fixed left-0 top-0 h-screen z-40 flex flex-col transition-all duration-300 ease-in-out',
        'bg-[#14263F] text-white border-r border-white/[0.06] shadow-brand-lg',
        collapsed ? 'w-16' : 'w-64',
        'max-md:-translate-x-full',
        mobileOpen && 'max-md:translate-x-0 max-md:w-64'
      )}
    >
      {/* Gold accent line */}
      <div className="gold-accent-line shrink-0" />

      {/* Brand Header */}
      <div
        className={cn(
          'flex items-center h-16 px-4 border-b border-white/[0.06] shrink-0 bg-[#0E1B2E]',
          expanded ? 'gap-3' : 'justify-center'
        )}
      >
        <GowthamLogoMark size={34} />
        {expanded && (
          <div className="overflow-hidden min-w-0">
            <p
              className="text-white font-bold text-sm leading-tight truncate"
              style={{ fontFamily: "'Manrope', 'Inter', sans-serif", letterSpacing: '0.01em' }}
            >
              Gowtham Enterprises
            </p>
            <p
              className="text-[11px] font-medium truncate"
              style={{ color: '#C5A46D', letterSpacing: '0.08em', textTransform: 'uppercase' }}
            >
              Payroll ERP
            </p>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2">
        <ul className="space-y-0.5">
          {NAV_ITEMS.map((item, idx) => {
            const Icon = item.icon;
            const active = isActive(item.href, item.exact);
            return (
              <React.Fragment key={item.href}>
                {idx === DIVIDER_AFTER + 1 && (
                  <li
                    aria-hidden="true"
                    className="border-t border-white/[0.08] mt-3 mb-1 mx-1"
                  />
                )}
                <li>
                  {(() => {
                    const isPending = pendingHref === item.href;
                    return (
                      <Link
                        href={item.href}
                        title={!expanded ? item.label : undefined}
                        onClick={(e) => {
                          if (active) {
                            e.preventDefault();
                            return;
                          }
                          setPendingHref(item.href);
                          onNavigate();
                        }}
                        onMouseEnter={() => handleLinkPrefetch(item.href)}
                        onFocus={() => handleLinkPrefetch(item.href)}
                        onTouchStart={() => handleLinkPrefetch(item.href)}
                        className={cn(
                          'group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all duration-150 relative',
                          active
                            ? 'text-[#D4AF37] font-semibold bg-[#1C314E] border-l-[3px] border-[#C5A46D] shadow-sm'
                            : isPending
                            ? 'text-[#D4AF37] font-semibold bg-[#1C314E]/60 border-l-[3px] border-[#C5A46D]/60 shadow-xs animate-pulse'
                            : 'text-slate-300 hover:text-white hover:bg-white/[0.08] border-l-[3px] border-transparent font-medium'
                        )}
                      >
                        <Icon
                          size={18}
                          className={cn(
                            'shrink-0 transition-colors',
                            active || isPending ? 'text-[#C5A46D]' : 'text-slate-400 group-hover:text-slate-200'
                          )}
                        />
                        {expanded && (
                          <span className="truncate">{item.label}</span>
                        )}
                        {(active || isPending) && expanded && (
                          <span
                            className={cn(
                              'ml-auto w-2 h-2 rounded-full shrink-0',
                              active
                                ? 'bg-[#C5A46D] shadow-[0_0_6px_rgba(197,164,109,0.8)]'
                                : 'bg-[#C5A46D]/60 animate-ping'
                            )}
                          />
                        )}
                      </Link>
                    );
                  })()}
                </li>
              </React.Fragment>
            );
          })}
        </ul>
      </nav>

      {/* Collapse toggle (desktop only) */}
      <div className="border-t border-white/[0.06] p-2 hidden md:block bg-[#0E1B2E]">
        <button
          onClick={onToggle}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors text-xs font-medium"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          type="button"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <>
              <ChevronLeft className="h-4 w-4" />
              <span>Collapse</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
});
