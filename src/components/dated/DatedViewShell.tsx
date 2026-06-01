'use client';

/**
 * DatedViewShell — shared sticky top tab strip for /today, /week, /month.
 *
 * Pat 2026-05-18: the three pages used to be three separate sidebar
 * entries. Sidebar now collapses them into one "Dated Views" entry, and
 * each page renders this shell so the user can swap between Today / Week
 * / Month without rebooting the sidebar.
 *
 * Visual style mirrors src/components/command-center/CommandCenter.tsx —
 * sticky bar with `border-b-2 -mb-px` active state. Colours match the
 * accents already used in the sidebar:
 *   Today  → amber
 *   Week   → emerald
 *   Month  → purple
 *
 * Each tab is a Next.js <Link>, NOT a button — so any query params the
 * underlying pages care about (e.g. ?preset=this-month) re-attach via
 * normal client-side navigation.
 */

import Link from 'next/link';
import { Sun, CalendarDays, CalendarRange, type LucideIcon } from 'lucide-react';

export type DatedViewKey = 'today' | 'week' | 'month';

interface TabConfig {
  key: DatedViewKey;
  label: string;
  href: string;
  Icon: LucideIcon;
  iconColor: string;
  activeText: string;
  activeBorder: string;
  activeBg: string;
}

const TABS: TabConfig[] = [
  {
    key: 'today',
    label: 'Today',
    href: '/today',
    Icon: Sun,
    iconColor: 'text-amber-400',
    activeText: 'text-amber-300',
    activeBorder: 'border-amber-500',
    activeBg: 'bg-amber-500/10',
  },
  {
    key: 'week',
    label: 'Week',
    href: '/week',
    Icon: CalendarDays,
    iconColor: 'text-emerald-400',
    activeText: 'text-emerald-300',
    activeBorder: 'border-emerald-500',
    activeBg: 'bg-emerald-500/10',
  },
  {
    key: 'month',
    label: 'Month',
    href: '/month',
    Icon: CalendarRange,
    iconColor: 'text-purple-400',
    activeText: 'text-purple-300',
    activeBorder: 'border-purple-500',
    activeBg: 'bg-purple-500/10',
  },
];

interface DatedViewShellProps {
  active: DatedViewKey;
  children: React.ReactNode;
}

export default function DatedViewShell({ active, children }: DatedViewShellProps) {
  return (
    <div className="min-h-screen">
      {/* Sticky tab strip */}
      <div className="sticky top-0 z-30 bg-[#0a0c10]/95 backdrop-blur border-b border-gray-800/80">
        <div className="max-w-[1400px] mx-auto px-6">
          <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Dated views">
            {TABS.map((tab) => {
              const isActive = tab.key === active;
              const Icon = tab.Icon;
              const cls = [
                'flex items-center gap-2 px-3 py-3 text-xs font-medium transition-all border-b-2 -mb-px whitespace-nowrap',
                isActive
                  ? `${tab.activeText} ${tab.activeBorder} ${tab.activeBg}`
                  : 'text-gray-400 border-transparent hover:text-white hover:bg-white/5',
              ].join(' ');
              return (
                <Link
                  key={tab.key}
                  href={tab.href}
                  className={cls}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon size={14} className={isActive ? tab.activeText : tab.iconColor} />
                  <span>{tab.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Active view */}
      <div>{children}</div>
    </div>
  );
}
