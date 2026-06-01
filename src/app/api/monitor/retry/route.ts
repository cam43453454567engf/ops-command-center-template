import { NextResponse } from 'next/server';

// Manual sync re-trigger. The dashboard banner + system-health page hit this
// when Pat wants to kick a stalled sync without leaving the dashboard /
// SSHing into Vercel logs / waiting for the next cron tick.
//
// Maps a logical `source` (the same name used in t91_monitor_state /
// withSyncAlerts) to its cron URL. Fetches the cron URL server-side and
// proxies the JSON response back so the UI can show the result inline.
//
// Only whitelisted sources are runnable. New crons added to vercel.json
// MUST be added here too — better to fail closed than to expose every
// internal route as a fire-by-name endpoint.
//
// IMPORTANT: this endpoint runs the same handler the cron runs, so any
// withSyncAlerts wrapping fires normally — failures still hit Slack and
// state still gets written to t91_monitor_state.

export const maxDuration = 300;

// Map of t91_monitor_state key (table or sync:source) → cron-friendly URL.
// For data-table rows we use the table name (e.g. t01_leads); for sync-error
// rows we use the source name (e.g. slack, eod-reports). Both forms accept
// query strings exactly as they appear in vercel.json so retries match the
// cron's lookback window.
const RETRY_MAP: Record<string, string> = {
  // Data tables — map to the sync that writes them
  t01_leads:                  '/api/sync/ghl',
  t02_ads:                    '/api/sync/meta',
  t03_bookings:               '/api/sync/bookings',
  // 2026-05-08: t04 now fed by Fathom, not Grain.
  t04_call_recordings:        '/api/sync/fathom?lookback_days=4',
  t05_eod_reports:            '/api/sync/eod-reports?hours=24',
  t06_deals_closed:           '/api/sync/deals',
  t07_income_processors:      '/api/sync/income',
  t08_expenses:               '/api/sync/expenses',
  t_client_ledger:            '/api/sync/client-ledger',
  t12_content_youtube:        '/api/sync/youtube',
  t13_content_instagram:      '/api/sync/instagram',
  t18_manychat_leads:         '/api/sync/manychat',
  t19_payment_notis:          '/api/slack/sync?hours=48',
  t20_slack_new_clients:      '/api/slack/sync?hours=48',

  // Sync sources — re-run the route directly
  ghl:                        '/api/sync/ghl',
  meta:                       '/api/sync/meta',
  bookings:                   '/api/sync/bookings',
  grain:                      '/api/sync/grain',
  fathom:                     '/api/sync/fathom',
  'eod-reports':              '/api/sync/eod-reports?hours=24',
  deals:                      '/api/sync/deals',
  income:                     '/api/sync/income',
  expenses:                   '/api/sync/expenses',
  'client-ledger':            '/api/sync/client-ledger',
  youtube:                    '/api/sync/youtube',
  instagram:                  '/api/sync/instagram',
  manychat:                   '/api/sync/manychat',
  slack:                      '/api/slack/sync?hours=48',
  'payment-log':              '/api/sync/payment-log',
  'bookings-enrich':          '/api/sync/bookings/enrich',
  'bookings-details':         '/api/sync/bookings/details?max=50',
  'bookings-qa':              '/api/sync/bookings/qa',
  'scoring-calls':            '/api/scoring/calls?max=20',
  'backfill-closer-assigned': '/api/backfill/closer-assigned',
  'audit-kickoffs':           '/api/sync/audit-kickoffs',
  'audit-prep-alert':         '/api/sync/audit-prep-alert',
  'audit-status-flip':        '/api/sync/audit-status-flip',
  'audit-objection-fill':     '/api/sync/audit-objection-fill',
  'audit-closures':           '/api/sync/audit-closures',
};

export async function POST(req: Request) {
  let body: { source?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* allow empty body for GET/POST without payload */
  }
  const source = body.source ?? new URL(req.url).searchParams.get('source') ?? '';

  const path = RETRY_MAP[source];
  if (!path) {
    return NextResponse.json(
      { error: `Unknown source "${source}". Add it to RETRY_MAP if it should be runnable.` },
      { status: 400 },
    );
  }

  // Build absolute URL from the incoming request so we work in dev (localhost)
  // and on Vercel (any deployment URL) without an env var.
  const target = new URL(path, req.url).toString();
  const startedAt = Date.now();

  try {
    const res = await fetch(target, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    });
    const text = await res.text();
    let json: unknown = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }

    return NextResponse.json({
      source,
      target: path,
      status: res.status,
      ok: res.ok,
      durationMs: Date.now() - startedAt,
      response: json ?? text,
    }, { status: res.ok ? 200 : 502 });
  } catch (err) {
    const message = (err as { message?: string })?.message ?? String(err);
    return NextResponse.json(
      { source, target: path, error: message, durationMs: Date.now() - startedAt },
      { status: 502 },
    );
  }
}

export const GET = POST;
