// GET /api/sync/audit-prep-alert
//
// Hourly cron: finds t30_ai_roi_audits rows where the kickoff is happening
// in ~24h AND the AI engineer hasn't posted the ROI report yet
// (roi_report_url IS NULL). Posts a single Slack reminder per row, then
// stamps prep_alert_sent_at so we never double-notify.
//
// Window: kickoff_date in [today + 1 day, today + 1 day]. Because we only
// store the date (not the time), we fire the alert ~24h before the date,
// not before the exact start time. Run hourly so even bookings created
// same-day get a reminder if there's still 24+ hours of lead time.

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { postMessage } from '@/lib/bot/slack';
import { postSyncErrorAlert, clearSyncErrorState } from '@/lib/sync/runner';

export const maxDuration = 60;

const DEPOSIT_CHANNEL = process.env.SLACK_AUDIT_DEPOSIT_CHANNEL ?? 'YOUR_SLACK_CHANNEL_ID';

interface AuditRow {
  id: string;
  client_name: string;
  email: string;
  kickoff_date: string;
  closer: string | null;
}

// Pat 2026-05-07: inline alert wrapper since the handler takes no
// Request param. Posts to SLACK_OPS_CHANNEL on throw + clears state on
// success — same dedup pipeline as runSync.
export async function POST() {
  const startedAt = Date.now();
  try {
    const res = await handlePost();
    if (res.status >= 200 && res.status < 300) {
      clearSyncErrorState('audit-prep-alert').catch(() => {});
    }
    return res;
  } catch (err) {
    const message = (err as { message?: string })?.message ?? String(err);
    postSyncErrorAlert('audit-prep-alert', message, Date.now() - startedAt).catch(() => {});
    throw err;
  }
}

async function handlePost() {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // "Tomorrow" in UTC. The kickoff_date column is a DATE, so window comparison
  // is exact-day equality.
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const { data, error } = await supa
    .from('t30_ai_roi_audits')
    .select('id, client_name, email, kickoff_date, closer')
    .eq('kickoff_date', tomorrow)
    .is('roi_report_url', null)
    .is('prep_alert_sent_at', null)
    .neq('status', "Didn't Close - Lost Deal")
    .neq('status', 'Closed');

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = (data ?? []) as AuditRow[];
  if (rows.length === 0) return NextResponse.json({ alerted: 0, skipped: 'no_rows' });

  let alerted = 0;
  for (const row of rows) {
    const text =
      `:warning: *AI ROI Audit prep needed (24h)* — \`${row.client_name}\` (${row.email})\n` +
      `Kickoff is *${row.kickoff_date}*. The closer must have these in hand 24h before:\n` +
      `• ROI Report & Pricing Tool URL\n` +
      `• Agent Breakdown / pricing tier\n` +
      (row.closer ? `\nClosing rep: *${row.closer}*\n` : '') +
      `\n<https://your-dashboard.vercel.app/audits|Paste the doc URLs in the dashboard>`;

    try {
      const res = await postMessage({ channel: DEPOSIT_CHANNEL, text });
      if (res.ok) {
        await supa
          .from('t30_ai_roi_audits')
          .update({ prep_alert_sent_at: new Date().toISOString() })
          .eq('id', row.id);
        alerted++;
      }
    } catch (e) {
      console.error('[audit-prep-alert] slack failed:', e);
    }
  }

  return NextResponse.json({ alerted, candidates: rows.length });
}

export const GET = POST;
