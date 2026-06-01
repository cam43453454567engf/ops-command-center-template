'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Plus, History, BookOpen, Zap, BookMarked, Megaphone } from 'lucide-react';
import { useMarketingToken } from '@/hooks/useMarketingToken';

/**
 * In-section nested sidebar for the Asset Factory. Replaces the previous
 * top tab strip. Two collapsible groups (GENERATE, LIBRARY) so the user
 * has a clear mental map of the section even with many pages.
 *
 * Always-visible (not collapsible at runtime) — there's not enough
 * navigation here to justify the complexity, and an always-open rail
 * matches the AI ROI Audits / Today / Week pattern in the rest of the
 * dashboard.
 */
const GENERATE_ITEMS = [
  { href: '/marketing',          label: 'Dashboard',      Icon: LayoutDashboard, exact: true },
  { href: '/marketing/generate', label: 'New Generation', Icon: Plus,            exact: false },
];

const LIBRARY_ITEMS = [
  { href: '/marketing/history',         label: 'Past Generations', Icon: History,    exact: false },
  { href: '/marketing/knowledge-base',  label: 'Knowledge Base',   Icon: BookOpen,   exact: false },
];

export function AdFactorySidebar() {
  const pathname = usePathname() ?? '/marketing';
  const { pageHref } = useMarketingToken();

  const isActive = (href: string, exact: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(href + '/');

  return (
    <nav className="hidden lg:flex w-56 flex-shrink-0 flex-col bg-[#0a0c0f] border-r border-gray-800/80 sticky top-0 h-screen overflow-y-auto">
      {/* Section header */}
      <div className="px-4 pt-5 pb-4 border-b border-gray-800/60">
        <div className="flex items-center gap-2">
          <div className="bg-fuchsia-500/15 ring-1 ring-fuchsia-500/30 rounded-lg p-1.5">
            <Megaphone size={16} className="text-fuchsia-400" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">Asset Factory</div>
            <div className="text-[10px] uppercase tracking-wider text-gray-500 -mt-0.5">AI Creative Engine</div>
          </div>
        </div>
      </div>

      <div className="px-2 pt-3 pb-6 flex-1 space-y-4">
        <NavGroup label="Generate" Icon={Zap}>
          {GENERATE_ITEMS.map((it) => (
            <NavLink key={it.href} href={pageHref(it.href)} label={it.label} Icon={it.Icon} active={isActive(it.href, it.exact)} />
          ))}
        </NavGroup>

        <NavGroup label="Library" Icon={BookMarked}>
          {LIBRARY_ITEMS.map((it) => (
            <NavLink key={it.href} href={pageHref(it.href)} label={it.label} Icon={it.Icon} active={isActive(it.href, it.exact)} />
          ))}
        </NavGroup>
      </div>
    </nav>
  );
}

function NavGroup({
  label, Icon, children,
}: {
  label: string;
  Icon: React.ComponentType<{ size?: number; className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="px-2 py-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-gray-500">
        <Icon size={11} />
        <span>{label}</span>
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function NavLink({
  href, label, Icon, active,
}: {
  href: string;
  label: string;
  Icon: React.ComponentType<{ size?: number; className?: string }>;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm font-medium transition-colors ${
        active
          ? 'bg-fuchsia-500/15 text-fuchsia-300 ring-1 ring-fuchsia-500/30'
          : 'text-gray-400 hover:text-white hover:bg-gray-800/40'
      }`}
    >
      <Icon size={14} className={active ? 'text-fuchsia-400' : ''} />
      <span className="truncate">{label}</span>
    </Link>
  );
}
