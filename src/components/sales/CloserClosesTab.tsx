// Closes tab on the Closer Profile page. Per-month view of every deal the
// closer landed, grouped by deal_type (new / renewal / upsell / upgrade /
// mastermind / other), plus a deal table sorted by date desc.
//
// Pat 2026-05-14 Phase 4: this is the "what did I actually close this
// month" tab. Pulls from t06_deals_closed via /api/sales/closes (cookie
// auth) or /api/sales/closes/public (token auth, share-link view).

'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Loader2, ChevronLeft, ChevronRight, DollarSign, ExternalLink, ChevronDown, ChevronUp,
} from 'lucide-react';

type DealType = 'new' | 'renewal' | 'upsell' | 'upgrade' | 'mastermind' | 'other';

interface CloseRow {
  id: string;
  date_closed: string;
  name: string | null;
  email: string | null;
  offer: string | null;
  deal_type: DealType;
  cash_collected: number;
  contracted_revenue: number;
  source: string | null;
  payment_structure: string | null;
  sales_call_recording: string | null;
  why_they_bought: string | null;
  ghl_contact_id: string | null;
  slack_ts: string | null;
}

interface ClosesResponse {
  closer_email: string;
  month: string;
  range: { start: string; end: string };
  summary: {
    total_deals: number;
    total_cash: number;
    total_contracted: number;
    by_type: Record<DealType, { count: number; cash: number; contracted: number }>;
  };
  deals: CloseRow[];
}

const fmtUSD = (n: number) => `$${Math.round(n).toLocaleString()}`;

function pad2(n: number) { return String(n).padStart(2, '0'); }
function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}
function shiftMonth(m: string, by: number): string {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + by, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}
function fmtMonthLabel(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}
function fmtDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const TYPE_META: Record<DealType, { label: string; color: string; bg: string }> = {
  new:        { label: 'New',        color: 'text-emerald-300', bg: 'bg-emerald-900/30 border-emerald-700/40' },
  renewal:    { label: 'Renewal',    color: 'text-cyan-300',    bg: 'bg-cyan-900/30 border-cyan-700/40' },
  upsell:     { label: 'Upsell',     color: 'text-violet-300',  bg: 'bg-violet-900/30 border-violet-700/40' },
  upgrade:    { label: 'Upgrade',    color: 'text-blue-300',    bg: 'bg-blue-900/30 border-blue-700/40' },
  mastermind: { label: 'Mastermind', color: 'text-amber-300',   bg: 'bg-amber-900/30 border-amber-700/40' },
  other:      { label: 'Other',      color: 'text-white/70',    bg: 'bg-gray-800/40 border-gray-700/40' },
};
const TYPE_ORDER: DealType[] = ['new', 'renewal', 'upsell', 'upgrade', 'mastermind', 'other'];

export default function CloserClosesTab({
  closerEmail,
  buildClosesUrl,
}: {
  closerEmail: string;
  /** Optional URL builder. Internal page uses /api/sales/closes with cookie
   * auth; public /h/<token> view uses /api/sales/closes/public with the
   * share token. Defaults to internal. */
  buildClosesUrl?: (month: string) => string;
}) {
  const [month, setMonth] = useState<string>(currentMonth());
  const [data, setData] = useState<ClosesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<DealType | 'all'>('all');

  useEffect(() => {
    const u = buildClosesUrl
      ? buildClosesUrl(month)
      : `/api/sales/closes?closer=${encodeURIComponent(closerEmail)}&month=${month}`;
    setLoading(true);
    setErr(null);
    fetch(u)
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'load failed');
        return j as ClosesResponse;
      })
      .then(setData)
      .catch(e => setErr(String(e instanceof Error ? e.message : e)))
      .finally(() => setLoading(false));
  }, [closerEmail, month, buildClosesUrl]);

  const visibleDeals = useMemo(() => {
    if (!data) return [];
    if (typeFilter === 'all') return data.deals;
    return data.deals.filter(d => d.deal_type === typeFilter);
  }, [data, typeFilter]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-12 text-white/40 text-sm">
        <Loader2 size={14} className="animate-spin mr-2" /> Loading closes…
      </div>
    );
  }
  if (err) {
    return <div className="bg-rose-900/40 border border-rose-600 rounded px-4 py-2 text-sm text-rose-100 mx-6 my-4">⚠ {err}</div>;
  }
  if (!data) return null;

  return (
    <div className="px-6 py-5 space-y-5 max-w-[1480px] mx-auto">
      {/* Month nav + totals strip */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="inline-flex items-center gap-1 bg-black/30 border border-gray-700 rounded-md">
          <button
            onClick={() => setMonth(m => shiftMonth(m, -1))}
            className="p-2 text-white/40 hover:text-white hover:bg-gray-800/40 rounded-l-md"
            aria-label="Previous month"
          >
            <ChevronLeft size={14} />
          </button>
          <div className="px-3 text-sm text-white font-semibold tabular-nums select-none min-w-[140px] text-center">
            {fmtMonthLabel(month)}
          </div>
          <button
            onClick={() => setMonth(m => shiftMonth(m, +1))}
            disabled={month >= currentMonth()}
            className="p-2 text-white/40 hover:text-white hover:bg-gray-800/40 rounded-r-md disabled:opacity-30 disabled:hover:bg-transparent"
            aria-label="Next month"
          >
            <ChevronRight size={14} />
          </button>
        </div>
        <div className="flex items-center gap-4 text-sm">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-white/30 font-semibold">Deals</div>
            <div className="text-white font-bold tabular-nums">{data.summary.total_deals}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-white/30 font-semibold">Cash</div>
            <div className="text-emerald-300 font-bold tabular-nums">{fmtUSD(data.summary.total_cash)}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-white/30 font-semibold">Contracted</div>
            <div className="text-cyan-300 font-bold tabular-nums">{fmtUSD(data.summary.total_contracted)}</div>
          </div>
        </div>
      </div>

      {/* Per-type summary cards (also act as filters) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <TypeCard
          label="All"
          count={data.summary.total_deals}
          cash={data.summary.total_cash}
          contracted={data.summary.total_contracted}
          active={typeFilter === 'all'}
          onClick={() => setTypeFilter('all')}
          accent="text-white"
          bg="bg-white/[0.02] border-gray-700"
        />
        {TYPE_ORDER.map(t => {
          const meta = TYPE_META[t];
          const v = data.summary.by_type[t];
          // Hide types with 0 deals (except keep `new` always for context).
          if (v.count === 0 && t !== 'new') return null;
          return (
            <TypeCard
              key={t}
              label={meta.label}
              count={v.count}
              cash={v.cash}
              contracted={v.contracted}
              active={typeFilter === t}
              onClick={() => setTypeFilter(typeFilter === t ? 'all' : t)}
              accent={meta.color}
              bg={meta.bg}
            />
          );
        })}
      </div>

      {/* Deal table */}
      <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between">
          <div className="text-sm text-white font-semibold inline-flex items-center gap-2">
            <DollarSign size={14} className="text-emerald-400" />
            {typeFilter === 'all' ? 'All deals' : `${TYPE_META[typeFilter].label} deals`}
            <span className="text-white/30 font-normal">({visibleDeals.length})</span>
          </div>
        </div>
        {visibleDeals.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-white/40">
            No deals {typeFilter === 'all' ? '' : `(${TYPE_META[typeFilter].label.toLowerCase()}) `}closed in {fmtMonthLabel(month)}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-black/30 text-[11px] uppercase tracking-wider text-white/40">
                <tr>
                  <th className="text-left px-4 py-2 font-semibold">Date</th>
                  <th className="text-left px-4 py-2 font-semibold">Client</th>
                  <th className="text-left px-4 py-2 font-semibold">Offer</th>
                  <th className="text-left px-4 py-2 font-semibold">Type</th>
                  <th className="text-right px-4 py-2 font-semibold">Cash</th>
                  <th className="text-right px-4 py-2 font-semibold">Contracted</th>
                  <th className="text-left px-4 py-2 font-semibold w-12"></th>
                </tr>
              </thead>
              <tbody>
                {visibleDeals.map(d => {
                  const meta = TYPE_META[d.deal_type];
                  const isOpen = expandedId === d.id;
                  const canExpand = !!(d.why_they_bought || d.sales_call_recording);
                  return (
                    <Fragment key={d.id}>
                      <tr
                        className={`border-t border-white/[0.06] transition-colors ${canExpand ? 'cursor-pointer hover:bg-gray-800/30' : ''}`}
                        onClick={() => canExpand && setExpandedId(isOpen ? null : d.id)}
                      >
                        <td className="px-4 py-2.5 text-white/70 tabular-nums whitespace-nowrap">{fmtDate(d.date_closed)}</td>
                        <td className="px-4 py-2.5 text-white font-medium">
                          {d.name || <span className="text-white/30 italic">unnamed</span>}
                          {d.email && <div className="text-[11px] text-white/30 font-mono">{d.email}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-white/70">{d.offer || <span className="text-white/30">—</span>}</td>
                        <td className="px-4 py-2.5">
                          <span className={`inline-block px-2 py-0.5 rounded text-[10px] uppercase tracking-wider font-semibold border ${meta.bg} ${meta.color}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right text-emerald-300 tabular-nums font-semibold">{fmtUSD(d.cash_collected)}</td>
                        <td className="px-4 py-2.5 text-right text-cyan-300 tabular-nums">{fmtUSD(d.contracted_revenue)}</td>
                        <td className="px-4 py-2.5 text-right">
                          {canExpand && (
                            isOpen ? <ChevronUp size={14} className="text-white/30 inline" /> : <ChevronDown size={14} className="text-white/30 inline" />
                          )}
                        </td>
                      </tr>
                      {isOpen && canExpand && (
                        <tr className="border-t border-white/[0.06] bg-black/30">
                          <td colSpan={7} className="px-4 py-3">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                              {d.why_they_bought && (
                                <div className="md:col-span-2">
                                  <div className="text-[10px] uppercase tracking-wider text-white/30 font-semibold mb-1">Why they bought</div>
                                  <div className="text-white/70 whitespace-pre-wrap leading-relaxed">{d.why_they_bought}</div>
                                </div>
                              )}
                              <div className="space-y-2">
                                {d.source && (
                                  <div><span className="text-white/30">Source:</span> <span className="text-white/70">{d.source}</span></div>
                                )}
                                {d.payment_structure && (
                                  <div><span className="text-white/30">Payment:</span> <span className="text-white/70">{d.payment_structure}</span></div>
                                )}
                                {d.sales_call_recording && (
                                  <a
                                    href={d.sales_call_recording}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <ExternalLink size={11}/> Open Grain recording
                                  </a>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function TypeCard({
  label, count, cash, contracted, active, onClick, accent, bg,
}: {
  label: string;
  count: number;
  cash: number;
  contracted: number;
  active: boolean;
  onClick: () => void;
  accent: string;
  bg: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-left rounded-xl p-3 border transition-colors ${bg} ${
        active ? 'ring-2 ring-orange-500/60' : 'hover:bg-opacity-60'
      }`}
    >
      <div className={`text-[10px] uppercase tracking-wider font-semibold ${accent}`}>{label}</div>
      <div className="text-xl font-bold text-white tabular-nums mt-0.5">{count}</div>
      <div className="text-[11px] text-emerald-300 tabular-nums">{fmtUSD(cash)} cash</div>
      <div className="text-[11px] text-cyan-300 tabular-nums">{fmtUSD(contracted)} contracted</div>
    </button>
  );
}
