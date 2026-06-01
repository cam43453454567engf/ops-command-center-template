// Hourly cron — find action items that have flipped overdue and Slack
// the team so closers actually act on them. Without this, the 48h
// check-in mechanic only works if closers remember to open the
// dashboard and see the red badge.
//
// Idempotency: each action item gets pinged exactly once. We flip its
// status from 'open' → 'overdue' after sending; subsequent runs skip
// rows already at 'overdue'.
//
// Channel: SLACK_CHANNEL_COACHING_OVERDUE if set, else falls back to
// SLACK_CHANNEL_EODS (existing team operational channel). If neither
// is set, the route logs and returns OK without posting (safe deploy).
//
// Auth: this route is in PUBLIC_PATHS (under /api/sync) via Vercel
// Cron. Wrap in runSync for the standard logging + error envelope.

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { sendSlackAlert } from '@/lib/notifications/slack';
import { fetchCloserProfiles, deriveFullName } from '@/lib/sales/closer-profiles';

export const dynamic = 'force-dynamic';

interface OverdueItem {
  id: string;
  closer_email: string;
  description: string;
  due_at: string;
  coaching_log_id: string | null;
}

export async function GET() {
  return runCheck();
}
export async function POST() {
  return runCheck();
}

async function runCheck() {
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ ok: false, error: 'supabase_not_configured' }, { status: 500 });

  const nowIso = new Date().toISOString();

  // 1. Find items past their due date but still flagged 'open'. These
  //    are the ones we haven't notified about yet.
  const { data: rows, error } = await sb
    .from('t63_action_items')
    .select('id, closer_email, description, due_at, coaching_log_id')
    .eq('status', 'open')
    .lt('due_at', nowIso)
    .limit(200);
  if (error) {
    // Schema not applied yet — bail quietly so the cron doesn't error-spam.
    const msg = (error.message || '').toLowerCase();
    if (msg.includes('does not exist') || msg.includes('schema cache')) {
      return NextResponse.json({ ok: true, note: 'schema_missing', notified: 0 });
    }
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  const overdue = (rows ?? []) as OverdueItem[];
  if (overdue.length === 0) {
    return NextResponse.json({ ok: true, notified: 0 });
  }

  // 2. Group by closer so each closer gets one digest, not N pings.
  const byCloser = new Map<string, OverdueItem[]>();
  for (const r of overdue) {
    const e = r.closer_email.toLowerCase();
    const bucket = byCloser.get(e) ?? [];
    bucket.push(r);
    byCloser.set(e, bucket);
  }

  // 3. Resolve full names for nicer messages.
  const { profiles } = await fetchCloserProfiles(sb, Array.from(byCloser.keys()));

  // 4. Post one Slack message per closer, then flip their items to 'overdue'
  //    so we don't re-notify next hour.
  const channel = process.env.SLACK_CHANNEL_COACHING_OVERDUE || process.env.SLACK_CHANNEL_EODS;
  let notified = 0;
  let posted = 0;
  for (const [email, items] of byCloser.entries()) {
    const p = profiles.get(email);
    const name = p?.full_name ?? deriveFullName(email);
    const lines = items.map(it => `  • ${it.description}`).join('\n');
    const msg =
      `:rotating_light: *${name}* — ${items.length} coaching action item${items.length === 1 ? '' : 's'} past the 48h check-in:\n` +
      `${lines}\n` +
      `Check in or mark implemented in the dashboard: <https://your-dashboard.vercel.app/sales/team/${slugify(email)}|Open profile>`;

    let slackOk = true;
    if (channel) {
      slackOk = await sendSlackAlert(msg, channel);
      if (slackOk) posted++;
    } else {
      console.warn('[coaching-overdue] no channel configured — would post:', msg);
    }

    // Flip status whether or not Slack delivered — surfacing in the UI
    // still matters, and a transient Slack outage shouldn't queue up
    // infinite re-pings. If Slack truly fails the team-level Slack alert
    // path will already be flagging via existing monitors.
    const ids = items.map(it => it.id);
    const { error: upErr } = await sb
      .from('t63_action_items')
      .update({ status: 'overdue', updated_at: nowIso })
      .in('id', ids);
    if (!upErr) notified += ids.length;
  }

  return NextResponse.json({
    ok: true,
    notified,
    posted,
    closers: byCloser.size,
    channel: channel || null,
  });
}

function slugify(email: string): string {
  return email.toLowerCase().split('@')[0].replace(/\./g, '-');
}
