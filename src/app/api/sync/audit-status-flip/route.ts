// GET /api/sync/audit-status-flip
//
// Daily cron that auto-progresses the audit pipeline based on time:
//   ROI Audit Call Booked → Call Taken - Follow Up
//   when kickoff_date < today (the call has happened, no closer-action yet).
//
// Closer-driven transitions (→ Closed, → Didn't Close - Lost Deal) stay
// manual — this only handles the time-based handoff so rows don't sit
// on "ROI Audit Call Booked" forever after the call is done.
//
// Schedule: daily at 09:00 UTC (early enough that yesterday's calls are
// already in the past for every closer's timezone).

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { postSyncErrorAlert, clearSyncErrorState } from '@/lib/sync/runner';

export const maxDuration = 60;

// Pat 2026-05-07: inline alert wrapper since the handler takes no
// Request param. Posts to SLACK_OPS_CHANNEL on throw + clears state on
// success — same dedup pipeline as runSync.
export async function POST() {
  const startedAt = Date.now();
  try {
    const res = await handlePost();
    if (res.status >= 200 && res.status < 300) {
      clearSyncErrorState('audit-status-flip').catch(() => {});
    }
    return res;
  } catch (err) {
    const message = (err as { message?: string })?.message ?? String(err);
    postSyncErrorAlert('audit-status-flip', message, Date.now() - startedAt).catch(() => {});
    throw err;
  }
}

async function handlePost() {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const today = new Date().toISOString().slice(0, 10);

  const { data, error } = await supa
    .from('t30_ai_roi_audits')
    .update({ status: 'Call Taken - Follow Up' })
    .eq('status', 'ROI Audit Call Booked')
    .lt('kickoff_date', today)
    .select('id');

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ flipped: (data ?? []).length });
}

export const GET = POST;
