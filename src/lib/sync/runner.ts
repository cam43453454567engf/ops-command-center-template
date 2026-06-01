// Common helper for sync workers — every Pillar that adds a real source
// (Meta, GHL, Whop, Fanbasis, Grain, Fathom, Slack, YouTube, IG, X, LI)
// builds its own `src/lib/sync/<source>.ts` worker and uses these helpers
// to upsert into Supabase idempotently and log success/failure to the
// `sync_runs` table (created in a future migration when we add observability).
//
// For Pillar 0 this file just provides the shared shape; subsequent pillars
// fill in the per-source logic.

import 'server-only';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { postMessage } from '@/lib/bot/slack';

export interface SyncResult {
  source: string;
  ok: boolean;
  rowsUpserted: number;
  rowsSkipped: number;
  durationMs: number;
  error?: string;
}

/**
 * Fire-and-forget Slack alert when a sync fails.
 *
 * Dedupes via t91_monitor_state so the same recurring error doesn't spam
 * the channel every 5 min (GHL 403, Grain token revoked, etc). One alert
 * per source per failure state — we reset the suppression when the next
 * successful run happens, so a future re-break does re-alert.
 *
 * Exported so routes that aren't wrapped in `runSync()` (because their
 * shape doesn't fit — e.g. slack/sync returns rich per-channel counts)
 * can still tap into the same alert + dedup pipeline.
 */
export async function postSyncErrorAlert(source: string, errorMessage: string, durationMs: number): Promise<void> {
  try {
    const sb = await getServerSupabaseAsync();
    const key = `sync:${source}`;

    // Check if this source is already in an errored state (suppression)
    let suppress = false;
    if (sb) {
      const { data: prior } = await sb
        .from('t91_monitor_state')
        .select('last_status, last_age_min')
        .eq('table_name', key)
        .maybeSingle();
      if (prior?.last_status === 'ERROR') suppress = true;
    }

    // Pat 2026-05-26: persist ERROR state FIRST, before the (slow)
    // Slack post. The watchdog reads from this row to decide if the sync
    // is healthy — if Vercel terminates the instance between the Slack
    // post and the t91 write, the row would stay stuck at OK and the
    // failure would be invisible to the staleness check.
    if (sb) {
      await sb
        .from('t91_monitor_state')
        .upsert(
          { table_name: key, last_status: 'ERROR', last_check: new Date().toISOString(), last_age_min: null },
          { onConflict: 'table_name' },
        );
    }

    // Slack alert is best-effort. Fire-and-forget so the function return
    // isn't gated on Slack API latency (200-2000ms typical).
    const channel = process.env.SLACK_OPS_CHANNEL;
    if (channel && !suppress) {
      const short = errorMessage.slice(0, 500).replace(/```/g, '` ` `');
      postMessage({
        channel,
        text:
          `🛑 *sync/${source}* threw an error\n` +
          `Duration: ${durationMs}ms\n` +
          '```' + short + '```' +
          `\n_Next success will clear this alert; a different error will re-alert._`,
      }).catch(() => {});
    }
  } catch {
    // Never let alert-posting failures cascade into the caller.
  }
}

/** On successful sync, clear any prior ERROR state + optionally post recovery.
 *  Exported alongside postSyncErrorAlert for routes that can't use runSync()
 *  directly.
 *
 *  Pat 2026-05-08: now ALWAYS writes last_check on every success, not
 *  just when recovering from ERROR. This lets the staleness watchdog use
 *  `sync:<source>.last_check` as the canonical "did the sync run recently"
 *  signal — needed because some monitored tables (t04 call_date, t19/t20
 *  created_at) advance with SOURCE timing, not sync timing, so a healthy
 *  sync with no new source events looks falsely stale. */
export async function clearSyncErrorState(source: string): Promise<void> {
  try {
    const sb = await getServerSupabaseAsync();
    if (!sb) return;
    const key = `sync:${source}`;
    const { data: prior } = await sb
      .from('t91_monitor_state')
      .select('last_status')
      .eq('table_name', key)
      .maybeSingle();

    // Pat 2026-05-26: t91 upsert MUST happen synchronously, not after
    // the optional Slack "recovered" message. Callers of this function
    // (withSyncAlerts) used to .catch().forget() the whole call — when
    // a sync (slack sync with `hours=48` + reconcile pass) ate most of
    // the 60s function budget, Vercel terminated the instance before the
    // upsert landed and t91.last_check stayed pinned at an old timestamp.
    // Result: the staleness watchdog kept reporting STALE even though
    // the sync was firing every 2h as scheduled. Move the upsert FIRST
    // so it's always durable, then handle the recovery notification.
    await sb
      .from('t91_monitor_state')
      .upsert(
        { table_name: key, last_status: 'OK', last_check: new Date().toISOString(), last_age_min: null },
        { onConflict: 'table_name' },
      );

    if (prior?.last_status === 'ERROR') {
      const channel = process.env.SLACK_OPS_CHANNEL;
      if (channel) {
        // Fire-and-forget — Slack posts can be slow (200-2000ms) and we
        // don't want to delay the sync response. The t91 write above
        // already captured the fact that we recovered.
        postMessage({ channel, text: `✅ *sync/${source}* recovered` }).catch(() => {});
      }
    }
  } catch {
    // Alert path must never throw.
  }
}

/**
 * Wrap a Next.js route handler with the sync alert pipeline. Use this
 * for sync routes that don't fit `runSync()`'s `(sb) => { rowsUpserted,
 * rowsSkipped }` shape — e.g. routes that return rich per-source counts,
 * or that already hand-roll their Supabase + Slack work.
 *
 * Wrapping a route adds:
 *   • Throw → POST to SLACK_OPS_CHANNEL with dedup (one alert per
 *             failure state, recovery message on next success)
 *   • Success (2xx) → clears any prior ERROR state in t91_monitor_state
 *
 * Usage:
 *   async function handlePost(req: Request) { … }
 *   export const POST = withSyncAlerts('slack', handlePost);
 */
export function withSyncAlerts<T extends Request | { url: string }>(
  source: string,
  handler: (req: T) => Promise<Response>,
): (req: T) => Promise<Response> {
  return async (req: T) => {
    const start = Date.now();
    try {
      const res = await handler(req);
      if (res.status >= 200 && res.status < 300) {
        // Pat 2026-05-26: AWAIT this so the t91 last_check write
        // commits before Vercel's instance shutdown can kill the
        // pending promise. Was fire-and-forget — got dropped when the
        // function hit its 60s ceiling. clearSyncErrorState now does
        // the t91 upsert synchronously and leaves the optional Slack
        // recovery message as the only fire-and-forget bit, so this
        // adds ~50ms (single Supabase upsert) to the response time.
        await clearSyncErrorState(source);
        return res;
      }
      // Pat 2026-05-08: a 4xx/5xx response is a silent failure as far
      // as the wrapper is concerned — handler returned a Response, didn't
      // throw. Treat it like a throw: post to Slack + write ERROR state.
      // Fixes the May client-ledger case where the route returned a 500
      // from a CSV-fetch error and nothing alerted.
      let body = '';
      try { body = (await res.clone().text()).slice(0, 500); } catch { /* ignore */ }
      const message = `HTTP ${res.status} ${body || res.statusText}`;
      // Awaited for the same reason as above — the ERROR-state write
      // also lives behind this call (via postSyncErrorAlert).
      await postSyncErrorAlert(source, message, Date.now() - start);
      return res;
    } catch (err) {
      const message = (err as { message?: string })?.message ?? String(err);
      await postSyncErrorAlert(source, message, Date.now() - start);
      throw err;
    }
  };
}

/**
 * Wrap a sync function with timing, error handling, and a no-op fallback when
 * Supabase isn't yet configured. Each source pillar calls this from its own
 * cron entry in `vercel.json`.
 *
 * Example (Pillar 1, Meta):
 *   export const GET = () => runSync('meta-ads', async (sb) => {
 *     const insights = await fetchMetaInsights();
 *     const rows = insights.map(mapMetaToAdRow);
 *     const { error } = await sb.from('ads').upsert(rows, { onConflict: 'id' });
 *     if (error) throw error;
 *     return { rowsUpserted: rows.length, rowsSkipped: 0 };
 *   });
 */
export async function runSync(
  source: string,
  fn: (sb: NonNullable<Awaited<ReturnType<typeof getServerSupabaseAsync>>>) => Promise<{
    rowsUpserted: number;
    rowsSkipped: number;
  }>
): Promise<SyncResult> {
  const start = Date.now();
  const sb = await getServerSupabaseAsync();
  if (!sb) {
    return {
      source,
      ok: false,
      rowsUpserted: 0,
      rowsSkipped: 0,
      durationMs: Date.now() - start,
      error: 'Supabase not configured — sync skipped',
    };
  }
  try {
    const { rowsUpserted, rowsSkipped } = await fn(sb);
    // Clear any prior error-state suppression + post recovery if we were failing.
    // Fire-and-forget — never block the successful return on Slack.
    clearSyncErrorState(source).catch(() => {});
    return {
      source,
      ok: true,
      rowsUpserted,
      rowsSkipped,
      durationMs: Date.now() - start,
    };
  } catch (err: unknown) {
    const message = (err as { message?: string })?.message ?? String(err);
    const durationMs = Date.now() - start;
    // Fire-and-forget Slack alert with dedup. Don't let alert-posting block the
    // response, and don't let it throw (already wrapped internally).
    postSyncErrorAlert(source, message, durationMs).catch(() => {});
    return {
      source,
      ok: false,
      rowsUpserted: 0,
      rowsSkipped: 0,
      durationMs,
      error: message,
    };
  }
}
