'use client';

/**
 * Sales Team section on /week. Replaces the previous inline implementation
 * because Pat wanted the leaderboard to match the monthly view spec:
 *
 *   - Columns: Closer, Booked, Showed, No Shows, Cancels, Show%, Closed,
 *     Close%, Cash/Call, Cash, Contracted
 *   - Every numeric column sortable (click header, second click reverses)
 *   - WoW delta arrow on every cell (↑ +3 / ↓ -$2k / —)
 *   - Top performer by Cash/Call gets a Trophy, lowest gets the rose accent
 *
 * Plus the CSM panel now shows cash + contracted + WoW comparison rather
 * than just the upsell count.
 */

import { useState } from 'react';
import { CheckCircle2, AlertCircle, Trophy } from 'lucide-react';
import CardShell from '@/components/main/CardShell';
import { MetricRangeWarning } from '@/components/MetricRangeWarning';

const fmtUSD = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const fmtPct = (n: number) => `${n.toFixed(0)}%`;

interface TeamRowPrior {
  booked: number; showed: number; closed: number;
  noShows: number; cancelled: number;
  cash: number; contracted: number; upsells: number;
  showRate: number; closeRate: number; cashPerCall: number;
  capacityPct: number;
}
export interface TeamRow {
  name: string; role: 'closer' | 'csm' | 'setter';
  booked: number; showed: number; closed: number;
  noShows: number; cancelled: number;
  cash: number; contracted: number; upsells: number;
  showRate: number; closeRate: number; cashPerCall: number;
  // % of weekly call capacity used. Baseline = 8 calls/day × business days
  // in the period. Capacity-bound roles only (closers); 0 for setters/CSMs.
  capacityPct: number;
  prior?: TeamRowPrior;
}

export interface CSMRow {
  name: string; upsells: number; cash: number; contracted: number; hitTarget: boolean;
  prior?: { upsells: number; cash: number; contracted: number };
}

export interface SalesTeamData {
  combinedShowRate: number; combinedCloseRate: number;
  showRateTarget: number; closeRateTarget: number;
  showRateOk: boolean; closeRateOk: boolean;
  rows: TeamRow[];
}

export interface CsmUpsellData {
  target: number; rows: CSMRow[]; allHit: boolean;
}

type CloserSortKey =
  | 'name' | 'booked' | 'showed' | 'noShows' | 'cancelled'
  | 'showRate' | 'closed' | 'closeRate' | 'cashPerCall' | 'cash' | 'contracted'
  | 'capacityPct';

type CsmSortKey = 'name' | 'upsells' | 'cash' | 'contracted';

/** Coloured ↑/↓ delta pill — matches monthly leaderboard arrows. */
function DeltaPill({
  current, prior, format, higherIsBetter = true,
}: {
  current: number; prior: number;
  format: 'count' | 'currency' | 'percent';
  higherIsBetter?: boolean;
}) {
  if (prior === 0 && current === 0) return <span className="text-gray-600 text-[10px] ml-1">—</span>;
  const delta = current - prior;
  if (delta === 0) return <span className="text-gray-600 text-[10px] ml-1">—</span>;
  const good = higherIsBetter ? delta > 0 : delta < 0;
  const colour = good ? 'text-emerald-400' : 'text-rose-400';
  const arrow = delta > 0 ? '↑' : '↓';
  const fmt = (n: number) => {
    const a = Math.abs(n);
    if (format === 'currency') {
      if (a >= 1000) return `$${Math.round(a / 1000)}k`;
      return `$${Math.round(a)}`;
    }
    if (format === 'percent') return `${a.toFixed(0)}pt`;
    return `${Math.round(a)}`;
  };
  return <span className={`${colour} text-[10px] ml-1 tabular-nums whitespace-nowrap`}>{arrow}{fmt(delta)}</span>;
}

function SortHeader({
  label, sortKey, currentKey, dir, onClick, align = 'right',
}: {
  label: string; sortKey: string; currentKey: string;
  dir: 'asc' | 'desc'; onClick: (k: string) => void;
  align?: 'left' | 'right';
}) {
  const active = sortKey === currentKey;
  return (
    <th
      onClick={() => onClick(sortKey)}
      className={`text-${align} py-2 ${align === 'right' ? 'px-3' : ''} cursor-pointer select-none hover:text-white transition-colors ${active ? 'text-white' : ''}`}
    >
      <span>{label}</span>
      <span className="ml-1 text-[9px] text-gray-500 inline-block w-2">
        {active ? (dir === 'asc' ? '↑' : '↓') : ''}
      </span>
    </th>
  );
}

export default function SalesTeamSection({
  salesTeam, csmUpsellCheck,
}: {
  salesTeam: SalesTeamData; csmUpsellCheck: CsmUpsellData;
}) {
  const closers = salesTeam.rows.filter((r) => r.role === 'closer');
  const lowest = [...closers].sort((a, b) => a.cashPerCall - b.cashPerCall)[0];

  const [sortKey, setSortKey] = useState<CloserSortKey>('cashPerCall');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const onSort = (k: string) => {
    if (k === sortKey) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(k as CloserSortKey); setSortDir('desc'); }
  };

  const sortedClosers = [...closers].sort((a, b) => {
    let av: number | string = 0, bv: number | string = 0;
    if (sortKey === 'name') { av = a.name; bv = b.name; }
    else { av = (a as unknown as Record<CloserSortKey, number>)[sortKey]; bv = (b as unknown as Record<CloserSortKey, number>)[sortKey]; }
    if (typeof av === 'string' && typeof bv === 'string') {
      return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    }
    return sortDir === 'asc' ? (av as number) - (bv as number) : (bv as number) - (av as number);
  });

  const topPerformer = [...closers].sort((a, b) => b.cashPerCall - a.cashPerCall)[0];

  const [csmSortKey, setCsmSortKey] = useState<CsmSortKey>('cash');
  const [csmSortDir, setCsmSortDir] = useState<'asc' | 'desc'>('desc');
  const onCsmSort = (k: string) => {
    if (k === csmSortKey) setCsmSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setCsmSortKey(k as CsmSortKey); setCsmSortDir('desc'); }
  };
  const sortedCsm = [...csmUpsellCheck.rows].sort((a, b) => {
    let av: number | string = 0, bv: number | string = 0;
    if (csmSortKey === 'name') { av = a.name; bv = b.name; }
    else { av = (a as unknown as Record<CsmSortKey, number>)[csmSortKey]; bv = (b as unknown as Record<CsmSortKey, number>)[csmSortKey]; }
    if (typeof av === 'string' && typeof bv === 'string') {
      return csmSortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    }
    return csmSortDir === 'asc' ? (av as number) - (bv as number) : (bv as number) - (av as number);
  });

  const ShowIcon = salesTeam.showRateOk ? CheckCircle2 : AlertCircle;
  const CloseIcon = salesTeam.closeRateOk ? CheckCircle2 : AlertCircle;

  return (
    <CardShell
      title="5. Sales Team"
      subtitle={`Show% target ${fmtPct(salesTeam.showRateTarget)} · Close% target ${fmtPct(salesTeam.closeRateTarget)} · CSMs ≥${csmUpsellCheck.target} upsells each`}
      cardId="week:sales-team"
    >
      {/* Combined rate pills */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className={`bg-black/20 border rounded-lg p-3 ${salesTeam.showRateOk ? 'border-emerald-800/40' : 'border-rose-800/40'}`}>
          <div className="flex items-center gap-2 mb-1">
            <ShowIcon size={14} className={salesTeam.showRateOk ? 'text-emerald-300' : 'text-rose-300'} />
            <span className="text-[11px] text-gray-400 uppercase tracking-wider font-semibold">Combined Show Rate</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={`text-2xl font-bold tabular-nums ${salesTeam.showRateOk ? 'text-emerald-300' : 'text-rose-300'}`}>{fmtPct(salesTeam.combinedShowRate)}</span>
            <span className="text-[10px] text-gray-500">target {fmtPct(salesTeam.showRateTarget)}</span>
            <MetricRangeWarning metricKey="combined_show_rate" value={salesTeam.combinedShowRate} />
          </div>
          <div className="text-[10px] text-gray-500 mt-0.5">denominator: showed + no-shows ("calls with data")</div>
        </div>
        <div className={`bg-black/20 border rounded-lg p-3 ${salesTeam.closeRateOk ? 'border-emerald-800/40' : 'border-rose-800/40'}`}>
          <div className="flex items-center gap-2 mb-1">
            <CloseIcon size={14} className={salesTeam.closeRateOk ? 'text-emerald-300' : 'text-rose-300'} />
            <span className="text-[11px] text-gray-400 uppercase tracking-wider font-semibold">Combined Close Rate</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={`text-2xl font-bold tabular-nums ${salesTeam.closeRateOk ? 'text-emerald-300' : 'text-rose-300'}`}>{fmtPct(salesTeam.combinedCloseRate)}</span>
            <span className="text-[10px] text-gray-500">target {fmtPct(salesTeam.closeRateTarget)}</span>
            <MetricRangeWarning metricKey="combined_close_rate" value={salesTeam.combinedCloseRate} />
          </div>
        </div>
      </div>

      {/* Lowest cash/call callout */}
      {lowest && (
        <div className="bg-rose-900/10 border border-rose-800/40 rounded-md px-3 py-2 mb-4 text-sm">
          <span className="font-bold uppercase tracking-wider text-[11px] text-rose-300">Dropping the ball:</span>{' '}
          <span className="text-white font-semibold">{lowest.name}</span> — lowest cash/call this week at{' '}
          <span className="text-rose-300 tabular-nums font-semibold">{fmtUSD(lowest.cashPerCall)}/call</span>
          {' '}({fmtUSD(lowest.cash)} on {lowest.showed} shown). Decide: 1:1 conversation, training, or one-week miss?
        </div>
      )}

      {/* Closer leaderboard — monthly-view columns */}
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] text-gray-400 uppercase tracking-wider font-semibold">Closers · click any column to sort · arrows show trend vs prior week</div>
      </div>
      <div className="overflow-x-auto mb-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[11px] text-gray-400 uppercase tracking-wider font-semibold border-b border-gray-800">
              <SortHeader align="left"  label="Closer"     sortKey="name"        currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="Booked"    sortKey="booked"      currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="Showed"    sortKey="showed"      currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="No Shows"  sortKey="noShows"     currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="Cancels"   sortKey="cancelled"   currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="Show%"     sortKey="showRate"    currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="Closed"    sortKey="closed"      currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="Close%"    sortKey="closeRate"   currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="Capacity%" sortKey="capacityPct" currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="Cash/Call" sortKey="cashPerCall" currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="Cash"      sortKey="cash"        currentKey={sortKey} dir={sortDir} onClick={onSort} />
              <SortHeader label="Contracted" sortKey="contracted" currentKey={sortKey} dir={sortDir} onClick={onSort} />
            </tr>
          </thead>
          <tbody>
            {sortedClosers.map((c) => {
              const p = c.prior;
              const isTop = c.name === topPerformer?.name;
              const isLowest = c.name === lowest?.name;
              return (
                <tr key={c.name} className={`border-b border-gray-800/50 ${isLowest ? 'bg-rose-900/10' : ''}`}>
                  <td className="py-2 text-white font-medium">
                    {c.name}
                    {isTop && closers.length > 1 && <Trophy size={11} className="inline ml-2 text-cyan-300" />}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-gray-300">
                    {c.booked}{p && <DeltaPill current={c.booked} prior={p.booked} format="count" />}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-gray-300">
                    {c.showed}{p && <DeltaPill current={c.showed} prior={p.showed} format="count" />}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-gray-300">
                    {c.noShows}{p && <DeltaPill current={c.noShows} prior={p.noShows} format="count" higherIsBetter={false} />}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-gray-300">
                    {c.cancelled}{p && <DeltaPill current={c.cancelled} prior={p.cancelled} format="count" higherIsBetter={false} />}
                  </td>
                  <td className={`py-2 px-3 text-right tabular-nums ${c.showRate >= salesTeam.showRateTarget ? 'text-emerald-300' : 'text-gray-300'}`}>
                    {fmtPct(c.showRate)}{p && <DeltaPill current={c.showRate} prior={p.showRate} format="percent" />}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-gray-300">
                    {c.closed}{p && <DeltaPill current={c.closed} prior={p.closed} format="count" />}
                  </td>
                  <td className={`py-2 px-3 text-right tabular-nums ${c.closeRate >= salesTeam.closeRateTarget ? 'text-emerald-300' : 'text-gray-300'}`}>
                    {fmtPct(c.closeRate)}{p && <DeltaPill current={c.closeRate} prior={p.closeRate} format="percent" />}
                  </td>
                  <td className={`py-2 px-3 text-right tabular-nums ${
                    c.role !== 'closer'
                      ? 'text-gray-600'
                      : c.capacityPct >= 90
                        ? 'text-rose-300'   // maxed out — start hiring
                        : c.capacityPct >= 70
                          ? 'text-emerald-300' // healthy utilisation
                          : c.capacityPct >= 40
                            ? 'text-amber-300' // ok but slack
                            : 'text-rose-300' // way under — capacity wasted or no pipeline
                  }`} title="Booked ÷ (business days × 8). >90% = hire more, <40% = check pipeline.">
                    {c.role === 'closer' ? `${c.capacityPct}%` : '—'}
                    {c.role === 'closer' && p && <DeltaPill current={c.capacityPct} prior={p.capacityPct} format="percent" />}
                  </td>
                  <td className={`py-2 px-3 text-right tabular-nums font-semibold ${isTop ? 'text-cyan-300' : isLowest ? 'text-rose-300' : 'text-gray-200'}`}>
                    {fmtUSD(c.cashPerCall)}{p && <DeltaPill current={c.cashPerCall} prior={p.cashPerCall} format="currency" />}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-emerald-300">
                    {fmtUSD(c.cash)}{p && <DeltaPill current={c.cash} prior={p.cash} format="currency" />}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-emerald-300">
                    {fmtUSD(c.contracted)}{p && <DeltaPill current={c.contracted} prior={p.contracted} format="currency" />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* CSM upsell table — same shape as Closers but the CSM columns only */}
      <div className="text-[11px] text-gray-400 uppercase tracking-wider font-semibold mb-2">
        CSM Upsells · target ≥{csmUpsellCheck.target} each · cash + contracted + WoW
      </div>
      {csmUpsellCheck.rows.length === 0 ? (
        <div className="text-gray-400 text-sm">No CSM activity recorded this week.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] text-gray-400 uppercase tracking-wider font-semibold border-b border-gray-800">
                <SortHeader align="left" label="CSM" sortKey="name" currentKey={csmSortKey} dir={csmSortDir} onClick={onCsmSort} />
                <SortHeader label="Upsells" sortKey="upsells" currentKey={csmSortKey} dir={csmSortDir} onClick={onCsmSort} />
                <SortHeader label="Cash Collected" sortKey="cash" currentKey={csmSortKey} dir={csmSortDir} onClick={onCsmSort} />
                <SortHeader label="Contracted" sortKey="contracted" currentKey={csmSortKey} dir={csmSortDir} onClick={onCsmSort} />
                <th className="text-right py-2 px-3">Target</th>
              </tr>
            </thead>
            <tbody>
              {sortedCsm.map((c) => {
                const p = c.prior;
                return (
                  <tr key={c.name} className={`border-b border-gray-800/50 ${c.hitTarget ? '' : 'bg-rose-900/10'}`}>
                    <td className="py-2 text-white font-medium">{c.name}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-gray-200 font-semibold">
                      {c.upsells}{p && <DeltaPill current={c.upsells} prior={p.upsells} format="count" />}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-emerald-300">
                      {fmtUSD(c.cash)}{p && <DeltaPill current={c.cash} prior={p.cash} format="currency" />}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-emerald-300">
                      {fmtUSD(c.contracted)}{p && <DeltaPill current={c.contracted} prior={p.contracted} format="currency" />}
                    </td>
                    <td className="py-2 px-3 text-right">
                      {c.hitTarget
                        ? <CheckCircle2 size={14} className="text-emerald-300 inline" />
                        : <AlertCircle size={14} className="text-rose-300 inline" />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </CardShell>
  );
}
