// Closer Profile — internal view. Tabbed hub for one closer:
//   Overview / Hot List / Closes / Projections / Coaching
// Pat 2026-05-14 Phase 2: tab shell + Overview tab. Other tabs land
// in subsequent ships. The Hot List tab inherits the existing UI.

'use client';

import { useEffect, useState, use } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, Share2, Copy, Check, X as XIcon, Loader2,
  TrendingUp, Flame, DollarSign, Target, GraduationCap, AlertCircle,
} from 'lucide-react';
import HotListClient from '@/components/HotListClient';
import { makeInternalApi } from '@/lib/hotlist-api';
import type { HotListPerson } from '@/lib/hotlist';
import CloserOverviewTab from '@/components/sales/CloserOverviewTab';
import CloserClosesTab from '@/components/sales/CloserClosesTab';
import CloserProjectionsTab from '@/components/sales/CloserProjectionsTab';
import CloserCoachingTab from '@/components/sales/CloserCoachingTab';

type TabId = 'overview' | 'hotlist' | 'closes' | 'projections' | 'coaching';

function slugToEmail(slug: string): string {
  return `${slug.replace(/-/g, '.')}@acme.example.com`;
}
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

export default function CloserProfilePage({ params }: { params: Promise<{ closer: string }> }) {
  const resolved = use(params);
  const closerEmail = slugToEmail(resolved.closer);
  const api = makeInternalApi(closerEmail);

  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [people, setPeople] = useState<HotListPerson[] | null>(null);
  const [hotlistErr, setHotlistErr] = useState<string | null>(null);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [profile, setProfile] = useState<CloserProfile | null>(null);

  // Load the closer's profile (avatar, full name, role, offer) — same
  // data the team overview cards use.
  useEffect(() => {
    fetch(`/api/sales/closer-profiles?closer=${encodeURIComponent(closerEmail)}`)
      .then(r => r.json())
      .then(j => { if (j.profile) setProfile(j.profile); })
      .catch(() => {});
  }, [closerEmail]);

  // Hot list data loads only when the Hot List tab is opened (lazy).
  useEffect(() => {
    if (activeTab !== 'hotlist' || people !== null) return;
    api.list().then(async r => {
      const j = await r.json();
      if (!r.ok) { setHotlistErr(j.error || 'load failed'); return; }
      setPeople(j.people ?? []);
    }).catch(e => setHotlistErr(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, closerEmail]);

  // Share token loads once
  useEffect(() => {
    fetch(`/api/hotlist/share?closer_email=${encodeURIComponent(closerEmail)}`)
      .then(r => r.json())
      .then(j => { if (j.token) setShareToken(j.token); })
      .catch(() => {});
  }, [closerEmail]);

  // Missed EOD count — last 30d Mon-Fri. Drives the header badge so a
  // manager can see at a glance whether this closer has compliance gaps.
  const [missedCount, setMissedCount] = useState<number | null>(null);
  useEffect(() => {
    const label = closerLabel(closerEmail);
    const u = `/api/sales/eod-reports?days=30&closer=${encodeURIComponent(label)}`;
    fetch(u)
      .then(r => r.json())
      .then(j => {
        // Filter by this specific email/name so we don't count team-wide misses
        const myMisses = (j.missed ?? []).filter((m: { email?: string; expected_name?: string }) =>
          (m.email ?? '').toLowerCase() === closerEmail.toLowerCase() ||
          (m.expected_name ?? '').toLowerCase() === label.toLowerCase()
        );
        setMissedCount(myMisses.length);
      })
      .catch(() => setMissedCount(null));
  }, [closerEmail]);

  const [shareErr, setShareErr] = useState<string | null>(null);
  const [mintingShare, setMintingShare] = useState(false);

  async function mintShareToken() {
    setMintingShare(true);
    setShareErr(null);
    try {
      const res = await fetch('/api/hotlist/share', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ closer_email: closerEmail }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `mint failed (${res.status})`);
      if (!j.token) throw new Error('server returned no token');
      setShareToken(j.token);
      setShowShare(true);
    } catch (e) {
      setShareErr(String(e instanceof Error ? e.message : e));
    } finally {
      setMintingShare(false);
    }
  }
  async function revokeShareToken() {
    if (!confirm('Revoke the current share link? The closer will be locked out — mint a new one anytime.')) return;
    setShareErr(null);
    try {
      const res = await fetch(`/api/hotlist/share?closer_email=${encodeURIComponent(closerEmail)}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `revoke failed (${res.status})`);
      }
      setShareToken(null);
      setShowShare(false);
    } catch (e) {
      setShareErr(String(e instanceof Error ? e.message : e));
    }
  }
  function shareUrl(): string {
    if (typeof window === 'undefined' || !shareToken) return '';
    return `${window.location.origin}/h/${shareToken}`;
  }
  async function copyShareUrl() {
    try {
      await navigator.clipboard.writeText(shareUrl());
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {/* clipboard blocked */}
  }

  const tabs: Array<{ id: TabId; label: string; Icon: typeof TrendingUp }> = [
    { id: 'overview',    label: 'Overview',    Icon: TrendingUp },
    { id: 'hotlist',     label: 'Hot List',    Icon: Flame },
    { id: 'closes',      label: 'Closes',      Icon: DollarSign },
    { id: 'projections', label: 'Projections', Icon: Target },
    { id: 'coaching',    label: 'Coaching',    Icon: GraduationCap },
  ];

  return (
    <div>
      {/* Header — closer name, share link, back nav. Shared across all tabs. */}
      <div className="px-6 pt-5 max-w-[1480px] mx-auto">
        <Link href="/sales/team" className="text-xs text-white/40 hover:text-white inline-flex items-center gap-1 mb-3">
          <ArrowLeft size={12} /> Back to Team
        </Link>
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4 min-w-0">
            {profile?.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.avatar_url} alt={profile.full_name}
                className="size-14 rounded-full object-cover flex-shrink-0"/>
            ) : (
              <div className="size-14 rounded-full bg-blue-600/20 text-blue-400 flex items-center justify-center text-lg font-bold flex-shrink-0">
                {initialsFor(profile?.full_name ?? closerLabel(closerEmail))}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-white font-bold text-2xl tracking-tight truncate inline-flex items-center gap-3 flex-wrap">
                <span>{profile?.full_name ?? closerLabel(closerEmail)}</span>
                {missedCount != null && missedCount > 0 && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-rose-900/30 text-rose-200 border border-rose-800/50 font-semibold tracking-normal"
                    title={`${missedCount} missed Mon-Fri EOD${missedCount === 1 ? '' : 's'} in the last 30 days`}
                  >
                    <AlertCircle size={11}/> {missedCount} missed EOD{missedCount === 1 ? '' : 's'} · 30d
                  </span>
                )}
              </h1>
              <p className="text-xs text-white/30 mt-1 inline-flex items-center gap-1.5 flex-wrap">
                <span className="text-white/70">{ROLE_LABEL[profile?.role ?? 'closer']}</span>
                {profile?.offer && <><span>·</span><span className="text-white/70">{profile.offer}</span></>}
                <span>·</span>
                <span className="font-mono">{closerEmail}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {/* Submit EOD — Tally form, opens new tab. Pat
                2026-05-19. Defaults to Sales Rep EOD since this page
                is a closer's profile. */}
            <a
              href="https://tally.so/r/5BeYeb"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-500 rounded-md text-sm font-semibold text-white shadow-lg shadow-blue-600/15"
            >
              <AlertCircle size={14}/> Submit EOD
            </a>
            <button
              onClick={() => { if (shareToken) setShowShare(s => !s); else mintShareToken(); }}
              disabled={mintingShare}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-white/[0.08] hover:border-white/20 hover:bg-white/[0.04] disabled:opacity-50 rounded-md text-sm text-white/60 hover:text-white"
            >
              {mintingShare
                ? <><Loader2 size={14} className="animate-spin"/> Creating…</>
                : <><Share2 size={14}/> {shareToken ? 'Share link' : 'Create share link'}</>}
            </button>
          </div>
        </div>

        {shareErr && (
          <div className="mt-3 bg-rose-900/40 border border-rose-600 rounded px-3 py-2 text-xs text-rose-100">
            ⚠ Share link error: {shareErr}
          </div>
        )}

        {showShare && shareToken && (
          <div className="mt-4 bg-white/[0.02] border border-white/[0.06] rounded-xl p-4">
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className="text-sm text-white font-semibold inline-flex items-center gap-2">
                <Share2 size={14} className="text-blue-400" /> {closerLabel(closerEmail)}&apos;s share link
              </div>
              <button onClick={() => setShowShare(false)} className="text-white/30 hover:text-white p-1"><XIcon size={14}/></button>
            </div>
            <div className="text-[11px] text-white/40 mb-3">
              Send this to {closerLabel(closerEmail)}. They can open the link with no login and see this exact profile. Edits there mirror back here automatically.
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <input
                readOnly value={shareUrl()}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                className="flex-1 min-w-[320px] bg-black/40 border border-white/[0.08] rounded px-3 py-1.5 text-xs text-white/70 font-mono"
              />
              <button onClick={copyShareUrl}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-sm font-semibold transition-colors ${
                  copiedShare ? 'bg-emerald-500/15 text-emerald-400' : 'bg-blue-600 hover:bg-blue-500 text-white'
                }`}>
                {copiedShare ? <><Check size={14}/> Copied</> : <><Copy size={14}/> Copy</>}
              </button>
              <button onClick={revokeShareToken}
                className="text-[11px] text-rose-300 hover:text-rose-200 border border-rose-700/50 hover:bg-rose-900/30 rounded px-2 py-1">
                Revoke
              </button>
            </div>
          </div>
        )}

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
      {activeTab === 'overview' && <CloserOverviewTab closerEmail={closerEmail} />}

      {activeTab === 'hotlist' && (
        <>
          {hotlistErr && (
            <div className="px-6 mt-3 max-w-[1480px] mx-auto">
              <div className="bg-rose-900/40 border border-rose-600 rounded px-4 py-2 text-sm text-rose-100">⚠ {hotlistErr}</div>
            </div>
          )}
          {people === null ? (
            <div className="text-white/40 text-sm flex items-center gap-2 py-8 justify-center">
              <Loader2 size={14} className="animate-spin" /> Loading hot list…
            </div>
          ) : (
            <HotListClient initialPeople={people} api={api} />
          )}
        </>
      )}

      {activeTab === 'closes' && <CloserClosesTab closerEmail={closerEmail} />}
      {activeTab === 'projections' && <CloserProjectionsTab closerEmail={closerEmail} />}
      {activeTab === 'coaching' && <CloserCoachingTab closerEmail={closerEmail} />}
    </div>
  );
}

