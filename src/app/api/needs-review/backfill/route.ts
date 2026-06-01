/**
 * Backfill endpoint for needs-review bookings that lost their manual
 * classification to the enrich-cron bug (Pat 2026-05-22).
 *
 * The bug: /api/needs-review/public POST and /api/booking/update-status
 * POST both wrote status without the `MANUAL_LOCK` prefix in
 * call_outcome_details. The hourly enrich cron only respects rows whose
 * details start with that prefix — so within an hour, every manual
 * submission got reverted to "Needs Review" and the audit trail was
 * cleared (enrich nulls call_outcome_details on every status change).
 *
 * Both POST handlers are fixed forward. This endpoint covers the past:
 *
 *   GET  → list rows currently in "Needs Review" that look like enrich
 *          fallback victims (no signal, no Grain, no GHL). These are the
 *          rows the team likely already classified but had blown away.
 *          Use it to identify what needs redoing.
 *
 *   POST → body: { rows: [{ id, status }, ...] }
 *          Bulk-applies each ruling with the MANUAL_LOCK prefix so the
 *          enrich cron leaves them alone. Use this if you can reconstruct
 *          the team's intended status from Vercel logs / Slack notes.
 *          Status values must match the public route's VALID_STATUSES.
 *
 * Pat-only — gated on the manager share token so it's not internet-
 * accessible. Use the same token as /h/<token>/needs-review.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { resolveShareTokenFull } from '@/lib/hotlist/validate-share-token';

export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set([
  'Showed',
  'No Showed',
  'Rescheduled',
  'Cancelled',
  'Cancelled (by invitee)',
  'Cancelled (by team)',
  'Removed (not a lead)',
]);

// Matches the explanation enrich writes when it falls through to its
// Step-5 "no signal" branch. Rows with this explanation + status =
// "Needs Review" + null details are the most likely victims of the
// pre-fix bug — they hold no signal of their own, so the team had to
// classify them manually and then enrich nuked it.
const ENRICH_FALLBACK_SIG = 'manual resolution required';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const token = url.searchParams.get('token');
  const resolved = await resolveShareTokenFull(token);
  if (!resolved || resolved.scope !== 'manager') {
    return NextResponse.json({ error: 'invalid_token_or_scope' }, { status: 401 });
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Pull every needs-review row from the backlog floor onward. Filter
  // client-side for the enrich-fallback signature so we don't depend on
  // exact-string matching in PostgREST.
  const BACKLOG_FLOOR = '2026-05-01';
  const { data, error } = await sb
    .from('t03_bookings')
    .select('id, date_booked_for, name, email, closer_assigned, calendar, event_name, offer, status, call_outcome_explanation, call_outcome_details, updated_at')
    .eq('status', 'Needs Review')
    .gte('date_booked_for', BACKLOG_FLOOR)
    .lt('date_booked_for', new Date().toISOString())
    .order('updated_at', { ascending: false })
    .limit(500);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  type Row = {
    id: string;
    date_booked_for: string;
    name: string | null;
    email: string;
    closer_assigned: string | null;
    calendar: string | null;
    event_name: string | null;
    offer: string | null;
    status: string | null;
    call_outcome_explanation: string | null;
    call_outcome_details: string | null;
    updated_at: string | null;
  };
  const rows = (data ?? []) as Row[];
  const likelyVictims = rows.filter(r =>
    (r.call_outcome_explanation ?? '').toLowerCase().includes(ENRICH_FALLBACK_SIG) &&
    !(r.call_outcome_details ?? '').startsWith('MANUAL_LOCK'),
  );

  return NextResponse.json({
    total_needs_review: rows.length,
    likely_victims: likelyVictims.length,
    rows: likelyVictims.map(r => ({
      id: r.id,
      name: r.name,
      email: r.email,
      closer_assigned: r.closer_assigned,
      date_booked_for: r.date_booked_for,
      event_name: r.event_name,
      last_enrich_explanation: r.call_outcome_explanation,
      updated_at: r.updated_at,
    })),
  });
}

interface BackfillRow {
  id: string;
  status: string;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as
    | { token?: string; rows?: BackfillRow[] }
    | null;
  const token = body?.token;
  const resolved = await resolveShareTokenFull(token);
  if (!resolved || resolved.scope !== 'manager') {
    return NextResponse.json({ error: 'invalid_token_or_scope' }, { status: 401 });
  }
  const rows = body?.rows;
  if (!Array.isArray(rows) || rows.length === 0) {
    return NextResponse.json({ error: 'rows[] required' }, { status: 400 });
  }
  for (const r of rows) {
    if (!r.id || !r.status) {
      return NextResponse.json({ error: `each row needs id + status — got ${JSON.stringify(r)}` }, { status: 400 });
    }
    if (!VALID_STATUSES.has(r.status)) {
      return NextResponse.json({ error: `invalid status: ${r.status}` }, { status: 400 });
    }
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  let applied = 0;
  let skipped = 0;
  const errors: Array<{ id: string; error: string }> = [];
  const ts = new Date().toISOString();

  for (const r of rows) {
    // Skip rows that are already MANUAL_LOCK'd — don't overwrite a fresh
    // ruling with a backfill from older logs.
    const { data: existing } = await sb
      .from('t03_bookings')
      .select('id, call_outcome_details')
      .eq('id', r.id)
      .maybeSingle();
    if (!existing) {
      errors.push({ id: r.id, error: 'not_found' });
      continue;
    }
    const existingDetails = (existing as { call_outcome_details?: string | null }).call_outcome_details ?? '';
    if (existingDetails.startsWith('MANUAL_LOCK')) {
      skipped++;
      continue;
    }
    const { error: updErr } = await sb
      .from('t03_bookings')
      .update({
        status: r.status,
        call_outcome_details: `MANUAL_LOCK: ${r.status} — backfilled at ${ts}`,
        updated_at: ts,
      })
      .eq('id', r.id);
    if (updErr) {
      errors.push({ id: r.id, error: updErr.message });
    } else {
      applied++;
    }
  }

  return NextResponse.json({ ok: true, applied, skipped, errors });
}
