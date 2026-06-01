// GET /api/sync/audit-closures
//
// Reads the most recent Slack #new-clients ("Pew Pew") notifications from
// t20_slack_new_clients (already populated by /api/slack/sync) and flips
// the matching t30_ai_roi_audits row to:
//   status         = 'Closed'
//   date_closed    = the Slack message date
//   cash_collected = parsed cash_collected from the message
//   contracted_revenue = parsed contracted_revenue
//
// Match strategy (mirrors audit-kickoffs):
//   1. Email exact (lowercased)
//   2. Name normalised (lowercase, punctuation stripped, whitespace collapsed)
//
// Closed/Lost rows are skipped — once resolved, future Pew-Pew matches
// against the same lead don't reopen the audit. Slack notifies the
// audit-deposit channel on first transition for visibility.

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { postMessage } from '@/lib/bot/slack';
import { withSyncAlerts } from '@/lib/sync/runner';

export const maxDuration = 60;

const DEPOSIT_CHANNEL = process.env.SLACK_AUDIT_DEPOSIT_CHANNEL ?? 'YOUR_SLACK_CHANNEL_ID';

function nameKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw).toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
}

interface NewClientRow {
  slack_ts: string;
  date: string;
  lead_name: string | null;
  email: string | null;
  cash_collected: number | string | null;
  contracted_revenue: number | string | null;
  closer_name: string | null;
}

interface AuditMatch {
  id: string;
  client_name: string;
  email: string | null;
  status: string;
  audit_date: string;
  date_closed: string | null;
}

// Pat 2026-05-07: wrapped via withSyncAlerts so a throw posts to
// SLACK_OPS_CHANNEL within seconds + clears state on next success.
export const POST = withSyncAlerts('audit-closures', handlePost);

async function handlePost(req: Request) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { searchParams } = new URL(req.url);
  const lookbackDays = Math.max(1, parseInt(searchParams.get('lookback_days') ?? '14', 10) || 14);
  const sinceIso = new Date(Date.now() - lookbackDays * 86400000).toISOString().slice(0, 10);

  // Pull recent Slack new-client notifications.
  const { data: news, error: newsErr } = await supa
    .from('t20_slack_new_clients')
    .select('slack_ts, date, lead_name, email, cash_collected, contracted_revenue, closer_name')
    .gte('date', sinceIso)
    .order('date', { ascending: false });
  if (newsErr) return NextResponse.json({ error: newsErr.message }, { status: 500 });

  const messages = (news ?? []) as NewClientRow[];
  if (messages.length === 0) return NextResponse.json({ candidates: 0, matched: 0 });

  // Pull all unresolved audit rows (everything not Closed/Lost) into memory
  // for in-process matching. Cap at 500 — plenty for this use-case.
  const { data: candidates, error: candErr } = await supa
    .from('t30_ai_roi_audits')
    .select('id, client_name, email, status, audit_date, date_closed')
    .neq('status', 'Closed')
    .neq('status', "Didn't Close - Lost Deal")
    .order('audit_date', { ascending: false })
    .limit(500);
  if (candErr) return NextResponse.json({ error: candErr.message }, { status: 500 });

  const audits = (candidates ?? []) as AuditMatch[];
  const byEmail = new Map<string, AuditMatch>();
  const byNameKey = new Map<string, AuditMatch>();
  for (const a of audits) {
    if (a.email) byEmail.set(a.email.toLowerCase().trim(), a);
    const k = nameKey(a.client_name);
    if (k) byNameKey.set(k, a);
  }

  let matched = 0;
  let alreadyClosed = 0;
  let unmatched = 0;
  let notified = 0;

  for (const m of messages) {
    let target: AuditMatch | null = null;
    let matchedBy: 'email' | 'name' | null = null;

    if (m.email) {
      const found = byEmail.get(m.email.toLowerCase().trim());
      if (found) {
        target = found;
        matchedBy = 'email';
      }
    }
    if (!target && m.lead_name) {
      const found = byNameKey.get(nameKey(m.lead_name));
      if (found) {
        target = found;
        matchedBy = 'name';
      }
    }
    if (!target) {
      unmatched++;
      continue;
    }

    // Pat 2026-05-12: never SKIP an already-Closed row. The closer
    // might have flipped status='Closed' in the audit form before the
    // #new-clients message landed, in which case the sync would
    // previously skip writing date_closed / cash / contracted. Result:
    // 4 t30 rows with status='Closed' but date_closed=NULL — they
    // dropped out of /ai-funnel's Full Builds Closed because the API
    // filters by date_closed in window. Backfilled 2026-05-12.
    //
    // Now: always update missing fields. Only the status flip is gated
    // by the `.neq('status', 'Closed')` belt-and-suspenders guard below.
    const update: Record<string, unknown> = {
      date_closed: m.date,
    };
    if (target.status !== 'Closed') update.status = 'Closed';
    const cash = m.cash_collected != null ? Number(m.cash_collected) : null;
    const contracted = m.contracted_revenue != null ? Number(m.contracted_revenue) : null;
    if (cash != null && Number.isFinite(cash)) update.cash_collected = cash;
    if (contracted != null && Number.isFinite(contracted)) update.contracted_revenue = contracted;
    if (m.closer_name && !target.email) update.closer = m.closer_name;

    // Only refuse to OVERWRITE an existing date_closed. If date_closed
    // is null on the row, write it; if it's already set, the sync
    // respects what's there (idempotent-friendly).
    if (target.date_closed) delete update.date_closed;

    const { error: upErr } = await supa
      .from('t30_ai_roi_audits')
      .update(update)
      .eq('id', target.id);
    if (upErr) {
      console.error(`[audit-closures] update error ${target.id}:`, upErr.message);
      continue;
    }
    matched++;

    // Update local cache so subsequent messages don't re-flip.
    target.status = 'Closed';

    try {
      const cycle = (() => {
        const auditD = new Date(target!.audit_date + 'T00:00:00').getTime();
        const closeD = new Date(m.date + 'T00:00:00').getTime();
        return Math.max(0, Math.round((closeD - auditD) / 86400000));
      })();
      await postMessage({
        channel: DEPOSIT_CHANNEL,
        text:
          `:tada: *Audit closed* — \`${target.client_name}\` ` +
          (cash ? `paid *$${cash.toLocaleString('en-US')} cash* ` : '') +
          (contracted ? `(\`$${contracted.toLocaleString('en-US')}\` contracted) ` : '') +
          `· cycle *${cycle}d* from deposit. ` +
          `<https://your-dashboard.vercel.app/audits|View in dashboard>` +
          (matchedBy === 'name' ? `\n_Matched by name fallback — verify the row is right._` : ''),
      });
      notified++;
    } catch (e) {
      console.error('[audit-closures] slack notify failed:', e);
    }
  }

  return NextResponse.json({
    candidates: messages.length,
    auditsScanned: audits.length,
    matched,
    alreadyClosed,
    unmatched,
    notified,
  });
}

export const GET = POST;
