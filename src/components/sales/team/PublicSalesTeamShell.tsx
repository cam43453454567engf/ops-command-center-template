'use client';

/**
 * Public 4-tab sales-team shell used by /h/[token] for manager-scope
 * share links. Mirrors the structure of /sales/team (see
 * src/app/sales/team/page.tsx) but:
 *   - Takes a `token: string` prop (no auth required on the page)
 *   - Hides admin-only actions (Add Salesperson, Mint/Revoke Token)
 *     inside SalesTeamOverview by passing publicToken
 *   - Drives the active tab off `?tab=` URL state, but uses the
 *     `/h/<token>` path (NOT /sales/team)
 *
 * Pat 2026-05-18 — replaces the old "Hot Lists — Sales Manager
 * Overview" view at /h/[token] (manager scope). The closer-scope
 * branch in /h/[token]/page.tsx is untouched.
 */

import { Suspense, useCallback, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Users, Brain, ClipboardCheck, MessageSquare,
  type LucideIcon,
} from 'lucide-react';
import { SalesTeamOverview } from '@/components/sales/team/SalesTeamOverview';
import { AIROIAuditsView } from '@/components/sales/team/AIROIAuditsView';
import { CallGradingView } from '@/components/sales/team/CallGradingView';
import { CallCoachingView } from '@/components/sales/team/CallCoachingView';

type TabKey = 'overview' | 'audits' | 'grading' | 'coaching';

interface TabDef {
  key: TabKey;
  label: string;
  Icon: LucideIcon;
  accent: string;
  bg: string;
  ring: string;
}

const TABS: TabDef[] = [
  { key: 'overview', label: 'Overview',       Icon: Users,          accent: 'text-blue-400',    bg: 'bg-blue-500/10',    ring: 'ring-blue-500/20' },
  { key: 'audits',   label: 'AI ROI Audits',  Icon: Brain,          accent: 'text-pink-400',    bg: 'bg-pink-500/10',    ring: 'ring-pink-500/20' },
  { key: 'grading',  label: 'Call Grading',   Icon: ClipboardCheck, accent: 'text-cyan-400',    bg: 'bg-cyan-500/10',    ring: 'ring-cyan-500/20' },
  { key: 'coaching', label: 'Call Coaching',  Icon: MessageSquare,  accent: 'text-emerald-400', bg: 'bg-emerald-500/10', ring: 'ring-emerald-500/20' },
];

function parseTab(value: string | null): TabKey {
  if (value === 'audits' || value === 'grading' || value === 'coaching') return value;
  return 'overview';
}

function ShellInner({ token }: { token: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const active = parseTab(params.get('tab'));

  const setTab = useCallback((key: TabKey) => {
    const next = new URLSearchParams(params.toString());
    if (key === 'overview') next.delete('tab');
    else next.set('tab', key);
    const qs = next.toString();
    router.replace(qs ? `/h/${token}?${qs}` : `/h/${token}`, { scroll: false });
  }, [params, router, token]);

  const ActiveView = useMemo(() => {
    // Note: AIROIAuditsView / CallGradingView / CallCoachingView are
    // rendered as-is. Their underlying API routes (/api/sales/coaching,
    // /api/grading/calls, /api/audit/pipeline) currently do not enforce
    // auth — they read directly from Supabase via the service-role
    // client — so they work for a manager share token. If auth ever
    // lands on those routes, gate them here with a placeholder.
    switch (active) {
      case 'audits':   return <AIROIAuditsView />;
      case 'grading':  return <CallGradingView />;
      case 'coaching': return <CallCoachingView />;
      default:         return <SalesTeamOverview publicToken={token} />;
    }
  }, [active, token]);

  return (
    <div className="min-h-screen bg-[#0a0c0f] text-gray-200">
      {/* Walkthrough video lives INSIDE SalesTeamOverview now — having
          both this shell AND the inner component render it produced two
          stacked "How to use this dashboard" buttons on /h/<token>
          (Pat screenshot 2026-05-19). Single source of truth: the
          Overview tab renders the video. Other tabs (AI ROI Audits,
          Call Grading, Call Coaching) don't need it. */}

      {/* Tab strip — sticky, same visual treatment as /sales/team */}
      <div className="sticky top-0 z-30 bg-[#0a0c10]/90 backdrop-blur-md border-b border-gray-800/60 mt-5">
        <div className="max-w-[1480px] mx-auto px-6 py-3 flex items-center gap-2 overflow-x-auto">
          {TABS.map((tab) => {
            const isActive = tab.key === active;
            const Icon = tab.Icon;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setTab(tab.key)}
                className={`group flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-all duration-150 whitespace-nowrap ${
                  isActive
                    ? `${tab.bg} ${tab.accent} ring-1 ${tab.ring}`
                    : 'text-gray-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon
                  size={15}
                  className={`transition-transform duration-150 ${
                    isActive ? tab.accent : 'text-gray-500 group-hover:scale-110'
                  }`}
                />
                <span className="tracking-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div>{ActiveView}</div>
    </div>
  );
}

export default function PublicSalesTeamShell({ token }: { token: string }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0a0c0f]" />}>
      <ShellInner token={token} />
    </Suspense>
  );
}
