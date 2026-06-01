// Speed to Lead — phone setter response-time KPI.
//
// Pat 2026-05-19: minutes from t01_leads.created_at → first
// outbound CALL to the contact, restricted to Mon-Fri 9am-5pm EST.
// Target: under 10 minutes.
//
// Visual language matches the rest of the team page (rounded-xl cards,
// border-white/[0.06], emerald/amber/rose status colors). Big team
// average up top with within-10-min %; per-setter table below.

'use client';

import { useEffect, useState } from 'react';
import { Loader2, Zap, AlertTriangle, Target } from 'lucide-react';

interface SetterAgg {
  setter_ghl_user_id: string;
  setter_name: string | null;
  leads: number;
  called: number;
  within_10min: number;
  avg_minutes: number | null;
  p50: number | null;
  p90: number | null;
}

interface SpeedToLeadResponse {
  schema_missing: boolean;
  window: { since: string; until: string; days: number };
  team: {
    leads_in_wh: number;
    leads_called: number;
    pct_called_within_10min: number;
    avg_minutes: number | null;
    p50: number | null;
    p90: number | null;
    channel_breakdown?: Record<string, number>;
  } | null;
  per_setter: SetterAgg[];
}

const fmtMin = (m: number | null) => m == null ? '—' : `${m.toFixed(1)}m`;

/** Score tone for response-time minutes. < 10 is the target — anything
 *  above blows past it. Mirrors the system's emerald/amber/rose scale. */
function tone(min: number | null): string {
  if (min == null) return 'text-white/30';
  if (min <= 10) return 'text-emerald-400';
  if (min <= 30) return 'text-amber-400';
  return 'text-red-400';
}

export default function SpeedToLeadCard() {
  const [data, setData] = useState<SpeedToLeadResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [days, setDays] = useState(30);

  useEffect(() => {
    setLoading(true);
    setErr(null);
    fetch(`/api/sales/speed-to-lead?days=${days}`, { credentials: 'same-origin' })
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'load failed');
        return j as SpeedToLeadResponse;
      })
      .then(setData)
      .catch(e => setErr(String(e instanceof Error ? e.message : e)))
      .finally(() => setLoading(false));
  }, [days]);

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5 flex items-center justify-center text-white/40 text-sm">
        <Loader2 size={14} className="animate-spin mr-2"/> Loading speed-to-lead…
      </div>
    );
  }

  if (data?.schema_missing) {
    return (
      <div className="rounded-xl border border-amber-700/40 bg-amber-900/20 p-5">
        <div className="flex items-start gap-3">
          <AlertTriangle size={16} className="text-amber-400 mt-0.5 flex-shrink-0"/>
          <div>
            <div className="font-semibold text-amber-200 text-sm">Speed-to-Lead setup required</div>
            <div className="text-xs text-amber-100/80 mt-1">
              Apply <code className="font-mono bg-black/40 px-1 rounded">supabase/migrations/0082_speed_to_lead.sql</code> in the Supabase SQL editor, then trigger the first sync via <code className="font-mono bg-black/40 px-1 rounded">POST /api/sync/speed-to-lead</code>.
            </div>
          </div>
        </div>
      </div>
    );
  }

  // If we got past schema_missing but every cached row has no channel,
  // surface the "phone calls not in GHL conversations" caveat so Pat
  // knows why the call:SMS ratio looks the way it does.
  const channels = data?.team?.channel_breakdown;
  const noCalls = channels && (channels.call ?? 0) === 0 && (channels.sms ?? 0) + (channels.email ?? 0) > 0;

  if (err) {
    return (
      <div className="rounded-xl border border-red-500/15 bg-red-500/5 p-4 text-sm text-red-200">
        ⚠ Failed to load speed-to-lead: {err}
      </div>
    );
  }

  if (!data?.team || data.team.leads_in_wh === 0) {
    return (
      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
        <div className="flex items-center gap-2 mb-2">
          <Zap size={14} className="text-blue-400"/>
          <h3 className="text-sm font-semibold text-white">Speed to Lead</h3>
        </div>
        <div className="text-sm text-white/40 py-4 text-center">
          No working-hours leads in the last {days} days yet, or the sync hasn&apos;t backfilled.
        </div>
      </div>
    );
  }

  const team = data.team;
  const targetMet = team.pct_called_within_10min >= 80;

  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
            <Zap size={14} className="text-blue-400"/> Speed to Lead
          </h3>
          <p className="text-xs text-white/40 mt-1">
            Minutes from lead created → first outbound contact (call / SMS / email). Working hours only (Mon-Fri 9am-5pm EST). Target: &lt; 10 min.
          </p>
        </div>
        <div className="inline-flex items-center gap-1 rounded-lg bg-white/[0.04] p-1 border border-white/[0.06]">
          {[7, 30, 90].map(d => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                days === d
                  ? 'bg-blue-600/20 text-blue-400'
                  : 'text-white/40 hover:text-white/60 hover:bg-white/[0.04]'
              }`}
            >
              {d}d
            </button>
          ))}
        </div>
      </div>

      {/* Team summary — 4 stat tiles */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
        <StatTile
          label="Team Avg"
          value={fmtMin(team.avg_minutes)}
          valueColor={tone(team.avg_minutes)}
          sub={`${team.leads_called} of ${team.leads_in_wh} contacted`}
        />
        <StatTile
          label="% within 10 min"
          value={`${team.pct_called_within_10min}%`}
          valueColor={targetMet ? 'text-emerald-400' : team.pct_called_within_10min >= 60 ? 'text-amber-400' : 'text-red-400'}
          sub={targetMet ? '✓ on target' : 'below target'}
          icon={<Target size={11} className={targetMet ? 'text-emerald-400' : 'text-amber-400'}/>}
        />
        <StatTile
          label="Median (p50)"
          value={fmtMin(team.p50)}
          valueColor={tone(team.p50)}
        />
        <StatTile
          label="p90"
          value={fmtMin(team.p90)}
          valueColor={tone(team.p90)}
          sub="slowest tail"
        />
      </div>

      {/* Caveat banner — explain when GHL isn't surfacing phone calls. */}
      {noCalls && (
        <div className="rounded-lg border border-purple-500/20 bg-purple-500/[0.06] px-3 py-2 mb-3 text-[11px] text-purple-200/80 flex items-start gap-2">
          <span>ℹ️</span>
          <div>
            <span className="font-semibold text-purple-200">Phone calls not in GHL conversations</span> — the team likely uses an external dialer, so &quot;first contact&quot; here = first outbound SMS/email. To track actual phone-call timing, the GHL Private Integration Token needs the <code className="font-mono bg-black/40 px-1 rounded">calls.readonly</code> scope added.
          </div>
        </div>
      )}

      {/* Channel mix — tells you whether "first contact" is mostly real
          phone calls or mostly SMS/email so the KPI is interpretable. */}
      {team.channel_breakdown && (
        <div className="flex items-center gap-2 flex-wrap text-[11px] text-white/40 mb-5">
          <span className="uppercase tracking-wider font-semibold">First-contact mix:</span>
          {(['call', 'sms', 'email', 'other'] as const).map(c => {
            const n = team.channel_breakdown![c] ?? 0;
            if (n === 0) return null;
            const pct = team.leads_called > 0 ? Math.round((n / team.leads_called) * 100) : 0;
            const accent = c === 'call' ? 'text-emerald-400' : c === 'sms' ? 'text-blue-400' : c === 'email' ? 'text-violet-400' : 'text-white/40';
            return (
              <span key={c} className="inline-flex items-center gap-1">
                <span className={`font-semibold ${accent}`}>{c}</span>
                <span className="text-white/60 tabular-nums">{n}</span>
                <span className="text-white/30">({pct}%)</span>
              </span>
            );
          })}
        </div>
      )}

      {/* Per-setter table */}
      {data.per_setter.length > 0 && (
        <div className="rounded-lg border border-white/[0.06] overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-widest text-white/30 border-b border-white/[0.06] bg-white/[0.02]">
                <th className="px-4 py-2.5 font-semibold">Setter</th>
                <th className="px-3 py-2.5 font-semibold text-right">Leads</th>
                <th className="px-3 py-2.5 font-semibold text-right">Avg</th>
                <th className="px-3 py-2.5 font-semibold text-right">p50</th>
                <th className="px-3 py-2.5 font-semibold text-right">p90</th>
                <th className="px-3 py-2.5 font-semibold text-right">Within 10m</th>
              </tr>
            </thead>
            <tbody>
              {data.per_setter.map(s => {
                const pctWithin = s.leads > 0 ? Math.round((s.within_10min / s.leads) * 100) : 0;
                return (
                  <tr key={s.setter_ghl_user_id} className="border-b border-white/[0.04] last:border-b-0 hover:bg-white/[0.02] transition-colors">
                    <td className="px-4 py-3 text-white font-medium">
                      {s.setter_name ?? <span className="text-white/40">{s.setter_ghl_user_id.slice(0, 8)}…</span>}
                    </td>
                    <td className="px-3 py-3 text-white/60 text-right tabular-nums">{s.leads}</td>
                    <td className={`px-3 py-3 text-right tabular-nums font-medium ${tone(s.avg_minutes)}`}>{fmtMin(s.avg_minutes)}</td>
                    <td className={`px-3 py-3 text-right tabular-nums ${tone(s.p50)}`}>{fmtMin(s.p50)}</td>
                    <td className={`px-3 py-3 text-right tabular-nums ${tone(s.p90)}`}>{fmtMin(s.p90)}</td>
                    <td className="px-3 py-3 text-right">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        pctWithin >= 80 ? 'bg-emerald-500/10 text-emerald-400' :
                        pctWithin >= 60 ? 'bg-amber-500/10 text-amber-400' :
                        'bg-red-500/10 text-red-400'
                      }`}>
                        {pctWithin}%
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function StatTile({ label, value, valueColor, sub, icon }: {
  label: string;
  value: string;
  valueColor: string;
  sub?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-4 py-3">
      <div className="text-[11px] font-medium uppercase tracking-wider text-white/40 mb-1 inline-flex items-center gap-1">
        {icon}
        {label}
      </div>
      <div className={`text-2xl font-bold tabular-nums ${valueColor}`}>{value}</div>
      {sub && <div className="text-[11px] text-white/30 mt-0.5">{sub}</div>}
    </div>
  );
}
