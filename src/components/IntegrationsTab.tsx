'use client';

/**
 * IntegrationsTab — Pat 2026-05-02 SaaS-style refresh:
 *   • Card grid (3-up on wide screens) with icon + name + description
 *   • Status pill: "Connected" (green) or "Connect" CTA (blue)
 *   • Manage / Fix actions when applicable
 *   • Categorized tabs (All · CRM · Ad Tracking · Communication · etc.)
 *   • Search bar with live count
 */

import { useEffect, useMemo, useState } from 'react';
import { Search, ExternalLink, RotateCcw, Settings2, AlertCircle } from 'lucide-react';
import PaymentLogImport from './PaymentLogImport';
import { resetAllStorage } from '@/lib/storage/localStore';

type Category = 'CRM' | 'Ad Tracking' | 'Communication' | 'Scheduling' | 'AI' | 'Content' | 'Payments' | 'Storage';

interface Integration {
  key: string;
  name: string;
  description: string;
  category: Category;
  /** Tailwind color for the icon block */
  color: string;
  /** Short letter glyph if no logo SVG is wired */
  glyph: string;
  /** Optional configure URL when connected */
  manageUrl?: string;
}

const INTEGRATIONS: Integration[] = [
  // CRM
  { key: 'ghl',          name: 'GoHighLevel',     description: 'CRM contacts, pipeline deals, closer assignments + SMS history.',   category: 'CRM',           color: 'bg-orange-600',   glyph: 'GHL', manageUrl: 'https://app.gohighlevel.com' },
  { key: 'typeform',     name: 'Typeform',        description: 'Lead capture form responses + qualification answers.',              category: 'CRM',           color: 'bg-indigo-600',   glyph: 'TF',  manageUrl: 'https://admin.typeform.com' },
  // Scheduling
  { key: 'calendly',     name: 'Calendly',        description: 'Booked calls + scheduled events + show / no-show tracking.',         category: 'Scheduling',    color: 'bg-blue-500',     glyph: 'CAL', manageUrl: 'https://calendly.com/event_types' },
  // Content / Social
  { key: 'youtube',      name: 'YouTube',         description: 'Video stats, thumbnails, per-video lead attribution.',                category: 'Content',       color: 'bg-red-600',      glyph: 'YT' },
  { key: 'instagram',    name: 'Instagram',       description: 'DM conversations, content performance, engagement.',                  category: 'Content',       color: 'bg-pink-600',     glyph: 'IG' },
  { key: 'twitter',      name: 'Twitter / X',     description: 'DM metrics + content performance.',                                  category: 'Content',       color: 'bg-gray-700',     glyph: 'X' },
  { key: 'linkedin',     name: 'LinkedIn',        description: 'Post performance + DM tracking.',                                    category: 'Content',       color: 'bg-blue-700',     glyph: 'LI' },
  // Communication
  { key: 'slack',        name: 'Slack',           description: 'Closer EODs, new client posts, payment notifications.',              category: 'Communication', color: 'bg-purple-600',   glyph: 'SL',  manageUrl: 'https://slack.com' },
  // AI
  { key: 'grain',        name: 'Grain',           description: 'Sales call recordings + transcripts.',                                category: 'AI',            color: 'bg-violet-600',   glyph: 'GR',  manageUrl: 'https://grain.com' },
  { key: 'fathom',       name: 'Fathom',          description: 'Backup call recording source.',                                      category: 'AI',            color: 'bg-fuchsia-600',  glyph: 'FA' },
  { key: 'anthropic',    name: 'Anthropic Claude', description: 'LLM analysis: lead scoring, qualitative summaries, agent chat.',     category: 'AI',            color: 'bg-amber-600',    glyph: 'AI' },
  // Ad Tracking
  { key: 'meta',         name: 'Meta Ads',        description: 'Facebook + Instagram ad spend, impressions, ROAS attribution.',       category: 'Ad Tracking',   color: 'bg-blue-600',     glyph: 'M',   manageUrl: 'https://business.facebook.com' },
  // Payments
  { key: 'whop',         name: 'Whop',            description: 'Initial + recurring payments, refunds, payment plans.',              category: 'Payments',      color: 'bg-orange-500',   glyph: 'W',   manageUrl: 'https://dash.whop.com' },
  { key: 'fanbasis',     name: 'Fanbasis',        description: 'Subscription billing + upsell tracking.',                            category: 'Payments',      color: 'bg-emerald-600',  glyph: 'FB' },
  // Storage
  { key: 'googleSheets', name: 'Google Sheets',   description: 'P&L projections + manual payment log import.',                       category: 'Storage',       color: 'bg-green-600',    glyph: 'GS' },
  { key: 'supabase',     name: 'Supabase',        description: 'Postgres database + auth + storage + realtime.',                     category: 'Storage',       color: 'bg-emerald-700',  glyph: 'SB',  manageUrl: 'https://supabase.com/dashboard' },
];

const CATEGORIES: ('All' | Category)[] = ['All', 'CRM', 'Ad Tracking', 'Communication', 'Scheduling', 'AI', 'Content', 'Payments', 'Storage'];

interface StatusEntry {
  configured?: boolean;
  ok?: boolean;
  error?: boolean;
  message?: string;
  fixUrl?: string;
}

export default function IntegrationsTab() {
  const [status, setStatus] = useState<Record<string, StatusEntry>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<'All' | Category>('All');
  const [resetConfirm, setResetConfirm] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/integrations/status', { cache: 'no-store' })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => {
        if (cancelled || !d) return;
        setStatus(d as Record<string, StatusEntry>);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return INTEGRATIONS.filter((i) => {
      if (activeCategory !== 'All' && i.category !== activeCategory) return false;
      if (!q) return true;
      return i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q) || i.category.toLowerCase().includes(q);
    });
  }, [search, activeCategory]);

  const counts = useMemo(() => {
    const out: Record<'All' | Category, number> = { 'All': INTEGRATIONS.length, 'CRM': 0, 'Ad Tracking': 0, 'Communication': 0, 'Scheduling': 0, 'AI': 0, 'Content': 0, 'Payments': 0, 'Storage': 0 };
    for (const i of INTEGRATIONS) out[i.category] += 1;
    return out;
  }, []);

  const handleResetStorage = () => {
    if (resetConfirm) {
      resetAllStorage();
      window.location.reload();
    } else {
      setResetConfirm(true);
      setTimeout(() => setResetConfirm(false), 5000);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-white font-bold text-2xl tracking-tight">Integrations</h1>
          <p className="text-sm text-gray-400 mt-1">{INTEGRATIONS.length} integrations · {Object.values(status).filter((s) => s.configured).length} connected</p>
        </div>
        <button
          onClick={handleResetStorage}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
            resetConfirm
              ? 'bg-rose-900/30 border-rose-700/50 text-rose-200 hover:bg-rose-900/50'
              : 'bg-black/20 border-gray-700 text-gray-400 hover:text-white hover:border-gray-600'
          }`}
        >
          <RotateCcw size={12} /> {resetConfirm ? 'Click again to confirm' : 'Reset local storage'}
        </button>
      </div>

      {/* Search + category tabs */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search integrations…"
            className="bg-[#1a1d23] border border-gray-700 rounded-md pl-8 pr-3 py-2 text-sm text-white placeholder-gray-500 outline-none focus:border-blue-500 w-64"
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {CATEGORIES.map((cat) => {
            const isActive = activeCategory === cat;
            const count = counts[cat] ?? 0;
            return (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-blue-600/20 text-white border border-blue-500/40 ring-1 ring-blue-500/40'
                    : 'bg-[#1a1d23] text-gray-400 hover:text-white border border-gray-800 hover:border-gray-700'
                }`}
              >
                {cat === 'All' ? 'All Integrations' : cat}
                <span className={`text-[10px] tabular-nums ${isActive ? 'text-blue-300' : 'text-gray-500'}`}>{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Card grid */}
      <div className="text-xs text-gray-500">{filtered.length} integration{filtered.length === 1 ? '' : 's'} {activeCategory !== 'All' ? `in ${activeCategory}` : 'found'}</div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {filtered.map((i) => {
          const s = status[i.key] ?? {};
          const isConfigured = s.configured === true;
          const isOk = s.ok === true;
          const hasError = isConfigured && s.error === true;
          const stateLabel = !isConfigured ? 'Not Connected'
            : hasError ? 'Connection Issue'
            : isOk ? 'Connected'
            : 'Connected';
          const stateColor = !isConfigured ? 'bg-gray-700/40 text-gray-300 border-gray-700'
            : hasError ? 'bg-amber-900/30 text-amber-300 border-amber-800/40'
            : 'bg-emerald-900/30 text-emerald-300 border-emerald-800/40';
          return (
            <div key={i.key} className="bg-[#1a1d23] border border-gray-800 rounded-xl p-4 flex flex-col hover:border-gray-700 transition-colors">
              {/* Header */}
              <div className="flex items-start gap-3 mb-3">
                <div className={`w-10 h-10 rounded-lg ${i.color} flex items-center justify-center text-white font-bold text-xs shadow-md flex-shrink-0`}>
                  {i.glyph}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-white font-semibold text-sm tracking-tight">{i.name}</h3>
                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase tracking-wider ${stateColor}`}>
                      {hasError && <AlertCircle size={10} />}
                      {stateLabel}
                    </span>
                  </div>
                  <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mt-0.5">{i.category}</div>
                </div>
              </div>

              {/* Description */}
              <p className="text-xs text-gray-400 leading-relaxed mb-3 flex-1">{i.description}</p>

              {/* Action row */}
              <div className="flex items-center gap-2 pt-2 border-t border-gray-800">
                {isConfigured ? (
                  <>
                    {i.manageUrl && (
                      <a
                        href={i.manageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-black/30 border border-gray-700 hover:border-gray-600 rounded-md text-xs text-gray-300 hover:text-white transition-colors"
                      >
                        <Settings2 size={11} /> Manage
                      </a>
                    )}
                    {hasError && s.fixUrl && (
                      <a
                        href={s.fixUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-amber-600/20 border border-amber-700/40 hover:border-amber-600 rounded-md text-xs text-amber-200 hover:text-amber-100 transition-colors"
                      >
                        <ExternalLink size={11} /> Fix
                      </a>
                    )}
                    {!hasError && !i.manageUrl && (
                      <div className="flex-1 text-[11px] text-gray-500 text-center py-1">Configured via env vars</div>
                    )}
                  </>
                ) : (
                  <button
                    disabled
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-blue-600/20 border border-blue-700/40 rounded-md text-xs font-semibold text-blue-300 cursor-help"
                    title="Add credentials to .env.local + Vercel env vars to connect"
                  >
                    Connect →
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="text-center py-12 text-gray-500 text-sm">
          No integrations match the current filter.
        </div>
      )}

      {/* Loading hint */}
      {loading && (
        <div className="text-[11px] text-gray-500 italic">Pinging integrations to refresh statuses…</div>
      )}

      {/* Data Import section (kept from previous version) */}
      <div className="bg-[#1a1d23] border border-gray-800 rounded-xl p-5 mt-6">
        <div className="mb-4">
          <h2 className="text-white font-semibold text-base">Data Import</h2>
          <p className="text-xs text-gray-400 mt-1">Import data from external sources that don&apos;t have direct API integrations.</p>
        </div>
        <PaymentLogImport />
      </div>
    </div>
  );
}
