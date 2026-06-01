// Internal coaching endpoint. Cookie auth — only the dashboard team
// (currently just Pat) hits this directly.
//
// GET   /api/sales/coaching?closer=<email>
//   Returns the closer's last 30 coaching logs + open/overdue action items.
//
// POST  /api/sales/coaching
//   Body: { closer_email, call_date, dimension_scores, overall_score,
//           summary, prospect_*, grain_recording_url, call_outcome,
//           action_items? }
//   Creates a coaching log + (optionally) spawns action items.
//
// PATCH /api/sales/coaching
//   Body: { action_item_id, closer_email, status?, check_in_note? }
//   Updates an action item (mark complete, leave a check-in note, etc).

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import {
  fetchCoaching, createCoachingLog, updateActionItem,
  updateCoachingLog, deleteCoachingLog,
} from '@/lib/sales/closer-coaching';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const closer = (url.searchParams.get('closer') ?? '').trim();
  if (!closer) return NextResponse.json({ error: 'closer required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const result = await fetchCoaching(sb, { closerEmail: closer });
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (!body.closer_email || !body.call_date) {
    return NextResponse.json({ error: 'closer_email + call_date required' }, { status: 400 });
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const r = await createCoachingLog(sb, {
    closer_email: body.closer_email,
    call_date: body.call_date,
    prospect_name: body.prospect_name ?? null,
    prospect_email: body.prospect_email ?? null,
    grain_recording_url: body.grain_recording_url ?? null,
    zoom_breakdown_url: body.zoom_breakdown_url ?? null,
    call_outcome: body.call_outcome ?? null,
    overall_score: body.overall_score ?? null,
    dimension_scores: body.dimension_scores ?? {},
    pros: body.pros ?? null,
    feedback: body.feedback ?? null,
    summary: body.summary ?? null,
    coached_by: body.coached_by ?? 'manager',
    action_items: body.action_items ?? [],
  });
  if (!r.ok) {
    return NextResponse.json(
      { error: r.error, schema_missing: r.schema_missing },
      { status: r.schema_missing ? 503 : 500 },
    );
  }
  return NextResponse.json({ ok: true, log_id: r.log_id });
}

// PATCH dispatches on the body shape:
//   - { action_item_id, closer_email, ... }  → update an action item
//   - { log_id, closer_email, ... }          → update a coaching log
export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (!body.closer_email) return NextResponse.json({ error: 'closer_email required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  if (body.action_item_id) {
    const r = await updateActionItem(sb, {
      id: body.action_item_id,
      closer_email: body.closer_email,
      status: body.status,
      check_in_note: body.check_in_note,
      description: body.description,
      due_at: body.due_at,
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (body.log_id) {
    const r = await updateCoachingLog(sb, {
      id: body.log_id,
      closer_email: body.closer_email,
      call_date: body.call_date,
      prospect_name: body.prospect_name,
      prospect_email: body.prospect_email,
      grain_recording_url: body.grain_recording_url,
      zoom_breakdown_url: body.zoom_breakdown_url,
      call_outcome: body.call_outcome,
      overall_score: body.overall_score,
      dimension_scores: body.dimension_scores,
      pros: body.pros,
      feedback: body.feedback,
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'action_item_id or log_id required' }, { status: 400 });
}

// DELETE a coaching log (action items cascade). Cookie-auth only.
//   DELETE /api/sales/coaching?log_id=<uuid>&closer=<email>
export async function DELETE(req: NextRequest) {
  const url = new URL(req.url);
  const log_id = (url.searchParams.get('log_id') ?? '').trim();
  const closer = (url.searchParams.get('closer') ?? '').trim();
  if (!log_id || !closer) {
    return NextResponse.json({ error: 'log_id + closer required' }, { status: 400 });
  }
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const r = await deleteCoachingLog(sb, { id: log_id, closer_email: closer });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });
  return NextResponse.json({ ok: true });
}
