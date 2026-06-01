// Coaching cheat-sheet renderer. Mirrors Pat's screenshot:
//   Header: COACHING CHEAT-SHEET · <date> · <duration>
//   Title:  "Azita Ebrahimi call review - budget discovery, ..."
//   Sections (each optional, rendered only when data present):
//     · Objection Handling — Top N (tiered table)
//     · Red Flags · Banned Phrases (weak vs strong + banned list)
//     · Key Moments (timestamps + quotes)
//     · Buying Signals
//     · Deal Risk
//     · Coaching Note
//
// Print-friendly via @media print rules so Pat's "Print" button
// produces a clean export.

'use client';

import { ExternalLink, Printer, X as XIcon } from 'lucide-react';

interface ObjectionRow {
  tier: 'T1' | 'T2' | 'T3';
  objection: string;
  frequency: number;
  response: string;
}
interface WeakStrongPair {
  weak:   { phrase: string; context?: string | null };
  strong: { phrase: string; context?: string | null };
}
interface BannedPhrase  { phrase: string; context?: string | null }
interface KeyMoment     { timestamp: string; quote: string; note?: string | null }
interface BuyingSignal  { quote: string; note?: string | null }

export interface CheatSheetData {
  objection_handling?: ObjectionRow[];
  weak_vs_strong?: WeakStrongPair[];
  banned_phrases?: BannedPhrase[];
  key_moments?: KeyMoment[];
  buying_signals?: BuyingSignal[];
  deal_risk?: string;
  coaching_note?: string;
}

const TIER_PILL: Record<'T1' | 'T2' | 'T3', string> = {
  T1: 'bg-rose-500 text-white',
  T2: 'bg-amber-500 text-white',
  T3: 'bg-white/20 text-white',
};

function fmtDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso.length > 10 ? iso : iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' });
}
function fmtDuration(min: number | null): string {
  if (!min || min <= 0) return '';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h > 0) return `${h}H ${m.toString().padStart(2, '0')}M`;
  return `${m}M`;
}

export default function CoachingCheatSheet({
  data,
  date,
  durationMin,
  title,
  fathomUrl,
  grainUrl,
  onClose,
}: {
  data: CheatSheetData;
  date: string;
  durationMin: number | null;
  title: string;
  fathomUrl?: string | null;
  grainUrl?: string | null;
  onClose?: () => void;
}) {
  const hasAny = !!(
    data.objection_handling?.length
    || data.weak_vs_strong?.length
    || data.banned_phrases?.length
    || data.key_moments?.length
    || data.buying_signals?.length
    || data.deal_risk
    || data.coaching_note
  );

  return (
    <div className="bg-white text-slate-900 rounded-xl shadow-2xl print:shadow-none">
      {/* Sticky header */}
      <div className="px-6 py-5 border-b border-slate-200 flex items-start justify-between gap-4 sticky top-0 bg-white z-10 print:static">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            COACHING CHEAT-SHEET
            <span className="mx-2 text-slate-300">·</span>
            <span>{fmtDate(date)}</span>
            {durationMin ? <><span className="mx-2 text-slate-300">·</span><span>{fmtDuration(durationMin)}</span></> : null}
          </div>
          <h2 className="text-2xl font-bold text-slate-900 mt-1 leading-tight">{title}</h2>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0 print:hidden">
          {(fathomUrl || grainUrl) && (
            <a href={fathomUrl ?? grainUrl ?? ''} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 hover:bg-slate-50 rounded text-sm text-slate-700">
              Watch on {fathomUrl ? 'Fathom' : 'Grain'} <ExternalLink size={12}/>
            </a>
          )}
          <button onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 hover:bg-slate-50 rounded text-sm text-slate-700">
            <Printer size={12}/> Print
          </button>
          {onClose && (
            <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 border border-slate-300 hover:bg-slate-50 rounded">
              <XIcon size={14}/>
            </button>
          )}
        </div>
      </div>

      <div className="px-6 py-5 space-y-8">
        {!hasAny && (
          <div className="text-sm text-slate-500 text-center py-8">
            No cheat-sheet data on this call yet. Populate <code className="bg-slate-100 px-1 rounded">audit_data</code> via the API to surface objection tables, weak→strong rephrasings, key moments, etc.
          </div>
        )}

        {/* Objection Handling */}
        {!!data.objection_handling?.length && (
          <section>
            <h3 className="text-xl font-bold text-slate-900 pb-2 border-b-2 border-rose-500">
              Objection Handling — Top {data.objection_handling.length}
            </h3>
            <table className="w-full text-sm mt-4">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="text-left px-4 py-2.5 font-semibold w-16">Tier</th>
                  <th className="text-left px-4 py-2.5 font-semibold w-1/4">Objection</th>
                  <th className="text-left px-4 py-2.5 font-semibold w-24">Frequency</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Go-to response</th>
                </tr>
              </thead>
              <tbody>
                {data.objection_handling.map((row, i) => (
                  <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                    <td className="px-4 py-3 align-top">
                      <span className={`inline-flex items-center justify-center w-7 h-5 rounded-full text-[10px] font-bold ${TIER_PILL[row.tier]}`}>
                        {row.tier}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 align-top">{row.objection}</td>
                    <td className="px-4 py-3 text-slate-700 align-top tabular-nums">{row.frequency}%</td>
                    <td className="px-4 py-3 text-slate-700 align-top">{row.response}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Red Flags · Banned Phrases (weak vs strong pairs) */}
        {!!data.weak_vs_strong?.length && (
          <section>
            <h3 className="text-xl font-bold text-slate-900 pb-2 border-b-2 border-rose-500">
              Red Flags · Banned Phrases
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
              {data.weak_vs_strong.map((pair, i) => (
                <ContrastRow key={i} pair={pair}/>
              ))}
            </div>
          </section>
        )}

        {/* Banned phrases (simple list) */}
        {!!data.banned_phrases?.length && (
          <section>
            <h3 className="text-xl font-bold text-slate-900 pb-2 border-b-2 border-rose-500">
              Banned Phrases
            </h3>
            <ul className="mt-4 space-y-2">
              {data.banned_phrases.map((p, i) => (
                <li key={i} className="bg-rose-50 border border-rose-200 rounded p-3 text-sm">
                  <div className="font-semibold text-rose-700">&ldquo;{p.phrase}&rdquo;</div>
                  {p.context && <div className="text-xs text-rose-700/70 mt-1">{p.context}</div>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Key Moments */}
        {!!data.key_moments?.length && (
          <section>
            <h3 className="text-xl font-bold text-slate-900 pb-2 border-b-2 border-amber-500">
              🗝️ Key Moments
            </h3>
            <ul className="mt-4 space-y-2">
              {data.key_moments.map((k, i) => (
                <li key={i} className="text-sm flex gap-3">
                  <span className="font-mono text-amber-700 font-semibold flex-shrink-0">{k.timestamp}</span>
                  <span className="text-slate-700">
                    <span className="italic">&ldquo;{k.quote}&rdquo;</span>
                    {k.note && <span className="text-slate-500"> — {k.note}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Buying Signals */}
        {!!data.buying_signals?.length && (
          <section>
            <h3 className="text-xl font-bold text-slate-900 pb-2 border-b-2 border-emerald-500">
              📈 Buying Signals
            </h3>
            <ol className="mt-4 space-y-2 list-decimal pl-5">
              {data.buying_signals.map((b, i) => (
                <li key={i} className="text-sm text-slate-700">
                  <span className="italic">&ldquo;{b.quote}&rdquo;</span>
                  {b.note && <span className="text-slate-500"> ({b.note})</span>}
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* Deal Risk */}
        {data.deal_risk && (
          <section>
            <h3 className="text-xl font-bold text-slate-900 pb-2 border-b-2 border-amber-500">
              ⚠️ Deal Risk
            </h3>
            <p className="text-sm text-slate-700 mt-4 leading-relaxed bg-amber-50 border border-amber-200 rounded p-4">
              {data.deal_risk}
            </p>
          </section>
        )}

        {/* Coaching Note */}
        {data.coaching_note && (
          <section>
            <h3 className="text-xl font-bold text-slate-900 pb-2 border-b-2 border-blue-500">
              🎯 Coaching Note
            </h3>
            <p className="text-sm text-slate-700 mt-4 leading-relaxed">{data.coaching_note}</p>
          </section>
        )}
      </div>
    </div>
  );
}

function ContrastRow({ pair }: { pair: WeakStrongPair }) {
  return (
    <>
      <div className="bg-rose-50 border border-rose-200 rounded p-3">
        <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Weak</div>
        <div className="text-sm font-semibold text-slate-900 mt-1">{pair.weak.phrase}</div>
        {pair.weak.context && <div className="text-xs text-slate-500 mt-1">{pair.weak.context}</div>}
      </div>
      <div className="bg-emerald-50 border border-emerald-200 rounded p-3">
        <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Strong</div>
        <div className="text-sm font-semibold text-slate-900 mt-1">{pair.strong.phrase}</div>
        {pair.strong.context && <div className="text-xs text-slate-500 mt-1">{pair.strong.context}</div>}
      </div>
    </>
  );
}
