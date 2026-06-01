'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  UsersRound,
  CreditCard,
  ChevronRight,
  Megaphone,
  BookOpen,
  Users,
  Funnel,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react';

/**
 * Sidebar — Pat 2026-05-01 SaaS-style refresh:
 *   • Lucide icons (animated colour + scale on hover) replace unicode emoji
 *   • Collapsible group headers (chevron rotates 90° when expanded)
 *   • Persisted collapsed state in localStorage so the layout sticks
 *   • Bigger / bolder dashboard names (text-sm font-semibold) and louder
 *     group labels (uppercase tracking-wider)
 *   • Active item: filled rounded pill with the item's accent colour on
 *     the icon (was a thin left border before)
 */

interface NavItem {
  label: string;
  href: string;
  Icon: LucideIcon;
  /** Tailwind text-color class applied when this item is active (and on hover) */
  accent: string;
  exact?: boolean;
  /**
   * Additional pathname prefixes that should count this item as active.
   * Useful when one sidebar entry fronts multiple routes (e.g. Dated Views
   * points at /today but should also highlight on /week and /month).
   */
  activeFor?: string[];
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

// Pat 2026-05-18: Sidebar trim — 4 groups → 3 groups, low-value items
// removed entirely. Pages still exist at their original URLs for direct
// access; they just don't crowd the nav anymore. Pending merges:
//   • Sales Calls → into /crm as a section
//   • AI ROI Audits + Call Grading + Call Coaching → into /sales/team
//   • Team & Roles → into /sops
const GROUPS: NavGroup[] = [
  {
    label: 'Performance',
    items: [
      { label: 'Main Dashboard',            href: '/',          Icon: BarChart3,    accent: 'text-blue-400',    exact: true },
      // Pat 2026-05-18: Today / Week / Month collapsed into one entry.
      // The three routes still exist and now share a sticky tab strip
      // (DatedViewShell) at the top of each page. activeFor highlights
      // the entry on any of the three pages.
      { label: 'Dated Views',               href: '/today',     Icon: CalendarDays, accent: 'text-amber-400', activeFor: ['/today', '/week', '/month'] },
      { label: 'AI Offer Financial Model',  href: '/ai-funnel', Icon: Funnel,       accent: 'text-cyan-400' },
    ],
  },
  {
    label: 'Pipeline & Sales',
    items: [
      { label: 'Leads & CRM',        href: '/crm',        Icon: UsersRound, accent: 'text-violet-400' },
      { label: 'Billing & Payments', href: '/billing',    Icon: CreditCard, accent: 'text-emerald-400' },
      { label: 'Sales Team',         href: '/sales/team', Icon: Users,      accent: 'text-blue-400' },
    ],
  },
  {
    label: 'Marketing & Team',
    items: [
      { label: 'OKRs & Daily Ops', href: '/ops',       Icon: BarChart3, accent: 'text-blue-400' },
      { label: 'Asset Factory',       href: '/marketing', Icon: Megaphone, accent: 'text-fuchsia-400' },
      { label: 'SOP Library',      href: '/sops',      Icon: BookOpen,  accent: 'text-blue-400' },
    ],
  },
];

const COLLAPSE_KEY = 'ls-cmd:sidebar-collapsed';
// All groups start expanded now that low-value items have been pruned.
const DEFAULT_COLLAPSED: string[] = [];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const qs = params.toString();
  const queryString = qs ? `?${qs}` : '';

  // Persisted collapsed-group state. Initialise from localStorage AFTER
  // mount so SSR markup matches client (avoids hydration mismatch). If the
  // user has never opened the dashboard, fall back to DEFAULT_COLLAPSED so
  // utility pages don't add visual noise out of the box.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    try {
      const raw = localStorage.getItem(COLLAPSE_KEY);
      if (raw) setCollapsed(new Set(JSON.parse(raw)));
      else setCollapsed(new Set(DEFAULT_COLLAPSED));
    } catch { /* ignore — defaults to empty (all expanded) */ }
  }, []);
  const toggleGroup = (label: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...next])); } catch { /* ignore */ }
      return next;
    });
  };

  const isActive = (item: NavItem) => {
    if (item.exact) return pathname === item.href;
    const prefixes = item.activeFor ?? [item.href];
    return prefixes.some(
      (p) => pathname === p || pathname.startsWith(p + '/')
    );
  };

  // Search / filter state
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const trimmed = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!trimmed) return [];
    const out: { group: string; item: NavItem }[] = [];
    for (const g of GROUPS) {
      for (const it of g.items) {
        if (it.label.toLowerCase().includes(trimmed) || g.label.toLowerCase().includes(trimmed)) {
          out.push({ group: g.label, item: it });
        }
      }
    }
    return out;
  }, [trimmed]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setQuery('');
      searchRef.current?.blur();
    } else if (e.key === 'Enter' && results.length > 0) {
      e.preventDefault();
      router.push(`${results[0].item.href}${queryString}`);
      setQuery('');
    }
  };

  return (
    <aside className="w-60 shrink-0 bg-gradient-to-b from-[#0d0f12] via-[#0c0e11] to-[#0a0c10] border-r border-gray-800/80 flex flex-col">
      {/* Brand block — single line, lighter footprint (Pat 2026-05-15) */}
      <div className="px-5 py-3.5 border-b border-gray-800/80">
        <div className="text-white font-bold text-sm tracking-tight">Ops Command Center</div>
      </div>

      {/* Search */}
      <div className="px-3 pt-3 pb-1">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search..."
            className="w-full pl-8 pr-12 py-1.5 text-sm bg-gray-900/60 border border-gray-800/80 rounded-md text-gray-200 placeholder:text-gray-600 focus:outline-none focus:ring-1 focus:ring-blue-500/40 focus:border-blue-500/40 transition-colors"
          />
          {query ? (
            <button
              onClick={() => { setQuery(''); searchRef.current?.focus(); }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white p-0.5 rounded"
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          ) : (
            <kbd className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-gray-500 border border-gray-800 rounded px-1 py-px font-mono pointer-events-none">
              ⌘K
            </kbd>
          )}
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto py-3 px-2">
        {trimmed ? (
          <div className="mb-3">
            <div className="px-3 py-2 text-xs uppercase tracking-[0.16em] text-gray-300 font-bold">
              Results · {results.length}
            </div>
            {results.length === 0 ? (
              <div className="px-3 py-2 text-sm text-gray-500">No matches</div>
            ) : (
              results.map(({ group, item }) => {
                const active = isActive(item);
                const Icon = item.Icon;
                return (
                  <Link
                    key={`${group}-${item.href}`}
                    href={`${item.href}${queryString}`}
                    onClick={() => setQuery('')}
                    className={`group flex items-center gap-3 px-3 py-2 mx-1 my-0.5 rounded-lg text-sm font-semibold transition-all duration-150 ${
                      active
                        ? 'bg-blue-600/15 text-white shadow-sm ring-1 ring-blue-500/20'
                        : 'text-gray-400 hover:text-white hover:bg-gray-800/40'
                    }`}
                  >
                    <Icon
                      size={16}
                      className={`flex-shrink-0 transition-all duration-150 ${
                        active ? item.accent : `text-gray-500 group-hover:scale-110`
                      }`}
                    />
                    <span className="tracking-tight flex-1 truncate">{item.label}</span>
                    <span className="text-[10px] uppercase tracking-wider text-gray-600 font-bold">{group}</span>
                  </Link>
                );
              })
            )}
          </div>
        ) : GROUPS.map((group, idx) => {
          const isCollapsed = collapsed.has(group.label);
          return (
            <div
              key={group.label}
              className={idx > 0 ? 'mt-1 pt-1 border-t border-gray-800/40' : ''}
            >
              {/* Group header — clickable to collapse/expand. Lighter
                  weight + smaller size so item names dominate the eye. */}
              <button
                onClick={() => toggleGroup(group.label)}
                className="w-full px-3 py-1.5 flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-gray-500 hover:text-gray-300 font-semibold transition-colors"
              >
                <span>{group.label}</span>
                <ChevronRight
                  size={12}
                  className={`transition-transform duration-200 ${isCollapsed ? '' : 'rotate-90'}`}
                />
              </button>

              {/* Items — height collapses smoothly */}
              <div
                className={`overflow-hidden transition-[max-height,opacity] duration-200 ease-out ${
                  isCollapsed ? 'max-h-0 opacity-0' : 'max-h-[600px] opacity-100'
                }`}
              >
                {group.items.map((item) => {
                  const active = isActive(item);
                  const Icon = item.Icon;
                  return (
                    <Link
                      key={item.href}
                      href={`${item.href}${queryString}`}
                      className={`group flex items-center gap-3 px-3 py-1.5 mx-1 rounded-lg text-sm font-semibold transition-all duration-150 ${
                        active
                          ? 'bg-blue-600/15 text-white shadow-sm ring-1 ring-blue-500/20'
                          : 'text-gray-400 hover:text-white hover:bg-gray-800/40'
                      }`}
                    >
                      <Icon
                        size={16}
                        className={`flex-shrink-0 transition-all duration-150 ${
                          active
                            ? item.accent
                            : `text-gray-500 group-hover:${item.accent.replace('text-', 'text-')} group-hover:scale-110`
                        }`}
                      />
                      <span className="tracking-tight">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="px-5 py-3 border-t border-gray-800/80 text-[10px] text-gray-600 tracking-wider uppercase font-semibold">
        v0.3
      </div>
    </aside>
  );
}
