'use client';

/**
 * Public needs-review queue.
 *
 * Two scopes from the same token validator:
 *   - 'manager'  → renders ALL needs-review bookings with a closer-filter
 *                  dropdown at the top. Pat drops the link in the
 *                  closer Slack channel; each closer filters to themselves.
 *   - 'closer'   → renders only that closer's needs-review bookings (kept
 *                  for back-compat with any per-closer links already shared).
 *
 * Mobile-friendly card layout. Same write path as the internal /ai-funnel
 * buttons (POST /api/needs-review/public).
 */

import { useEffect, useMemo, useState, use } from 'react';
import { Loader2, CheckCircle2, XCircle, RotateCcw, Slash, ShieldX, ExternalLink, Search, Trash2 } from 'lucide-react';

interface BookingRow {
  id: string;
  date_booked_for: string;
  name: string | null;
  email: string;
  closer_assigned: string | null;
  calendar: string | null;
  event_name: string | null;
  offer: string | null;
  status: string | null;
  calendly_event_url: string | null;
}

interface LoadedState {
  kind: 'loaded';
  scope: 'closer' | 'manager';
  closerEmail: string | null;
  rows: BookingRow[];
}
type ViewState =
  | { kind: 'loading' }
  | { kind: 'bad' }
  | LoadedState;

// Pat 2026-05-18: two cancellation flavours.
//   - 'Cancelled (by invitee)'  → lead self-cancelled (their decision)
//   - 'Cancelled (by team)'     → we cancelled them (unqualified, etc.)
// Both reduce show-rate but matter very differently for funnel analysis.
const STATUSES: { label: string; sub?: string; value: string; tone: 'good' | 'bad' | 'warn' | 'neutral' | 'invitee' | 'team' | 'remove'; Icon: typeof CheckCircle2 }[] = [
  { label: 'Showed',       value: 'Showed',                  tone: 'good',    Icon: CheckCircle2 },
  { label: 'No Showed',    value: 'No Showed',               tone: 'bad',     Icon: XCircle      },
  { label: 'Rescheduled',  value: 'Rescheduled',             tone: 'neutral', Icon: RotateCcw    },
  { label: 'Lead Cancel',  sub: 'they cancelled',  value: 'Cancelled (by invitee)', tone: 'invitee', Icon: Slash    },
  { label: 'We Cancelled', sub: 'unqualified',     value: 'Cancelled (by team)',    tone: 'team',    Icon: ShieldX  },
  // For bookings that aren't actually sales leads — internal calls,
  // test bookings, mis-tagged onboarding etc. Hard-removes from the queue
  // without polluting show/no-show stats.
  { label: 'Remove',       sub: 'not a lead',      value: 'Removed (not a lead)',   tone: 'remove',  Icon: Trash2   },
];

const toneClasses: Record<string, string> = {
  good:    'bg-emerald-700 hover:bg-emerald-600 active:bg-emerald-500 text-white',
  bad:     'bg-rose-700 hover:bg-rose-600 active:bg-rose-500 text-white',
  warn:    'bg-amber-700 hover:bg-amber-600 active:bg-amber-500 text-white',
  neutral: 'bg-slate-600 hover:bg-slate-500 active:bg-slate-400 text-white',
  invitee: 'bg-amber-700 hover:bg-amber-600 active:bg-amber-500 text-white',
  team:    'bg-purple-700 hover:bg-purple-600 active:bg-purple-500 text-white',
  // Darker, lower-contrast — distinct from the 5 status colours since this
  // is an escape-hatch button, not a normal classification path.
  remove:  'bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-600 text-zinc-300 border border-zinc-700',
};

function emailToLabel(email: string | null): string {
  if (!email) return 'Unassigned';
  const local = email.split('@')[0] ?? '';
  return local.split(/[.\-_]/).filter(Boolean).map((p) => p[0]?.toUpperCase() + p.slice(1)).join(' ') || email;
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function ghlContactUrl(email: string): string {
  // GHL contact lookup — appends search query to GHL location URL.
  // Pattern shipped in 0066-era hotlist UI. Works for any closer's email
  // because the search is server-side in GHL.
  return `https://app.gohighlevel.com/v2/location/YOUR_GHL_LOCATION_ID/contacts/smart-list/All?searchTerm=${encodeURIComponent(email)}`;
}

export default function CloserNeedsReviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Set<string>>(new Set());

  // Manager-scope filter — defaults to "All" but persists in localStorage
  // so each closer's browser remembers their pick.
  const [filterCloser, setFilterCloser] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  async function load() {
    setState({ kind: 'loading' });
    try {
      const res = await fetch(`/api/needs-review/public?token=${encodeURIComponent(token)}`, { cache: 'no-store' });
      if (!res.ok) { setState({ kind: 'bad' }); return; }
      const data = await res.json();
      setState({
        kind: 'loaded',
        scope: data.scope,
        closerEmail: data.closer_email,
        rows: (data.rows ?? []) as BookingRow[],
      });
      setRemoved(new Set());
    } catch {
      setState({ kind: 'bad' });
    }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [token]);

  // Restore last-used filter from localStorage (manager scope only)
  useEffect(() => {
    if (state.kind !== 'loaded' || state.scope !== 'manager') return;
    try {
      const saved = window.localStorage.getItem('needs-review:filter-closer');
      if (saved) setFilterCloser(saved);
    } catch { /* ignore */ }
  }, [state.kind, state.kind === 'loaded' ? state.scope : null]);
  useEffect(() => {
    try { window.localStorage.setItem('needs-review:filter-closer', filterCloser); } catch { /* ignore */ }
  }, [filterCloser]);

  // Build unique closer list for the manager-scope filter dropdown
  const closerOptions = useMemo(() => {
    if (state.kind !== 'loaded') return [];
    const set = new Set<string>();
    for (const r of state.rows) {
      const c = (r.closer_assigned ?? '').toLowerCase().trim();
      if (c) set.add(c);
    }
    return Array.from(set).sort().map((email) => ({
      email,
      label: emailToLabel(email),
    }));
  }, [state]);

  async function classify(booking_id: string, status: string) {
    setBusy(booking_id);
    setError(null);
    setRemoved((s) => new Set(s).add(booking_id));
    try {
      const res = await fetch('/api/needs-review/public', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, booking_id, status }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(`Failed: ${j.error || res.statusText}`);
        setRemoved((s) => { const n = new Set(s); n.delete(booking_id); return n; });
      }
    } catch (e) {
      setError(`Network error: ${e instanceof Error ? e.message : String(e)}`);
      setRemoved((s) => { const n = new Set(s); n.delete(booking_id); return n; });
    } finally {
      setBusy(null);
    }
  }

  if (state.kind === 'loading') {
    return (
      <div className="min-h-screen bg-black text-gray-100 flex items-center justify-center">
        <Loader2 className="animate-spin text-gray-500" size={32} />
      </div>
    );
  }
  if (state.kind === 'bad') {
    return (
      <div className="min-h-screen bg-black text-gray-100 flex items-center justify-center px-6">
        <div className="max-w-md text-center">
          <h1 className="text-2xl font-bold mb-2">Invalid or revoked link</h1>
          <p className="text-gray-400 text-sm">Ask Pat to send you a fresh link.</p>
        </div>
      </div>
    );
  }

  const isManager = state.scope === 'manager';

  // Apply filters
  const rowsFiltered = state.rows.filter((r) => {
    if (removed.has(r.id)) return false;
    if (isManager && filterCloser !== 'all') {
      const c = (r.closer_assigned ?? '').toLowerCase().trim();
      if (c !== filterCloser) return false;
    }
    if (search) {
      const s = search.toLowerCase();
      const hay = `${r.name ?? ''} ${r.email} ${r.closer_assigned ?? ''}`.toLowerCase();
      if (!hay.includes(s)) return false;
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-black text-gray-100 p-4 sm:p-8">
      <header className="max-w-3xl mx-auto mb-5">
        <h1 className="text-2xl sm:text-3xl font-bold">Calls to review</h1>
        <p className="text-sm text-gray-400 mt-1">
          {isManager
            ? <>Filter to your name → click a status → row disappears.</>
            : <>Logged in as <span className="text-gray-200 font-semibold">{emailToLabel(state.closerEmail)}</span></>}
          {' · '}
          {rowsFiltered.length} {rowsFiltered.length === 1 ? 'call' : 'calls'} pending
        </p>
      </header>

      {/* Filter bar (manager scope only) */}
      {isManager && (
        <div className="max-w-3xl mx-auto mb-4 flex flex-col sm:flex-row gap-2">
          <select
            value={filterCloser}
            onChange={(e) => setFilterCloser(e.target.value)}
            className="bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 sm:flex-1"
          >
            <option value="all">All closers ({state.rows.length})</option>
            {closerOptions.map((c) => {
              const count = state.rows.filter((r) => (r.closer_assigned ?? '').toLowerCase().trim() === c.email).length;
              return (
                <option key={c.email} value={c.email}>
                  {c.label} — {count}
                </option>
              );
            })}
          </select>
          <div className="relative sm:flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or email…"
              className="w-full bg-gray-900 border border-gray-700 rounded-md pl-9 pr-3 py-2 text-sm text-gray-200 placeholder:text-gray-500"
            />
          </div>
        </div>
      )}

      <main className="max-w-3xl mx-auto space-y-3">
        {error && (
          <div className="bg-rose-900/30 border border-rose-700 text-rose-200 text-sm rounded-md px-3 py-2">{error}</div>
        )}

        {rowsFiltered.length === 0 ? (
          <div className="bg-emerald-900/20 border border-emerald-800/40 rounded-lg px-4 py-6 text-center">
            <p className="text-emerald-300 font-semibold">
              {isManager && filterCloser !== 'all' ? 'No pending calls for this closer' : 'All clear — nothing to review'}
            </p>
            <p className="text-gray-400 text-xs mt-1">
              {isManager && filterCloser !== 'all'
                ? 'Try a different closer or "All closers".'
                : 'New calls will show up here as soon as they need a status.'}
            </p>
          </div>
        ) : (
          rowsFiltered.map((r) => (
            <article key={r.id} className="bg-gray-900/60 border border-gray-800 rounded-lg p-4">
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="min-w-0 flex-1">
                  <div className="text-white font-semibold truncate">{r.name || '(no name)'}</div>
                  <div className="text-gray-400 text-xs truncate">{r.email}</div>
                  <div className="text-gray-500 text-xs mt-1 flex items-center gap-2 flex-wrap">
                    <span>{fmtDateTime(r.date_booked_for)}</span>
                    {r.closer_assigned && (
                      <>
                        <span className="text-gray-700">·</span>
                        <span className="text-cyan-400/80">{emailToLabel(r.closer_assigned)}</span>
                      </>
                    )}
                    {r.event_name && (
                      <>
                        <span className="text-gray-700">·</span>
                        <span className="text-gray-400">{r.event_name}</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <a
                    href={ghlContactUrl(r.email)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
                    title="Open this contact in GHL"
                  >
                    GHL <ExternalLink size={10} />
                  </a>
                  {r.calendly_event_url && (
                    <a
                      href={r.calendly_event_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-gray-400 hover:text-gray-200 inline-flex items-center gap-1"
                      title="Open this event in Calendly"
                    >
                      Calendly <ExternalLink size={10} />
                    </a>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                {STATUSES.map(({ label, sub, value, tone, Icon }) => (
                  <button
                    key={value}
                    onClick={() => classify(r.id, value)}
                    disabled={busy === r.id}
                    className={`${toneClasses[tone]} disabled:opacity-50 disabled:cursor-not-allowed text-sm font-semibold rounded-md py-3 px-2 flex flex-col items-center justify-center gap-0.5 transition-colors`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Icon size={14} />
                      {busy === r.id ? '…' : label}
                    </span>
                    {sub && <span className="text-[9px] opacity-75 font-normal">{sub}</span>}
                  </button>
                ))}
              </div>
            </article>
          ))
        )}

        {rowsFiltered.length > 0 && (
          <div className="text-center pt-4">
            <button onClick={load} className="text-xs text-gray-500 hover:text-gray-300 underline">
              Refresh list
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
