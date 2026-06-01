// Sales Team Profiles — overview grid of every closer with rich cards.
//
// Pat 2026-05-14: redesigned to match the spec screenshot:
//   1. Team-summary strip at top (12 KPIs across 2 rows of 6)
//   2. Per-closer cards with avatar circle + full name + offer tag +
//      cash headline + delta + sparkline + 6-cell mini grid +
//      contracted/cash-per-call subline + hot list / coaching badges
//   3. Dashed "+ Add Closer" card at the end
//
// Backed by /api/sales/team-overview (single request).

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Plus, Share2, Users, ArrowUp, ArrowDown, Loader2, Copy, Check,
  X as XIcon, Play, Settings, Upload, Archive, Trash2,
  AlertTriangle, UserPlus, Zap, Shuffle, Wrench,
} from 'lucide-react';
import Sparkline from '@/components/sales/Sparkline';
import TimeframeFilter from '@/components/main/TimeframeFilter';
import SpeedToLeadCard from '@/components/sales/team/SpeedToLeadCard';
import { useTimeframe } from '@/lib/useTimeframe';
import { useTeamLinkBase, useAuthQuery } from '@/lib/sales/use-team-link-base';

interface WeekTotals {
  booked: number;
  showed: number;
  noShows: number;
  cancelled: number;
  closed: number;
  cashCollected: number;
  contractedRevenue: number;
  showRate: number;
  cancelRate: number;
  closeRate: number;
  cashPerCall: number;
  upfrontCashPct: number;
  capacityPct: number;
}
interface CloserProfile {
  closer_email: string;
  full_name: string;
  avatar_url: string | null;
  role: 'closer' | 'setter' | 'csm' | 'manager';
  offer: string | null;
  start_date: string | null;
  is_active: boolean;
  nicknames?: string[];
}
interface SetterStats {
  dials: number;
  connections: number;
  conversations: number;
  quality_conversations: number;
  appointments_set: number;
  sets_showed: number;
  appointments_triaged: number;
  triages_booked: number;
  triages_dqd: number;
  deals_closed_ht: number;
  deals_closed_lt: number;
  cash_collected_sets: number;
  cash_collected_triages: number;
  low_ticket_cash_collected: number;
  talk_time_minutes: number;
  total_cash_collected: number;
  connect_rate: number;
  quality_rate: number;
  show_rate: number;
}
interface CloserBlock {
  profile: CloserProfile;
  current: WeekTotals;
  previous: WeekTotals;
  cash_sparkline: number[];
  hot_list_in_flight: number;
  hot_list_closed: number;
  coaching_avg_score: number | null;
  setter_current?: SetterStats | null;
  setter_previous?: SetterStats | null;
}
interface TeamOverviewResponse {
  week_start: string;
  week_end: string;
  team_totals: { current: WeekTotals; previous: WeekTotals };
  closers: CloserBlock[];
  profile_schema_missing: boolean;
  coaching_schema_missing: boolean;
}

const fmtUSD = (n: number) => `$${Math.round(n).toLocaleString()}`;
const fmtCurrencyShort = (n: number) => {
  if (Math.abs(n) >= 1000) return `$${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `$${Math.round(n).toLocaleString()}`;
};
function closerSlug(email: string): string {
  return email.toLowerCase().split('@')[0].replace(/\./g, '-');
}
function initialsFor(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('');
}
// Card subtitle. Setters/CSMs/managers should NOT render "Closer" by
// default. Order of precedence: explicit offer → role label.
function subtitleFor(p: { role: string; offer: string | null }): string {
  if (p.role === 'setter') return p.offer ? `Setter · ${p.offer}` : 'Setter';
  if (p.role === 'csm')    return p.offer ? `CSM · ${p.offer}`    : 'CSM';
  if (p.role === 'manager') return 'Manager';
  return p.offer || 'Closer';
}

// Stable accent per closer (slug → palette index). Same idea as the spec
// but keyed off the email so leavers stay color-stable in history.
const PALETTE = [
  { bg: 'bg-blue-600/20', fg: 'text-blue-400' },
  { bg: 'bg-amber-600/20', fg: 'text-amber-400' },
  { bg: 'bg-emerald-600/20', fg: 'text-emerald-400' },
  { bg: 'bg-violet-600/20', fg: 'text-violet-400' },
  { bg: 'bg-rose-600/20', fg: 'text-rose-400' },
  { bg: 'bg-cyan-600/20', fg: 'text-cyan-400' },
];
function paletteFor(email: string) {
  let h = 0;
  for (let i = 0; i < email.length; i++) h = (h * 31 + email.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}

/** Client-side filter for the All / Closers / Setters tabs. Archived is
 * handled server-side (separate API call). */
function filteredClosers(closers: CloserBlock[], filter: FilterTab): CloserBlock[] {
  if (filter === 'all' || filter === 'archived') return closers;
  return closers.filter(c => c.profile.role === filter);
}

type FilterTab = 'all' | 'closer' | 'setter' | 'archived';
type ViewMode = 'cards' | 'leaderboard';

/** Commission rates per spec (Business Brain PDF, page 4):
 *  - Closers earn 10% of new cash collected
 *  - Setters earn 5% of new cash collected from sets they made
 *  Stored centrally so the rate appears in only one place. */
const COMMISSION_RATE = { closer: 0.10, setter: 0.05, csm: 0, manager: 0 } as const;

/**
 * Pat 2026-05-18 — `publicToken` is set when this component is
 * mounted from /h/<token> (manager share link).
 *
 * Pat 2026-05-18 (afternoon update): the manager share link now
 * grants FULL functionality — Add Salesperson, edit/archive cards,
 * mint share links, everything. Same as the internal /sales/team page.
 * The token itself is the access control (validated server-side in
 * /api/hotlist/public). `isPublic` is therefore hard-coded false here
 * so every existing `!isPublic && …` gate falls through to "show".
 *
 * The prop is kept for backward-compat with PublicSalesTeamShell and
 * in case a read-only link ever becomes desirable in the future.
 */
export function SalesTeamOverview({ publicToken }: { publicToken?: string } = {}) {
  const isPublic = false;
  // Pat 2026-05-18: when the page is rendered via the public manager
  // share link, every API call needs ?t=<token> so the dashboard cookie
  // gate doesn't reject it. authQuery() returns '' for internal users
  // (uses the cookie) and '?t=…' / '&t=…' for the public viewer.
  const authQuery = (hasExistingParams = false) =>
    publicToken ? `${hasExistingParams ? '&' : '?'}t=${encodeURIComponent(publicToken)}` : '';
  const tf = useTimeframe();
  const [data, setData] = useState<TeamOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [view, setView] = useState<ViewMode>('cards');
  /** Leaderboard sort — column key + asc/desc. Defaults to highest cash. */
  const [sortKey, setSortKey] = useState<string>('cashCollected');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [showAdd, setShowAdd] = useState(false);
  const [editingProfile, setEditingProfile] = useState<CloserProfile | null>(null);

  // Manager-scope share link (unchanged from the old page).
  const [managerToken, setManagerToken] = useState<string | null>(null);
  const [showManagerShare, setShowManagerShare] = useState(false);
  const [copiedManager, setCopiedManager] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);

  useEffect(() => {
    fetch(`/api/hotlist/share?scope=manager${authQuery(true)}`)
      .then(r => r.json())
      .then(j => { if (j.token) setManagerToken(j.token); })
      .catch(() => {});
  }, []);

  function load() {
    setLoading(true);
    setErr(null);
    // Build URL — archived flag + timeframe range. The endpoint computes
    // current vs previous-period deltas from these dates.
    const sp = new URLSearchParams();
    if (filter === 'archived') sp.set('archived', '1');
    if (tf.from) sp.set('from', tf.from);
    if (tf.to)   sp.set('to',   tf.to);
    if (publicToken) sp.set('t', publicToken);
    fetch(`/api/sales/team-overview?${sp.toString()}`)
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'load failed');
        return j as TeamOverviewResponse;
      })
      .then(setData)
      .catch(e => setErr(String(e instanceof Error ? e.message : e)))
      .finally(() => setLoading(false));
  }
  // Re-fetch when the archived filter flips OR the timeframe changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [filter === 'archived', tf.from, tf.to]);

  async function mintManagerToken() {
    const res = await fetch(`/api/hotlist/share${authQuery()}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scope: 'manager' }),
    });
    const j = await res.json();
    if (j.token) { setManagerToken(j.token); setShowManagerShare(true); }
  }
  async function revokeManagerToken() {
    if (!confirm('Revoke the sales-manager share link? They\'ll be locked out — mint a new one anytime.')) return;
    await fetch(`/api/hotlist/share?scope=manager${authQuery(true)}`, { method: 'DELETE' });
    setManagerToken(null);
    setShowManagerShare(false);
  }
  function managerShareUrl(): string {
    if (typeof window === 'undefined' || !managerToken) return '';
    return `${window.location.origin}/h/${managerToken}`;
  }
  async function copyManagerUrl() {
    try {
      await navigator.clipboard.writeText(managerShareUrl());
      setCopiedManager(true);
      setTimeout(() => setCopiedManager(false), 2000);
    } catch { /* clipboard blocked */ }
  }

  return (
    <div className="px-6 py-5 space-y-5 max-w-[1480px] mx-auto">
      {/* Walkthrough video — Supercut embed. Pat 2026-05-19: swapped
          from the old Loom recording to a fresh Supercut walkthrough
          covering the rebuilt Sales Team page (capacity bars, hiring
          signal, EOD compliance, projections rebuild, coaching). */}
      <div>
        <button
          onClick={() => setWalkthroughOpen(o => !o)}
          className="inline-flex items-center gap-2 bg-gray-900/60 hover:bg-gray-800 border border-gray-700 text-gray-200 text-sm font-medium px-4 py-2 rounded-lg"
        >
          {walkthroughOpen
            ? <><XIcon size={14} /><span>Close walkthrough</span></>
            : <><Play size={14} fill="currentColor" /><span>How to use this dashboard</span></>}
        </button>
        {walkthroughOpen && (
          <div className="mt-3 max-w-4xl border border-gray-700 rounded-2xl overflow-hidden bg-black" style={{ aspectRatio: '16 / 9' }}>
            <iframe
              src="https://supercut.ai/embed/license-scale/lwkSfZHCaeVdlXbz18J6Yr?embed=full"
              allow="clipboard-write; encrypted-media; picture-in-picture"
              allowFullScreen
              className="w-full h-full"
              title="Sales Team Dashboard Guide"
            />
          </div>
        )}
      </div>

      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-white font-bold text-2xl tracking-tight inline-flex items-center gap-2">
            <Users size={22} className="text-blue-400" /> Sales Team
          </h1>
          <p className="text-sm text-white/40 mt-1">
            Click any team member to see their full profile.
            {tf.label && <span className="ml-2 text-white/30">· {tf.label}</span>}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <TimeframeFilter />
          {!isPublic && (
            <button
              onClick={() => { if (managerToken) setShowManagerShare(s => !s); else mintManagerToken(); }}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-white/[0.08] hover:border-white/20 hover:bg-white/[0.04] rounded-md text-sm text-white/60 hover:text-white"
            >
              <Share2 size={14} /> {managerToken ? 'Manager link' : 'Manager share link'}
            </button>
          )}
          {!isPublic && (
            <button
              onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-500 rounded-md text-sm font-semibold text-white"
            >
              <Plus size={14} /> Add Salesperson
            </button>
          )}
        </div>
      </div>

      {showManagerShare && managerToken && (
        <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4">
          <div className="flex items-center justify-between gap-3 mb-2">
            <div className="text-sm text-white font-semibold inline-flex items-center gap-2">
              <Share2 size={14} className="text-blue-400" /> Sales manager share link
            </div>
            <button onClick={() => setShowManagerShare(false)} className="text-white/30 hover:text-white p-1"><XIcon size={14}/></button>
          </div>
          <div className="text-[11px] text-white/40 mb-3">
            Sales manager hits this URL and sees the team overview with edit access on every closer.
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <input readOnly value={managerShareUrl()}
              onClick={(e) => (e.target as HTMLInputElement).select()}
              className="flex-1 min-w-[320px] bg-black/40 border border-white/[0.08] rounded px-3 py-1.5 text-xs text-white/70 font-mono"/>
            <button onClick={copyManagerUrl}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-sm font-semibold transition-colors ${
                copiedManager ? 'bg-emerald-500/15 text-emerald-400' : 'bg-blue-600 hover:bg-blue-500 text-white'
              }`}>
              {copiedManager ? <><Check size={14}/> Copied</> : <><Copy size={14}/> Copy</>}
            </button>
            <button onClick={revokeManagerToken}
              className="text-[11px] text-rose-300 hover:text-rose-200 border border-rose-700/50 hover:bg-rose-900/30 rounded px-2 py-1">
              Revoke
            </button>
          </div>
        </div>
      )}

      {err && <div className="bg-rose-900/40 border border-rose-600 rounded px-4 py-2 text-sm text-rose-100">⚠ {err}</div>}

      {loading && !data && (
        <div className="text-white/40 text-sm flex items-center gap-2 py-8 justify-center">
          <Loader2 size={14} className="animate-spin" /> Loading team overview…
        </div>
      )}

      {data && (
        <>
          {/* Filter tabs — All / Closers / Setters / Archived. The first
              three filter client-side on profile.role; Archived re-fetches
              the inactive set from the server. */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-md border border-white/[0.08] overflow-hidden text-xs">
              {([
                { k: 'all',      label: 'All' },
                { k: 'closer',   label: 'Closers' },
                { k: 'setter',   label: 'Setters' },
                { k: 'archived', label: 'Archived' },
              ] as Array<{ k: FilterTab; label: string }>).map(t => (
                <button
                  key={t.k}
                  onClick={() => setFilter(t.k)}
                  className={`px-3 py-1.5 transition-colors ${
                    filter === t.k
                      ? (t.k === 'archived'
                          ? 'bg-white/10 text-white'
                          : 'bg-blue-600/15 text-blue-400')
                      : 'bg-white/[0.03] text-white/40 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {filter !== 'archived' && data.closers.length > 0 && (
              <span className="text-xs text-white/40">
                Showing {filteredClosers(data.closers, filter).length} of {data.closers.length}
              </span>
            )}

            {/* Cards / Leaderboard view toggle (PDF page 4 — Pat
                wants a sortable table view for use on sales-team calls). */}
            <div className="ml-auto inline-flex rounded-md border border-white/[0.08] overflow-hidden text-xs">
              {([
                { v: 'cards',        label: 'Cards' },
                { v: 'leaderboard',  label: 'Leaderboard' },
              ] as Array<{ v: ViewMode; label: string }>).map(t => (
                <button
                  key={t.v}
                  onClick={() => setView(t.v)}
                  className={`px-3 py-1.5 transition-colors ${
                    view === t.v
                      ? 'bg-blue-600/15 text-blue-400'
                      : 'bg-white/[0.03] text-white/40 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Team summary — 12 KPIs in 2 rows of 6. Only on the live views,
              not on the Archived tab. */}
          {filter !== 'archived' && <TeamSummaryStrip data={data} />}

          {/* Hiring Signal — synthesises capacity + close-rate health into
              a single "should I hire" verdict so Pat doesn't have to
              read the cards individually. */}
          {filter !== 'archived' && <HiringSignalCard data={data} />}

          {/* Speed to Lead — phone setter KPI. Pat 2026-05-19. */}
          {filter !== 'archived' && <SpeedToLeadCard />}

          {/* Cards / Leaderboard branch */}
          {filter === 'archived' && data.closers.length === 0 ? (
            <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-8 text-center text-white/40 text-sm">
              No archived profiles. Archive someone from their Edit modal to see them here.
            </div>
          ) : view === 'leaderboard' ? (
            <LeaderboardTable
              blocks={filteredClosers(data.closers, filter)}
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={(k) => {
                if (sortKey === k) setSortDir(d => d === 'desc' ? 'asc' : 'desc');
                else { setSortKey(k); setSortDir('desc'); }
              }}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredClosers(data.closers, filter).map(c => (
                <CloserCard
                  key={c.profile.closer_email}
                  block={c}
                  archived={filter === 'archived'}
                  onEdit={() => setEditingProfile(c.profile)}
                  isPublic={isPublic}
                />
              ))}
              {filter !== 'archived' && !isPublic && (
                <button
                  onClick={() => setShowAdd(true)}
                  className="rounded-xl border border-dashed border-white/[0.08] bg-transparent hover:bg-white/[0.02] hover:border-white/[0.15] transition-all p-5 flex flex-col items-center justify-center gap-3 min-h-[280px]"
                >
                  <div className="size-12 rounded-full border border-white/[0.1] flex items-center justify-center">
                    <Plus size={20} className="text-white/30" />
                  </div>
                  <span className="text-sm font-medium text-white/30">Add Salesperson</span>
                </button>
              )}
            </div>
          )}
        </>
      )}

      {showAdd && (
        <AddCloserModal onClose={() => setShowAdd(false)} onSaved={() => { setShowAdd(false); load(); }} />
      )}
      {editingProfile && (
        <EditProfileModal
          profile={editingProfile}
          onClose={() => setEditingProfile(null)}
          onSaved={() => { setEditingProfile(null); load(); }}
        />
      )}
    </div>
  );
}

function TeamSummaryStrip({ data }: { data: TeamOverviewResponse }) {
  const c = data.team_totals.current;
  const p = data.team_totals.previous;
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-5 mb-5">
        <TeamStat label="Calls Booked"  value={c.booked.toString()}  delta={c.booked - p.booked}/>
        <TeamStat label="Calls Showed"  value={c.showed.toString()}  delta={c.showed - p.showed}/>
        <TeamStat label="No-Shows"      value={c.noShows.toString()} delta={c.noShows - p.noShows} invert/>
        <TeamStat label="Cancels"       value={c.cancelled.toString()} delta={c.cancelled - p.cancelled} invert/>
        <TeamStat label="Show Rate"     value={`${c.showRate}%`}     delta={c.showRate - p.showRate}     suffix="%"/>
        <TeamStat label="Cancel Rate"   value={`${c.cancelRate}%`}   delta={c.cancelRate - p.cancelRate} suffix="%" invert/>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-5">
        <TeamStat label="Closed"        value={c.closed.toString()}  delta={c.closed - p.closed}/>
        <TeamStat label="Close Rate"    value={`${c.closeRate}%`}    delta={c.closeRate - p.closeRate}   suffix="%"/>
        <TeamStat label="Cash Collected" value={fmtCurrencyShort(c.cashCollected)} delta={c.cashCollected - p.cashCollected} format="currency"/>
        <TeamStat label="UF Cash %"     value={`${c.upfrontCashPct}%`} delta={c.upfrontCashPct - p.upfrontCashPct} suffix="%"/>
        <TeamStat label="Cash / Call"   value={fmtUSD(c.cashPerCall)} delta={c.cashPerCall - p.cashPerCall} format="currency"/>
        <TeamStat label="Team Capacity" value={`${c.capacityPct}%`}   delta={c.capacityPct - p.capacityPct} suffix="%"/>
      </div>
    </div>
  );
}

function TeamStat({
  label, value, delta, suffix, format, invert,
}: {
  label: string; value: string; delta: number;
  suffix?: string; format?: 'currency'; invert?: boolean;
}) {
  const positive = invert ? delta < 0 : delta > 0;
  const negative = invert ? delta > 0 : delta < 0;
  const fmt = format === 'currency'
    ? `${delta >= 0 ? '+' : ''}${fmtCurrencyShort(delta)}`
    : `${delta >= 0 ? '+' : ''}${delta}${suffix ?? ''}`;
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wider text-white/40 mb-1.5">{label}</div>
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-2xl font-bold text-white tabular-nums leading-none">{value}</span>
        {delta !== 0 && (
          <span className={`inline-flex items-center gap-0.5 text-sm font-medium ${
            positive ? 'text-emerald-400' : negative ? 'text-rose-400' : 'text-white/30'
          }`}>
            {delta > 0 ? <ArrowUp size={12}/> : <ArrowDown size={12}/>}
            {fmt}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Hiring Signal — "should I hire another closer right now?"
 *
 * Pat 2026-05-19. Capacity % per closer doesn't answer hiring on its
 * own. A closer at 110% capacity might mean (a) hire more closers, OR
 * (b) other closers have headroom and we should rebalance leads, OR
 * (c) close rate is so weak that more capacity won't generate more
 * revenue — fix conversion first.
 *
 * Rule engine (top-match wins, evaluated in order):
 *
 *   HIRE        : team capacity ≥ 95% AND ≥ 75% of closers individually
 *                  at ≥ 90%. Calendar is full across the board — adding
 *                  another closer is the constraint to relax.
 *   REBALANCE   : team capacity ≥ 75% BUT max(closer_capacity) >= 110%
 *                  AND min(closer_capacity) <= 60%. One closer drowning
 *                  while another has slack — distribute leads better
 *                  before hiring.
 *   FIX QUALITY : team capacity ≥ 70% AND team close_rate < 25%. Capacity
 *                  is real but conversion is the bottleneck — close-rate
 *                  fixes have higher ROI than adding headcount.
 *   HEADROOM    : team capacity ≤ 55%. You have spare capacity, no hire
 *                  needed. Consider whether all current closers are
 *                  pulling their weight (look at per-closer numbers).
 *   HEALTHY     : everything else. 55%-95% capacity with even distribution
 *                  and a working close rate — keep current team size.
 *
 * Also shows: "If you added 1 closer" — what team capacity drops to
 * assuming a new closer absorbs a full-capacity share. Lets Pat
 * quickly model "what if". */
function HiringSignalCard({ data }: { data: TeamOverviewResponse }) {
  // Only look at active closers (not setters, not managers, not CSMs)
  const closers = data.closers.filter(c => c.profile.role === 'closer');
  if (closers.length === 0) {
    return null;
  }

  const capacities = closers.map(c => c.current.capacityPct);
  const teamCap = data.team_totals.current.capacityPct;
  const teamClose = data.team_totals.current.closeRate;
  const max = Math.max(...capacities);
  const min = Math.min(...capacities);
  const atOrOver90 = capacities.filter(p => p >= 90).length;
  const atOrOver90Pct = atOrOver90 / closers.length;

  // Top-match rule resolution
  let verdict: 'hire' | 'rebalance' | 'quality' | 'headroom' | 'healthy';
  let reason: string;
  if (teamCap >= 95 && atOrOver90Pct >= 0.75) {
    verdict = 'hire';
    reason = `Team running at ${teamCap}% capacity with ${atOrOver90} of ${closers.length} closers at 90%+. Calendar is full across the board — hiring relaxes the constraint.`;
  } else if (teamCap >= 75 && max >= 110 && min <= 60) {
    verdict = 'rebalance';
    reason = `One closer at ${max}% while another sits at ${min}%. Distribute leads more evenly before hiring — you're paying for unused capacity.`;
  } else if (teamCap >= 70 && teamClose < 25) {
    verdict = 'quality';
    reason = `Team is ${teamCap}% booked but close rate is only ${teamClose}%. More closers won't help if calls aren't converting — coach close-rate first.`;
  } else if (teamCap <= 55) {
    verdict = 'headroom';
    reason = `Team is only ${teamCap}% booked. You have room — focus on lead volume / setter performance, not headcount.`;
  } else {
    verdict = 'healthy';
    reason = `Team at ${teamCap}% capacity with workable distribution (${min}% – ${max}%). No hire needed; monitor for sustained 90%+ trend.`;
  }

  // "What if we hired one more closer?" — assume the new closer absorbs
  // a full Mon-Fri × 8/day slot. Recompute team capacity with the larger
  // denominator. Useful for Pat to see how much breathing room a hire
  // actually buys him.
  const projectedCapacityWithHire = (() => {
    if (closers.length === 0) return teamCap;
    const newCloserCount = closers.length + 1;
    // Current team cap = booked / (closers × biz_days × 8). Increase
    // closers by 1; booked stays the same.
    return Math.round((teamCap * closers.length) / newCloserCount);
  })();

  const styling = {
    hire:      { Icon: UserPlus,       tone: 'bg-cyan-900/30 border-cyan-700/50 text-cyan-200',     accent: 'text-cyan-300',    headline: 'HIRE A CLOSER' },
    rebalance: { Icon: Shuffle,        tone: 'bg-amber-900/30 border-amber-700/50 text-amber-200',  accent: 'text-amber-300',   headline: 'REBALANCE LEADS' },
    quality:   { Icon: Wrench,         tone: 'bg-violet-900/30 border-violet-700/50 text-violet-200', accent: 'text-violet-300', headline: 'FIX CLOSE RATE FIRST' },
    headroom:  { Icon: Zap,            tone: 'bg-rose-900/30 border-rose-700/50 text-rose-200',     accent: 'text-rose-300',    headline: 'HEADROOM — NO HIRE' },
    healthy:   { Icon: Check,          tone: 'bg-emerald-900/30 border-emerald-700/50 text-emerald-200', accent: 'text-emerald-300', headline: 'HEALTHY — KEEP TEAM SIZE' },
  }[verdict];

  return (
    <div className={`rounded-xl border p-5 ${styling.tone}`}>
      <div className="flex items-start gap-4 flex-wrap">
        <div className="size-12 rounded-lg bg-white/[0.06] flex items-center justify-center flex-shrink-0">
          <styling.Icon size={20} />
        </div>
        <div className="flex-1 min-w-[300px]">
          <div className={`text-[10px] uppercase tracking-wider font-bold ${styling.accent}`}>
            Hiring Signal
          </div>
          <div className="text-lg font-bold text-white mt-0.5">{styling.headline}</div>
          <div className="text-sm text-white/70 mt-1.5 leading-relaxed">{reason}</div>
        </div>
        {/* Right column: stats panel */}
        <div className="flex items-stretch gap-3 ml-auto">
          <SignalStat label="Team capacity" value={`${teamCap}%`} accent={styling.accent}/>
          <SignalStat label="Closers" value={`${closers.length}`}/>
          {verdict === 'hire' && (
            <SignalStat label="With +1 closer" value={`${projectedCapacityWithHire}%`} hint="drops to"/>
          )}
        </div>
      </div>

      {/* Per-closer capacity strip — visual diagnostic */}
      <div className="mt-4 pt-4 border-t border-white/[0.06]">
        <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold mb-2">
          Per-closer capacity (this period)
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
          {closers.map((c) => {
            const pct = c.current.capacityPct;
            const fillPct = Math.min(100, Math.max(0, pct));
            let barTone: string;
            if (pct >= 100)      barTone = 'bg-cyan-400';
            else if (pct >= 80)  barTone = 'bg-emerald-400';
            else if (pct >= 50)  barTone = 'bg-amber-400';
            else                 barTone = 'bg-rose-400';
            return (
              <div key={c.profile.closer_email} className="bg-black/30 rounded-md p-2.5">
                <div className="flex items-center justify-between text-[11px] mb-1.5">
                  <span className="text-white/70 truncate font-medium">{c.profile.full_name}</span>
                  <span className="text-white tabular-nums font-bold">{pct}%</span>
                </div>
                <div className="relative h-1 bg-white/[0.06] rounded overflow-hidden">
                  <div className={`h-full ${barTone}`} style={{ width: `${fillPct}%` }}/>
                  <div className="absolute top-0 bottom-0 right-0 w-px bg-white/30" />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SignalStat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: string }) {
  return (
    <div className="bg-black/30 rounded-md px-3 py-2 min-w-[100px]">
      <div className="text-[9px] uppercase tracking-wider text-white/40 font-semibold">{label}</div>
      <div className={`text-xl font-bold tabular-nums mt-0.5 ${accent ?? 'text-white'}`}>{value}</div>
      {hint && <div className="text-[9px] text-white/30 mt-0.5">{hint}</div>}
    </div>
  );
}

/** Sortable leaderboard table — used on sales-team calls to rank
 *  performance. Per Business Brain PDF page 4:
 *  - Closer cols:  Show% / Close% / Deals / Cash / Cash/call / Commission
 *  - Setter cols:  Speed to Lead / Appts Set / Clients Closed / Cash / Commission
 *  Falls back to the closer schema when role is csm/manager. */
function LeaderboardTable({
  blocks, sortKey, sortDir, onSort,
}: {
  blocks: CloserBlock[];
  sortKey: string;
  sortDir: 'asc' | 'desc';
  onSort: (k: string) => void;
}) {
  // Sort once, render two tables OR a single mixed table. We render one
  // table grouped by role-bucket: closers first, then setters, then
  // CSMs/managers. Within each bucket, sort by sortKey.
  const closers  = blocks.filter(b => b.profile.role === 'closer' || b.profile.role === 'csm' || b.profile.role === 'manager');
  const setters  = blocks.filter(b => b.profile.role === 'setter');

  function commissionFor(b: CloserBlock): number {
    const rate = COMMISSION_RATE[b.profile.role] ?? 0;
    return b.current.cashCollected * rate;
  }
  function valueFor(b: CloserBlock, k: string): number {
    switch (k) {
      case 'showRate':       return b.current.showRate;
      case 'closeRate':      return b.current.closeRate;
      case 'closed':         return b.current.closed;
      case 'cashCollected':  return b.current.cashCollected;
      case 'cashPerCall':    return b.current.cashPerCall;
      case 'booked':         return b.current.booked;
      case 'commission':     return commissionFor(b);
      default:               return 0;
    }
  }
  function sortBlocks(arr: CloserBlock[]): CloserBlock[] {
    const out = [...arr];
    out.sort((a, b) => {
      const av = valueFor(a, sortKey);
      const bv = valueFor(b, sortKey);
      return sortDir === 'desc' ? bv - av : av - bv;
    });
    return out;
  }

  const sortedClosers = sortBlocks(closers);
  const sortedSetters = sortBlocks(setters);

  return (
    <div className="space-y-4">
      {sortedClosers.length > 0 && (
        <LeaderTable
          title="Closers"
          rows={sortedClosers}
          cols={[
            { key: 'showRate',      label: 'Show %',     fmt: (n) => `${Math.round(n)}%`,     align: 'right' },
            { key: 'closeRate',     label: 'Close %',    fmt: (n) => `${Math.round(n)}%`,     align: 'right' },
            { key: 'closed',        label: 'Deals',      fmt: (n) => n.toLocaleString(),      align: 'right' },
            { key: 'cashCollected', label: 'Cash',       fmt: (n) => fmtCurrencyShort(n),     align: 'right' },
            { key: 'cashPerCall',   label: 'Cash/Call',  fmt: (n) => `$${Math.round(n)}`,     align: 'right' },
            { key: 'commission',    label: 'Commission', fmt: (n) => fmtCurrencyShort(n),     align: 'right', accent: 'text-emerald-300' },
          ]}
          valueFor={valueFor}
          commissionFor={commissionFor}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
      )}
      {sortedSetters.length > 0 && (
        <LeaderTable
          title="Setters"
          rows={sortedSetters}
          cols={[
            // Speed-to-lead, Connections, Conversations etc. need new
            // data sources (lead-creation + first-contact timestamps).
            // Surfaced as "—" with a tooltip until pillar work lands.
            { key: 'booked',        label: 'Appts Set',  fmt: (n) => n.toLocaleString(), align: 'right' },
            { key: 'closed',        label: 'Closed',     fmt: (n) => n.toLocaleString(), align: 'right' },
            { key: 'cashCollected', label: 'Cash',       fmt: (n) => fmtCurrencyShort(n), align: 'right' },
            { key: 'commission',    label: 'Commission', fmt: (n) => fmtCurrencyShort(n), align: 'right', accent: 'text-emerald-300' },
          ]}
          valueFor={valueFor}
          commissionFor={commissionFor}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
      )}
      {sortedClosers.length === 0 && sortedSetters.length === 0 && (
        <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-8 text-center text-white/40 text-sm">
          No salespeople match the current filter.
        </div>
      )}
    </div>
  );
}

interface LeaderCol {
  key: string;
  label: string;
  fmt: (n: number) => string;
  align: 'left' | 'right';
  accent?: string;
}
function LeaderTable({
  title, rows, cols, valueFor, commissionFor: _commissionFor, sortKey, sortDir, onSort,
}: {
  title: string;
  rows: CloserBlock[];
  cols: LeaderCol[];
  valueFor: (b: CloserBlock, k: string) => number;
  commissionFor: (b: CloserBlock) => number;
  sortKey: string;
  sortDir: 'asc' | 'desc';
  onSort: (k: string) => void;
}) {
  // Rewrites the closer-name link to stay within /h/<token> when the
  // page is rendered via the public manager share link. Otherwise
  // points at the internal /sales/team route.
  const linkBase = useTeamLinkBase();
  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl overflow-hidden">
      <div className="px-5 py-3 border-b border-white/[0.06] flex items-center justify-between">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        <span className="text-xs text-white/30">{rows.length}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/[0.06] bg-white/[0.01]">
              <th className="text-left px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30 w-8">#</th>
              <th className="text-left px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Name</th>
              {cols.map(c => (
                <th key={c.key}
                  onClick={() => onSort(c.key)}
                  className={`text-${c.align} px-4 py-3 text-[10px] font-semibold uppercase tracking-wider cursor-pointer transition-colors ${
                    sortKey === c.key ? 'text-blue-400' : 'text-white/30 hover:text-white/60'
                  }`}>
                  <span className="inline-flex items-center gap-1">
                    {c.label}
                    {sortKey === c.key && (sortDir === 'desc' ? <ArrowDown size={10}/> : <ArrowUp size={10}/>)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((b, idx) => {
              const p = b.profile;
              const palette = paletteFor(p.closer_email);
              return (
                <tr key={p.closer_email} className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors">
                  <td className="px-4 py-3 text-white/30 tabular-nums">{idx + 1}</td>
                  <td className="px-4 py-3">
                    <Link href={`${linkBase}/${closerSlug(p.closer_email)}`} className="inline-flex items-center gap-2 group">
                      {p.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.avatar_url} alt={p.full_name} className="size-7 rounded-full object-cover flex-shrink-0"/>
                      ) : (
                        <div className={`size-7 rounded-full flex items-center justify-center text-[10px] font-bold flex-shrink-0 ${palette.bg} ${palette.fg}`}>
                          {initialsFor(p.full_name)}
                        </div>
                      )}
                      <span className="text-white group-hover:text-blue-300 font-medium">{p.full_name}</span>
                    </Link>
                  </td>
                  {cols.map(c => {
                    const v = valueFor(b, c.key);
                    return (
                      <td key={c.key} className={`px-4 py-3 text-${c.align} tabular-nums ${c.accent ?? 'text-white/70'}`}>
                        {c.fmt(v)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CloserCard({ block, onEdit, archived = false, isPublic = false }: { block: CloserBlock; onEdit: () => void; archived?: boolean; isPublic?: boolean }) {
  const p = block.profile;
  const [shareState, setShareState] = useState<'idle' | 'minting' | 'copied' | 'err'>('idle');
  const [shareErr, setShareErr] = useState<string | null>(null);
  // Stay inside /h/<token>/... when rendered via the public manager
  // share link; fall back to /sales/team otherwise.
  const linkBase = useTeamLinkBase();
  const authQuery = useAuthQuery();

  // One-click "copy share link". Reuses the existing token if present;
  // mints a fresh one otherwise. Writes to the clipboard and shows a
  // 2-second "Copied" indicator. Errors surface as a brief tooltip.
  async function copyShareLink(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setShareState('minting');
    setShareErr(null);
    try {
      // GET first — returns existing token if one exists
      let r = await fetch(`/api/hotlist/share?closer_email=${encodeURIComponent(p.closer_email)}${authQuery(true)}`);
      let j = await r.json().catch(() => ({}));
      let token: string | undefined = j.token;
      if (!token) {
        // No existing token, mint one
        r = await fetch(`/api/hotlist/share${authQuery()}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ closer_email: p.closer_email }),
        });
        j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `mint failed (${r.status})`);
        token = j.token;
      }
      if (!token) throw new Error('no token returned');
      const url = `${window.location.origin}/h/${token}`;
      await navigator.clipboard.writeText(url);
      setShareState('copied');
      setTimeout(() => setShareState('idle'), 2000);
    } catch (err) {
      setShareErr(String(err instanceof Error ? err.message : err));
      setShareState('err');
      setTimeout(() => setShareState('idle'), 3000);
    }
  }
  const cur = block.current;
  const prev = block.previous;
  const palette = paletteFor(p.closer_email);
  const cashDelta = cur.cashCollected - prev.cashCollected;
  const showDelta = cur.showRate - prev.showRate;
  const closeDelta = cur.closeRate - prev.closeRate;
  const sparkColor = cashDelta >= 0 ? '#34d399' : '#f87171';

  return (
    <div className={`relative group ${archived ? 'opacity-60' : ''}`}>
      <Link
        href={`${linkBase}/${closerSlug(p.closer_email)}`}
        className="block rounded-xl border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/[0.12] transition-all p-5"
      >
        {archived && (
          <div className="absolute top-3 left-3 text-[10px] uppercase tracking-wider font-bold px-1.5 py-0.5 bg-gray-800 text-white/40 border border-gray-700 rounded">
            Archived
          </div>
        )}
        {/* Header row: avatar + name/offer + sparkline */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3 min-w-0">
            {p.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.avatar_url} alt={p.full_name} className="size-10 rounded-full object-cover flex-shrink-0" />
            ) : (
              <div className={`size-10 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${palette.bg} ${palette.fg}`}>
                {initialsFor(p.full_name)}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-semibold text-white group-hover:text-blue-300 transition-colors truncate">{p.full_name}</div>
              <div className="text-xs text-white/30 truncate">{subtitleFor(p)}</div>
            </div>
          </div>
          <Sparkline data={block.cash_sparkline} width={80} height={28} color={sparkColor}/>
        </div>

        {/* Cash headline + delta */}
        <div className="flex items-end gap-2 mb-3">
          <span className="text-2xl font-bold text-white tabular-nums">{fmtCurrencyShort(cur.cashCollected)}</span>
          <span className="text-xs text-white/30 mb-1">cash</span>
          {cashDelta !== 0 && (
            <span className={`inline-flex items-center gap-0.5 text-xs font-medium mb-1 ${cashDelta > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {cashDelta > 0 ? <ArrowUp size={11}/> : <ArrowDown size={11}/>}
              {cashDelta > 0 ? '+' : ''}{fmtCurrencyShort(cashDelta)}
            </span>
          )}
        </div>

        {/* Capacity bar — drives lead routing decisions. < 50% = give them
         *  best leads, 100%+ = overbooked. Baseline: 8 calls/day. */}
        {p.role !== 'setter' && (
          <CapacityBar capacityPct={cur.capacityPct} booked={cur.booked} />
        )}

        {/* 3x2 mini grid — role-aware (PDF page 3: setters need
            different metrics than closers). Closer focus: pipeline +
            close performance. Setter focus: volume + show-through +
            attribution-to-cash. Speed to Lead / Dials / Connections /
            Demos Confirmed need new data sources — left as placeholders
            for setters until the data pillar lands. */}
        {p.role === 'setter' ? (
          // Setter cards pull from t22_phone_setter_eod_reports. Show %
          // intentionally NOT surfaced — Sets Showed is a different cohort
          // than Appts Set (a set today shows in 2-4 days), so the ratio
          // is time-mismatched and reads >100% any week prior-set
          // appointments show up. Connect % (connections / dials) is a
          // proper same-day setter rate and goes here instead.
          (() => {
            const s = block.setter_current;
            const hasT22 = !!(s && (s.dials > 0 || s.appointments_set > 0 || s.conversations > 0));
            return (
              <div className="grid grid-cols-3 gap-2 mb-3">
                <MiniStat label="Dials"       value={hasT22 ? s!.dials.toString() : '—'} />
                <MiniStat label="Connects"    value={hasT22 ? s!.connections.toString() : '—'} />
                <MiniStat label="Connect %"   value={hasT22 ? `${Math.min(100, s!.connect_rate)}%` : '—'} />
                <MiniStat label="Conv"        value={hasT22 ? s!.conversations.toString() : '—'} />
                <MiniStat label="Appts Set"   value={hasT22 ? s!.appointments_set.toString() : cur.booked.toString()} />
                <MiniStat label="Sets Showed" value={hasT22 ? s!.sets_showed.toString() : cur.showed.toString()} />
              </div>
            );
          })()
        ) : (
          <div className="grid grid-cols-3 gap-2 mb-3">
            <MiniStat label="Booked" value={cur.booked.toString()} />
            <MiniStat label="Showed" value={cur.showed.toString()} />
            <MiniStat label="Closed" value={cur.closed.toString()} />
            <MiniStat label="Show %" value={`${cur.showRate}%`} delta={showDelta} suffix="%"/>
            <MiniStat label="Close %" value={`${cur.closeRate}%`} delta={closeDelta} suffix="%"/>
            <MiniStat label="UF Cash" value={`${cur.upfrontCashPct}%`} />
          </div>
        )}

        {/* Contracted + Cash/Call + Commission. PDF page 3 callout —
            "those numbers should be a little bit bigger because it's
            kind of hard to read right now". Bumped from text-xs to
            text-sm + bolder value chunks. */}
        <div className="flex items-center gap-3 mb-3 text-sm text-white/30 flex-wrap">
          <span>Contracted: <span className="text-white font-semibold tabular-nums">{fmtCurrencyShort(cur.contractedRevenue)}</span></span>
          <span className="text-white/20">·</span>
          <span>Cash/Call: <span className="text-white font-semibold tabular-nums">${cur.cashPerCall}</span></span>
          <span className="text-white/20">·</span>
          <span>Commission: <span className="text-emerald-300 font-semibold tabular-nums">{fmtCurrencyShort(cur.cashCollected * (COMMISSION_RATE[p.role] ?? 0))}</span></span>
        </div>

        {/* Bottom row: hot list + coaching */}
        <div className="flex items-center justify-between border-t border-white/[0.06] pt-3">
          <span className="text-xs text-white/30">
            Hot List: <span className="text-white/70">{block.hot_list_in_flight} active</span>
            {block.hot_list_closed > 0 && <span className="text-emerald-400"> / {block.hot_list_closed} closed</span>}
          </span>
          {block.coaching_avg_score != null && (
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
              block.coaching_avg_score >= 120 ? 'bg-emerald-900/30 text-emerald-300 border border-emerald-700/40' :
              block.coaching_avg_score >= 90  ? 'bg-amber-900/30 text-amber-300 border border-amber-700/40' :
                                                'bg-rose-900/30 text-rose-300 border border-rose-700/40'
            }`}>
              Coaching: {block.coaching_avg_score}/150
            </span>
          )}
        </div>
      </Link>

      {/* Hover-revealed action buttons (share-link copy, edit profile).
          Hidden in public mode — a public viewer shouldn't be able to
          mint share links or edit profiles. */}
      {!isPublic && (
      <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
        <button
          type="button"
          onClick={copyShareLink}
          disabled={shareState === 'minting'}
          title={
            shareState === 'copied' ? 'Link copied'
            : shareState === 'err'  ? `Error: ${shareErr ?? ''}`
            : 'Copy share link'
          }
          className={`bg-gray-900/80 border rounded p-1 transition-colors ${
            shareState === 'copied'
              ? 'border-emerald-700/60 text-emerald-300'
              : shareState === 'err'
                ? 'border-rose-700/60 text-rose-300'
                : 'border-white/[0.08] text-white/40 hover:bg-gray-800 hover:text-white'
          }`}
        >
          {shareState === 'minting' ? <Loader2 size={12} className="animate-spin"/>
            : shareState === 'copied' ? <Check size={12}/>
            : <Share2 size={12}/>}
        </button>
        <button
          type="button"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); onEdit(); }}
          title="Edit profile"
          className="bg-gray-900/80 hover:bg-gray-800 border border-white/[0.08] rounded p-1 text-white/40 hover:text-white"
        >
          <Settings size={12}/>
        </button>
      </div>
      )}
    </div>
  );
}

/**
 * Capacity bar — how full is this closer's calendar against the 8/day
 * baseline. Pat 2026-05-19. Color-coded so a manager can scan the
 * team page and instantly see who needs more leads / is overbooked:
 *
 *   < 50%   rose      — massively under capacity, route more leads here
 *   50-79%  amber     — has room, can take more
 *   80-99%  emerald   — healthy load
 *   ≥ 100%  cyan      — at or over capacity (cap visual fill at 100%)
 *
 * Booked count is shown to the right so the manager sees both the raw
 * call volume and the % of capacity at a glance.
 */
function CapacityBar({ capacityPct, booked }: { capacityPct: number; booked: number }) {
  const fillPct = Math.min(100, Math.max(0, capacityPct));
  let tone: { fill: string; text: string; label: string };
  if (capacityPct >= 100) {
    tone = { fill: 'bg-cyan-400', text: 'text-cyan-300', label: 'at capacity' };
  } else if (capacityPct >= 80) {
    tone = { fill: 'bg-emerald-400', text: 'text-emerald-300', label: 'healthy' };
  } else if (capacityPct >= 50) {
    tone = { fill: 'bg-amber-400', text: 'text-amber-300', label: 'has room' };
  } else {
    tone = { fill: 'bg-rose-400', text: 'text-rose-300', label: 'under capacity' };
  }
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between text-[10px] uppercase tracking-wider mb-1">
        <span className="text-white/40 font-semibold">Capacity</span>
        <span className={`tabular-nums font-bold ${tone.text}`}>
          {capacityPct}%
          <span className="text-white/30 ml-1 font-normal normal-case tracking-normal">· {tone.label}</span>
        </span>
      </div>
      <div className="relative h-1.5 bg-white/[0.06] rounded overflow-hidden">
        <div
          className={`h-full transition-all ${tone.fill}`}
          style={{ width: `${fillPct}%` }}
        />
        {/* Tick at 100% so users see where "full" sits when over-capacity. */}
        <div className="absolute top-0 bottom-0 right-0 w-px bg-white/30" />
      </div>
      <div className="text-[9px] text-white/30 mt-0.5 tabular-nums">
        {booked} calls booked · 8/day baseline
      </div>
    </div>
  );
}

function MiniStat({ label, value, delta, suffix }: { label: string; value: string; delta?: number; suffix?: string }) {
  return (
    <div className="rounded-md bg-white/[0.03] px-2.5 py-1.5">
      <div className="text-[9px] text-white/30 uppercase tracking-wider">{label}</div>
      <div className="flex items-center gap-1 mt-0.5">
        <span className="text-sm font-semibold text-white tabular-nums">{value}</span>
        {delta !== undefined && delta !== 0 && (
          <span className={`inline-flex items-center gap-0.5 text-[9px] font-medium ${delta > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {delta > 0 ? <ArrowUp size={9}/> : <ArrowDown size={9}/>}
            {Math.abs(delta)}{suffix}
          </span>
        )}
      </div>
    </div>
  );
}

/* ─── Add Closer + Edit Profile modals ──────────────────────────── */

const ROLE_OPTIONS = [
  { value: 'closer', label: 'Closer' },
  { value: 'setter', label: 'Setter' },
] as const;

// Offers a closer can sell. Setters don't sell so the Offer field is N/A.
// "All Offers" is for closers who pitch across the whole catalogue.
const OFFER_OPTIONS = [
  'AI Installation',
  'Pro Plan',
  'Starter Plan',
  'Coaching',
  'All Offers',
] as const;

function AddCloserModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'closer' | 'setter' | 'csm' | 'manager'>('closer');
  const [offer, setOffer] = useState<string>('AI Installation');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const authQuery = useAuthQuery();

  async function save() {
    const em = email.trim().toLowerCase();
    if (!em.includes('@')) { setErr('Enter a full email like name@acme.example.com'); return; }
    if (!fullName.trim()) { setErr('Enter the closer\'s full name.'); return; }
    setSaving(true);
    setErr(null);
    try {
      // 1. Create the profile row. If the table doesn't exist yet
      //    (migration 0059 not applied), we still allow the closer to be
      //    created via the hot list step — they'll just render with
      //    derived defaults until profiles is migrated.
      const pr = await fetch(`/api/sales/closer-profiles${authQuery()}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          closer_email: em,
          full_name: fullName.trim(),
          // Setters/CSMs may not sell a specific offer — store null when N/A
          offer: role === 'setter' ? null : (offer || null),
          role,
        }),
      });
      if (!pr.ok) {
        const j = await pr.json().catch(() => ({}));
        if (!j.schema_missing) throw new Error(j.error || 'profile create failed');
      }
      // 2. Seed a hot-list row so the closer shows up immediately on the
      //    overview grid (the grid derives its closer list from t40_hotlist)
      const hr = await fetch(`/api/hotlist${authQuery()}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          closer_email: em,
          name: '(starter row — edit or delete)',
          type: 'new_client',
          status: 'called',
        }),
      });
      if (!hr.ok) {
        const j = await hr.json().catch(() => ({}));
        throw new Error(j.error || 'hot list seed failed');
      }
      onSaved();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title="Add Salesperson" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="closer@acme.example.com" autoFocus
            className="w-full bg-black/40 border border-gray-700 focus:border-blue-500 rounded px-3 py-1.5 text-sm text-white"/>
        </Field>
        <Field label="Full name">
          <input value={fullName} onChange={(e) => setFullName(e.target.value)}
            placeholder="Jordan Avery"
            className="w-full bg-black/40 border border-gray-700 focus:border-blue-500 rounded px-3 py-1.5 text-sm text-white"/>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Role">
            <select value={role} onChange={(e) => setRole(e.target.value as typeof role)}
              className="w-full bg-black/40 border border-gray-700 rounded px-3 py-1.5 text-sm text-white">
              {ROLE_OPTIONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </Field>
          <Field label="Offer">
            <select value={role === 'setter' ? '' : offer}
              onChange={(e) => setOffer(e.target.value)}
              disabled={role === 'setter'}
              className="w-full bg-black/40 border border-gray-700 rounded px-3 py-1.5 text-sm text-white disabled:opacity-50 disabled:cursor-not-allowed">
              {role === 'setter' && <option value="">N/A for setter</option>}
              {role !== 'setter' && OFFER_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </Field>
        </div>
        {err && <div className="bg-rose-900/40 border border-rose-600 rounded px-3 py-2 text-xs text-rose-100">⚠ {err}</div>}
      </div>
      <ModalActions>
        <button onClick={onClose} className="text-sm text-white/40 hover:text-white px-3 py-1.5">Cancel</button>
        <button onClick={save} disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded text-sm font-semibold text-white">
          {saving ? <Loader2 size={13} className="animate-spin"/> : 'Add salesperson'}
        </button>
      </ModalActions>
    </ModalShell>
  );
}

function EditProfileModal({
  profile, onClose, onSaved,
}: {
  profile: CloserProfile;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<CloserProfile>(profile);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const authQuery = useAuthQuery();

  /** Archive — toggle is_active. Reversible (just flip back via Unarchive). */
  async function toggleArchive() {
    const archiving = profile.is_active;
    if (archiving && !confirm(
      `Archive ${profile.full_name}?\n\n` +
      `They'll drop off the main grid but their card + hot list stay in ` +
      `Supabase. You can unarchive them anytime from the Archived tab.`,
    )) return;
    setRemoving(true);
    setErr(null);
    try {
      const res = await fetch(`/api/sales/closer-profiles${authQuery()}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...draft, is_active: !archiving }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || (archiving ? 'archive failed' : 'unarchive failed'));
      onSaved();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setRemoving(false);
    }
  }

  /** Hard-delete — for cleaning up duplicate / accidentally-added rows.
   *  Soft-archives the hot list too so nothing dangles. */
  async function hardDelete() {
    if (!confirm(
      `PERMANENTLY DELETE ${profile.full_name}?\n\n` +
      `This wipes their profile row and soft-archives their hot list. ` +
      `Use Archive instead if you might want them back — Delete is for ` +
      `accidentally-added duplicates.`,
    )) return;
    setRemoving(true);
    setErr(null);
    try {
      const r1 = await fetch(`/api/hotlist?closer=${encodeURIComponent(profile.closer_email)}${authQuery(true)}`, { method: 'DELETE' });
      if (!r1.ok) {
        const j = await r1.json().catch(() => ({}));
        console.warn('hotlist delete failed', j);
      }
      const r2 = await fetch(`/api/sales/closer-profiles?closer=${encodeURIComponent(profile.closer_email)}${authQuery(true)}`, { method: 'DELETE' });
      if (!r2.ok) {
        const j = await r2.json().catch(() => ({}));
        if (!j.schema_missing) throw new Error(j.error || 'profile delete failed');
      }
      onSaved();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setRemoving(false);
    }
  }

  async function onAvatarChange(file: File) {
    setUploading(true);
    setErr(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`/api/avatars/upload${authQuery()}`, { method: 'POST', body: form });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'upload failed');
      setDraft(d => ({ ...d, avatar_url: j.url ?? d.avatar_url }));
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch(`/api/sales/closer-profiles${authQuery()}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'save failed');
      onSaved();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title={`Edit profile — ${profile.full_name}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          {draft.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={draft.avatar_url} alt={draft.full_name} className="size-16 rounded-full object-cover"/>
          ) : (
            <div className="size-16 rounded-full bg-gray-800 text-white/40 flex items-center justify-center text-lg font-bold">
              {initialsFor(draft.full_name)}
            </div>
          )}
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 hover:bg-gray-700 rounded text-xs text-white cursor-pointer">
            {uploading ? <Loader2 size={12} className="animate-spin"/> : <Upload size={12}/>}
            {uploading ? 'Uploading' : 'Upload photo'}
            <input type="file" accept="image/*" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) onAvatarChange(f); }}/>
          </label>
        </div>
        <Field label="Full name">
          <input value={draft.full_name} onChange={(e) => setDraft(d => ({ ...d, full_name: e.target.value }))}
            className="w-full bg-black/40 border border-gray-700 focus:border-blue-500 rounded px-3 py-1.5 text-sm text-white"/>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Role">
            <select value={draft.role}
              onChange={(e) => {
                const r = e.target.value as CloserProfile['role'];
                setDraft(d => ({ ...d, role: r, offer: r === 'setter' ? null : d.offer }));
              }}
              className="w-full bg-black/40 border border-gray-700 rounded px-3 py-1.5 text-sm text-white">
              {ROLE_OPTIONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </Field>
          <Field label="Offer">
            <select value={draft.offer ?? (draft.role === 'setter' ? '' : 'AI Installation')}
              onChange={(e) => setDraft(d => ({ ...d, offer: e.target.value || null }))}
              disabled={draft.role === 'setter'}
              className="w-full bg-black/40 border border-gray-700 rounded px-3 py-1.5 text-sm text-white disabled:opacity-50 disabled:cursor-not-allowed">
              {draft.role === 'setter' && <option value="">N/A for setter</option>}
              {draft.role !== 'setter' && OFFER_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Nicknames (comma-separated)">
          <input
            value={(draft.nicknames ?? []).join(', ')}
            onChange={(e) => {
              const list = e.target.value
                .split(',')
                .map(s => s.trim())
                .filter(Boolean);
              setDraft(d => ({ ...d, nicknames: list }));
            }}
            placeholder='e.g. Jay (for "Devin"), Dami (for "Riley")'
            className="w-full bg-black/40 border border-gray-700 focus:border-blue-500 rounded px-3 py-1.5 text-sm text-white"
          />
          <span className="text-[10px] text-white/30 mt-1 block">
            Adds alternative names the Slack EOD parser may use. Without
            this, a setter EOD signed &ldquo;Jay&rdquo; won&apos;t match a
            profile named &ldquo;Devin&rdquo;.
          </span>
        </Field>
        {err && <div className="bg-rose-900/40 border border-rose-600 rounded px-3 py-2 text-xs text-rose-100">⚠ {err}</div>}
      </div>
      <div className="px-5 py-3 border-t border-white/[0.06] flex items-center justify-between gap-2 mt-4 flex-wrap">
        <div className="flex items-center gap-2">
          <button onClick={toggleArchive} disabled={removing || saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-gray-700 hover:bg-gray-800 rounded text-xs text-white/70 hover:text-white disabled:opacity-40"
            title={profile.is_active ? 'Hide from main grid (reversible)' : 'Restore to main grid'}>
            {removing ? <Loader2 size={12} className="animate-spin"/> : <Archive size={12}/>}
            {profile.is_active ? 'Archive' : 'Unarchive'}
          </button>
          <button onClick={hardDelete} disabled={removing || saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-rose-700/50 hover:bg-rose-900/30 rounded text-xs text-rose-300 hover:text-rose-200 disabled:opacity-40"
            title="Permanently delete — for cleaning up duplicates">
            <Trash2 size={12}/> Delete
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={onClose} className="text-sm text-white/40 hover:text-white px-3 py-1.5">Cancel</button>
          <button onClick={save} disabled={saving || removing}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded text-sm font-semibold text-white">
            {saving ? <Loader2 size={13} className="animate-spin"/> : 'Save profile'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="bg-[#0f1117] border border-white/[0.06] rounded-xl shadow-2xl max-w-md w-full">
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
          <div className="text-white font-bold text-base">{title}</div>
          <button onClick={onClose} className="text-white/30 hover:text-white p-1"><XIcon size={16}/></button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
function ModalActions({ children }: { children: React.ReactNode }) {
  return <div className="px-5 py-3 border-t border-white/[0.06] flex items-center justify-end gap-2 mt-4">{children}</div>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-wider text-white/40 font-semibold block mb-1">{label}</span>
      {children}
    </label>
  );
}
