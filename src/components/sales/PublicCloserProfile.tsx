// Shared tabbed Closer Profile for public share-token pages.
// Used by:
//   /h/[token]/page.tsx          — closer-scope, viewing themselves
//   /h/[token]/[closer]/page.tsx — manager-scope, drilling into a closer
//
// Mirrors the internal /sales/team/[closer] tabbed shell so closers see
// the same Overview / Hot List / Closes / Projections / Coaching as their
// manager. No share-link button (the URL they're on IS the share link).

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, Flame, TrendingUp, DollarSign, Target, GraduationCap,
} from 'lucide-react';
import HotListClient from '@/components/HotListClient';
import CloserOverviewTab from '@/components/sales/CloserOverviewTab';
import CloserClosesTab from '@/components/sales/CloserClosesTab';
import CloserProjectionsTab from '@/components/sales/CloserProjectionsTab';
import CloserCoachingTab from '@/components/sales/CloserCoachingTab';
import { makePublicApi } from '@/lib/hotlist-api';
import type { HotListPerson } from '@/lib/hotlist';

type TabId = 'overview' | 'hotlist' | 'closes' | 'projections' | 'coaching';

function closerLabel(email: string): string {
  const local = email.split('@')[0];
  return local.split(/[.\-_]/).filter(Boolean).map(p => p[0].toUpperCase() + p.slice(1)).join(' ');
}
function initialsFor(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('');
}
const ROLE_LABEL = { closer: 'Closer', setter: 'Setter', csm: 'CSM', manager: 'Manager' } as const;
interface CloserProfile {
  closer_email: string;
  full_name: string;
  avatar_url: string | null;
  role: 'closer' | 'setter' | 'csm' | 'manager';
  offer: string | null;
}

export default function PublicCloserProfile({
  token,
  closerEmail,
  initialPeople,
  backHref,
  // Manager-scope drill needs to pass &closer=<email> to the public stats
  // endpoint; closer-scope tokens identify the closer themselves so the
  // param is omitted. Same flag drives the api wrapper.
  managerScope = false,
}: {
  token: string;
  closerEmail: string;
  initialPeople: HotListPerson[];
  /** Render a "back" link above the title. Manager drill: `/h/<token>`. */
  backHref?: string;
  /** True when the token is manager-scope and we need to qualify the closer. */
  managerScope?: boolean;
}) {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [profile, setProfile] = useState<CloserProfile | null>(null);
  const api = makePublicApi(token, managerScope ? closerEmail : undefined);

  useEffect(() => {
    const u = `/api/sales/closer-profiles/public?t=${encodeURIComponent(token)}${
      managerScope ? `&closer=${encodeURIComponent(closerEmail)}` : ''
    }`;
    fetch(u).then(r => r.json()).then(j => { if (j.profile) setProfile(j.profile); }).catch(() => {});
  }, [token, closerEmail, managerScope]);

  const tabs: Array<{ id: TabId; label: string; Icon: typeof TrendingUp }> = [
    { id: 'overview',    label: 'Overview',    Icon: TrendingUp },
    { id: 'hotlist',     label: 'Hot List',    Icon: Flame },
    { id: 'closes',      label: 'Closes',      Icon: DollarSign },
    { id: 'projections', label: 'Projections', Icon: Target },
    { id: 'coaching',    label: 'Coaching',    Icon: GraduationCap },
  ];

  const buildStatsUrl = (tf: string) => {
    const base = `/api/sales/closer-stats/public?t=${encodeURIComponent(token)}&timeframe=${tf}`;
    return managerScope ? `${base}&closer=${encodeURIComponent(closerEmail)}` : base;
  };

  const buildClosesUrl = (month: string) => {
    const base = `/api/sales/closes/public?t=${encodeURIComponent(token)}&month=${month}`;
    return managerScope ? `${base}&closer=${encodeURIComponent(closerEmail)}` : base;
  };

  const buildProjectionsUrl = () => {
    const base = `/api/sales/projections/public?t=${encodeURIComponent(token)}`;
    return managerScope ? `${base}&closer=${encodeURIComponent(closerEmail)}` : base;
  };
  // Same URL serves POST — the route handler dispatches by method.
  const buildProjectionsPostUrl = buildProjectionsUrl;

  const buildCoachingUrl = () => {
    const base = `/api/sales/coaching/public?t=${encodeURIComponent(token)}`;
    return managerScope ? `${base}&closer=${encodeURIComponent(closerEmail)}` : base;
  };

  return (
    <div className="min-h-screen bg-[#0a0c0f] text-gray-200">
      <div className="px-6 pt-5 max-w-[1480px] mx-auto">
        {backHref && (
          <Link
            href={backHref}
            className="text-xs text-white/40 hover:text-white inline-flex items-center gap-1 mb-3"
          >
            <ArrowLeft size={12} /> Back to Team
          </Link>
        )}
        <div className="flex items-center gap-4 min-w-0">
          {profile?.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.avatar_url} alt={profile.full_name}
              className="size-14 rounded-full object-cover flex-shrink-0"/>
          ) : (
            <div className="size-14 rounded-full bg-orange-600/20 text-orange-400 flex items-center justify-center text-lg font-bold flex-shrink-0">
              {initialsFor(profile?.full_name ?? closerLabel(closerEmail))}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-white font-bold text-2xl tracking-tight inline-flex items-center gap-2">
              <Flame size={20} className="text-orange-400" />
              {profile?.full_name ?? closerLabel(closerEmail)}
            </h1>
            <p className="text-xs text-white/30 mt-1 inline-flex items-center gap-1.5 flex-wrap">
              <span className="text-white/70">{ROLE_LABEL[profile?.role ?? 'closer']}</span>
              {profile?.offer && <><span>·</span><span className="text-white/70">{profile.offer}</span></>}
              <span>·</span>
              <span className="font-mono">{closerEmail}</span>
            </p>
          </div>
        </div>

        {/* Tab nav */}
        <div className="mt-5 border-b border-white/[0.06]">
          <div className="flex items-center gap-1 flex-wrap">
            {tabs.map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-t-md transition-colors border-b-2 -mb-px ${
                  activeTab === id
                    ? 'border-blue-500 text-white bg-blue-600/10'
                    : 'border-transparent text-white/40 hover:text-white hover:bg-gray-800/40'
                }`}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tab content */}
      {activeTab === 'overview' && (
        <CloserOverviewTab
          closerEmail={closerEmail}
          buildStatsUrl={buildStatsUrl}
          buildProjectionsUrl={buildProjectionsUrl}
        />
      )}

      {activeTab === 'hotlist' && (
        <HotListClient initialPeople={initialPeople} api={api} />
      )}

      {activeTab === 'closes' && (
        <CloserClosesTab closerEmail={closerEmail} buildClosesUrl={buildClosesUrl} />
      )}
      {activeTab === 'projections' && (
        <CloserProjectionsTab
          closerEmail={closerEmail}
          buildProjectionsUrl={buildProjectionsUrl}
          buildPostUrl={buildProjectionsPostUrl}
        />
      )}
      {activeTab === 'coaching' && (
        <CloserCoachingTab
          closerEmail={closerEmail}
          buildCoachingUrl={buildCoachingUrl}
          /* Closer-scope can check in on items but can't create logs
           * (manager writes those). Manager-scope drill can do both. */
          readOnlyLogs={!managerScope}
        />
      )}
    </div>
  );
}

