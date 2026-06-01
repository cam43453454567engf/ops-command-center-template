'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, X, Loader2, CheckCircle2 } from 'lucide-react';

/**
 * Stale-sync watchdog UI.
 *
 * Hits /api/monitor/staleness (which is also on a 30-min cron). If any
 * monitored table is past 2× its expected cadence, render a red banner
 * at the top of the page with the table names + ages so we visibly
 * surface the failure even when SLACK_OPS_CHANNEL isn't configured.
 *
 * Background: Pat 2026-05-07 — a quietly-stalled `#new-clients`
 * Slack sync left t06_deals_closed empty for ~6 days (every "Cash by X"
 * card showed $0). The watchdog's cron fired correctly the whole time;
 * the alert path was silently dropped because no Slack channel was set.
 * The banner is the defense-in-depth layer: even if Slack is broken,
 * the dashboard surfaces the failure visually.
 *
 * Each row gets a "Run now" button that POSTs to /api/monitor/retry —
 * server-side fetches the matching cron URL so withSyncAlerts fires
 * the same way it does for a scheduled run.
 */

interface StaleCheck {
  table: string;
  cron: string;
  cadenceMin: number;
  lastWrite: string | null;
  ageMin: number | null;
  status: 'OK' | 'STALE' | 'MISSING' | string;
}

interface SyncError {
  source: string;
  lastCheck: string;
}

type RowState = 'idle' | 'running' | 'ok' | 'error';

export function StaleSyncBanner() {
  const [stale, setStale]             = useState<StaleCheck[]>([]);
  const [syncErrors, setSyncErrors]   = useState<SyncError[]>([]);
  const [dismissed, setDismissed]     = useState(false);
  const [rowStates, setRowStates]     = useState<Record<string, RowState>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch('/api/monitor/staleness', { cache: 'no-store' });
        if (!r.ok) return;
        const d = await r.json();
        if (cancelled) return;
        const bad = (d.checks ?? []).filter((c: StaleCheck) => c.status === 'STALE' || c.status === 'MISSING');
        setStale(bad);
        setSyncErrors(d.syncErrors ?? []);
      } catch { /* swallow — banner is best-effort */ }
    })();
    return () => { cancelled = true; };
  }, []);

  async function runNow(source: string) {
    setRowStates(s => ({ ...s, [source]: 'running' }));
    try {
      const r = await fetch('/api/monitor/retry', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source }),
      });
      const d = await r.json().catch(() => ({}));
      setRowStates(s => ({ ...s, [source]: r.ok && d.ok ? 'ok' : 'error' }));
    } catch {
      setRowStates(s => ({ ...s, [source]: 'error' }));
    }
  }

  const totalIssues = stale.length + syncErrors.length;
  if (dismissed || totalIssues === 0) return null;

  return (
    <div className="mb-4 bg-red-500/10 border border-red-500/40 rounded-xl px-4 py-3 flex items-start gap-3">
      <AlertTriangle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-sm font-semibold text-red-200">
          {totalIssues} sync issue{totalIssues === 1 ? '' : 's'} — dashboard data may be stale
        </div>
        <div className="mt-1.5 space-y-0.5">
          {stale.map((c) => (
            <div key={c.table} className="text-[11px] text-red-200/80 flex items-center gap-2 flex-wrap">
              <span className="font-mono bg-red-900/30 px-1.5 py-0.5 rounded">{c.table}</span>
              <span>
                {c.status === 'MISSING' ? 'no rows ever written' :
                 c.ageMin != null ? `last write ${fmtAge(c.ageMin)} ago (cadence: every ${fmtCadence(c.cadenceMin)})` :
                                    'unknown age'}
              </span>
              <RunNowButton state={rowStates[c.table] ?? 'idle'} onClick={() => runNow(c.table)} />
            </div>
          ))}
          {syncErrors.map((e) => (
            <div key={e.source} className="text-[11px] text-red-200/80 flex items-center gap-2 flex-wrap">
              <span className="font-mono bg-red-900/30 px-1.5 py-0.5 rounded">sync/{e.source}</span>
              <span>last run threw — see #ops Slack channel for the error</span>
              <RunNowButton state={rowStates[e.source] ?? 'idle'} onClick={() => runNow(e.source)} />
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <a
            href="/api/monitor/staleness"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] text-red-200 hover:text-white underline"
          >
            View full report →
          </a>
          <span className="text-[11px] text-red-300/50">·</span>
          <span className="text-[11px] text-red-200/60 inline-flex items-center gap-1">
            <RefreshCw size={10} /> Vercel cron retries every 2h
          </span>
        </div>
      </div>
      <button
        onClick={() => setDismissed(true)}
        className="text-red-300/60 hover:text-red-200 p-1 -m-1"
        title="Dismiss"
      >
        <X size={14} />
      </button>
    </div>
  );
}

function RunNowButton({ state, onClick }: { state: RowState; onClick: () => void }) {
  if (state === 'running') {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] text-red-200/60">
        <Loader2 size={10} className="animate-spin" /> running
      </span>
    );
  }
  if (state === 'ok') {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300/80">
        <CheckCircle2 size={10} /> done
      </span>
    );
  }
  return (
    <button
      onClick={onClick}
      className="text-[10px] text-red-100 bg-red-900/40 hover:bg-red-800/60 px-1.5 py-0.5 rounded border border-red-500/30"
    >
      {state === 'error' ? 'retry' : 'run now'}
    </button>
  );
}

function fmtAge(min: number): string {
  if (min < 60)        return `${Math.round(min)}m`;
  if (min < 60 * 24)   return `${Math.round(min / 60)}h`;
  return `${Math.round(min / 60 / 24)}d`;
}

function fmtCadence(min: number): string {
  if (min < 60)        return `${min}m`;
  if (min === 60)      return '1h';
  if (min === 1440)    return '1d';
  if (min % 60 === 0)  return `${min / 60}h`;
  return `${min}m`;
}
