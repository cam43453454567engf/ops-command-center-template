'use client';

/**
 * Public Unknown Source queue.
 *
 * Manager-scope share link only — closer tokens are 401'd by the API.
 * Renders May 2026+ leads with effective source = Unknown / NULL,
 * with a one-click source-assignment dropdown per row. Selecting a
 * source POSTs an override to t16_overrides; the row drops out of
 * the queue ~250ms later (the dashboard read path picks up the
 * override on next refresh).
 *
 * Mirrors /h/[token]/needs-review (the unlogged-calls queue) so the
 * sales team has the same shareable-link UX for attribution fixes.
 *
 * Pat 2026-05-18.
 */

import { useEffect, useMemo, useState, use } from 'react';
import { Loader2, ExternalLink, Search, Check, HelpCircle, Trash2 } from 'lucide-react';

interface LeadRow {
  id: string;
  date: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  campaign_name: string | null;
  ad_set_name: string | null;
  ad_name: string | null;
  source: string | null;
  contact_link: string | null;
}

type ViewState =
  | { kind: 'loading' }
  | { kind: 'bad' }
  | { kind: 'loaded'; rows: LeadRow[] };

// Same set the dashboard offers — keep these in sync with
// SOURCE_OPTIONS in ReviewQueueBanner.tsx and VALID_SOURCES in the
// API handler.
const SOURCES = ['Facebook Ads', 'YouTube', 'Instagram', 'LinkedIn', 'X', 'Referral'] as const;

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function ghlContactUrl(email: string | null): string {
  if (!email) return '#';
  return `https://app.gohighlevel.com/v2/location/YOUR_GHL_LOCATION_ID/contacts/smart-list/All?searchTerm=${encodeURIComponent(email)}`;
}

export default function PublicUnknownSourcePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState<string>('');

  async function load() {
    setState({ kind: 'loading' });
    try {
      const res = await fetch(`/api/unknown-source/public?token=${encodeURIComponent(token)}`, { cache: 'no-store' });
      if (!res.ok) { setState({ kind: 'bad' }); return; }
      const data = await res.json();
      setState({ kind: 'loaded', rows: (data.rows ?? []) as LeadRow[] });
      setSaved(new Set());
    } catch {
      setState({ kind: 'bad' });
    }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [token]);

  async function postClassify(lead_id: string, body: { source?: string; action?: 'classify' | 'delete' }) {
    setBusy(lead_id);
    setError(null);
    setSaved((s) => new Set(s).add(lead_id));
    try {
      const res = await fetch('/api/unknown-source/public', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, lead_id, ...body }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(`Failed: ${j.error || res.statusText}`);
        setSaved((s) => { const n = new Set(s); n.delete(lead_id); return n; });
      }
    } catch (e) {
      setError(`Network error: ${e instanceof Error ? e.message : String(e)}`);
      setSaved((s) => { const n = new Set(s); n.delete(lead_id); return n; });
    } finally {
      setBusy(null);
    }
  }

  function assignSource(lead_id: string, source: string) {
    return postClassify(lead_id, { source });
  }
  function confirmUnknown(lead_id: string) {
    return postClassify(lead_id, { source: 'Unknown' });
  }
  function deleteLead(lead_id: string) {
    if (!confirm('Delete this lead from the dashboard? They\'ll be hidden everywhere. This is a soft-delete (kept in Supabase for audit).')) return Promise.resolve();
    return postClassify(lead_id, { action: 'delete' });
  }

  // Apply search filter
  const visibleRows = useMemo(() => {
    if (state.kind !== 'loaded') return [];
    return state.rows.filter((r) => {
      if (saved.has(r.id)) return false;
      if (search) {
        const s = search.toLowerCase();
        const hay = `${r.name ?? ''} ${r.email ?? ''} ${r.campaign_name ?? ''} ${r.ad_name ?? ''}`.toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    });
  }, [state, saved, search]);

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
          <p className="text-gray-400 text-sm">
            Ask Pat to send you a fresh manager share link.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-gray-100 p-4 sm:p-8">
      <header className="max-w-4xl mx-auto mb-5">
        <h1 className="text-2xl sm:text-3xl font-bold">Leads with unknown source</h1>
        <p className="text-sm text-gray-400 mt-1">
          Pick a source from the dropdown → row disappears, attribution is fixed in
          Supabase via override (next dashboard refresh shows the new value).
          {' · '}
          {visibleRows.length} {visibleRows.length === 1 ? 'lead' : 'leads'} pending
        </p>
      </header>

      <div className="max-w-4xl mx-auto mb-4">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, campaign…"
            className="w-full bg-gray-900 border border-gray-700 rounded-md pl-9 pr-3 py-2 text-sm text-gray-200 placeholder:text-gray-500"
          />
        </div>
      </div>

      <main className="max-w-4xl mx-auto space-y-3">
        {error && (
          <div className="bg-rose-900/30 border border-rose-700 text-rose-200 text-sm rounded-md px-3 py-2">{error}</div>
        )}

        {visibleRows.length === 0 ? (
          <div className="bg-emerald-900/20 border border-emerald-800/40 rounded-lg px-4 py-6 text-center">
            <p className="text-emerald-300 font-semibold">All clear — no unknown-source leads pending</p>
            <p className="text-gray-400 text-xs mt-1">New ones will appear here as soon as GHL flags them.</p>
          </div>
        ) : (
          visibleRows.map((r) => (
            <article key={r.id} className="bg-gray-900/60 border border-gray-800 rounded-lg p-4">
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="min-w-0 flex-1">
                  <div className="text-white font-semibold truncate">{r.name || '(no name)'}</div>
                  <div className="text-gray-400 text-xs truncate">{r.email || '—'}</div>
                  <div className="text-gray-500 text-xs mt-1 flex items-center gap-2 flex-wrap">
                    <span>{fmtDate(r.date)}</span>
                    {r.campaign_name && (
                      <>
                        <span className="text-gray-700">·</span>
                        <span className="text-amber-400/80" title="GHL campaign_name">
                          {r.campaign_name}
                        </span>
                      </>
                    )}
                    {r.ad_name && (
                      <>
                        <span className="text-gray-700">·</span>
                        <span className="text-gray-400" title="GHL ad_name">{r.ad_name}</span>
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
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                {SOURCES.map((s) => (
                  <button
                    key={s}
                    onClick={() => assignSource(r.id, s)}
                    disabled={busy === r.id}
                    className="bg-slate-800 hover:bg-slate-700 active:bg-slate-600 text-slate-200 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold rounded-md py-2 px-2 transition-colors"
                  >
                    {busy === r.id ? <Loader2 className="animate-spin inline" size={12} /> : s}
                  </button>
                ))}
              </div>

              {/* Escape-hatch buttons — Pat 2026-05-18 */}
              <div className="grid grid-cols-2 gap-2 mt-2">
                <button
                  onClick={() => confirmUnknown(r.id)}
                  disabled={busy === r.id}
                  className="bg-gray-800 hover:bg-gray-700 active:bg-gray-600 text-gray-300 border border-gray-700 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold rounded-md py-2 px-2 transition-colors inline-flex items-center justify-center gap-1.5"
                  title="Keep this lead but mark as manually reviewed (genuinely unknown source). Drops out of the queue."
                >
                  <HelpCircle size={12} />
                  {busy === r.id ? '…' : 'Genuinely Unknown'}
                </button>
                <button
                  onClick={() => deleteLead(r.id)}
                  disabled={busy === r.id}
                  className="bg-rose-900/40 hover:bg-rose-800/60 active:bg-rose-700/70 text-rose-300 border border-rose-800/40 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold rounded-md py-2 px-2 transition-colors inline-flex items-center justify-center gap-1.5"
                  title="Soft-delete this lead from the dashboard. Hidden everywhere via t16_overrides.removed_at."
                >
                  <Trash2 size={12} />
                  {busy === r.id ? '…' : 'Delete Lead'}
                </button>
              </div>
            </article>
          ))
        )}

        {visibleRows.length > 0 && (
          <div className="text-center pt-4 flex items-center justify-center gap-3">
            <button onClick={load} className="text-xs text-gray-500 hover:text-gray-300 underline">
              Refresh list
            </button>
            {saved.size > 0 && (
              <span className="text-xs text-emerald-400 inline-flex items-center gap-1">
                <Check size={12} /> {saved.size} fixed this session
              </span>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
