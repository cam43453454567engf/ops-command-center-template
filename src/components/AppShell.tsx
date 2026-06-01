'use client';

import { Suspense } from 'react';
import { useSearchParams, usePathname } from 'next/navigation';
import Sidebar from './Sidebar';
import AIChatPanel from './AIChatPanel';

interface AppShellProps {
  children: React.ReactNode;
}

/**
 * Phase 0 shell: persistent sidebar + content area. AI chat panel floats above all routes.
 *
 * Team-share mode: when ?team_token=... is present in the URL, strip the
 * sidebar and the AI chat so the public-link view only shows the audits
 * content. The middleware already blocks every other path for unauthed
 * team_token requests, but hiding the nav is what makes the UX feel right
 * — no dead links to /today, /crm, etc.
 */
function ShellInner({ children }: { children: React.ReactNode }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const isTeamMode = !!params.get('team_token');
  // Hot-list share routes (/h/<token>...) — closers and the sales
  // manager open these from a public URL. Strip the sidebar + chat
  // panel; they should ONLY see the hot list, not the rest of the
  // dashboard. Pat 2026-05-12.
  const isHotListShare = pathname?.startsWith('/h/') || pathname === '/h';
  // ROI pitch calculator is meant to be screen-shared with prospects, so
  // hide every dashboard chrome element (sidebar, AI chat).
  const isPitchCalculator = pathname?.startsWith('/pitch-calculator');

  if (isTeamMode || isHotListShare || isPitchCalculator) {
    return (
      <div className="min-h-screen bg-[#0a0c0f] text-gray-200">
        <main className="min-w-0 overflow-x-clip">{children}</main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#0a0c0f] text-gray-200">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-x-clip">{children}</main>
      <AIChatPanel activeTab="main" />
    </div>
  );
}

export default function AppShell({ children }: AppShellProps) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0a0c0f]" />}>
      <ShellInner>{children}</ShellInner>
    </Suspense>
  );
}
