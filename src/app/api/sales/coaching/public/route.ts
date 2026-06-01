// Token-authed mirror of /api/sales/coaching. Closer-scope tokens see
// (and can check in on) their own coaching; manager-scope drills in.
//
// Permissions:
//   GET    - both scopes
//   POST   - manager-scope only (closers don't write their own logs)
//   PATCH  - both scopes can update action items on their own row
//            (closer-scope is locked to its own closer_email; manager-
//            scope must pass closer_email matching the &closer= query)

import { NextRequest, NextResponse } from 'next/server';
import { resolveShareTokenFull } from '@/lib/hotlist/validate-share-token';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import {
  fetchCoaching, createCoachingLog, updateActionItem,
  updateCoachingLog, deleteCoachingLog,
} from '@/lib/sales/closer-coaching';

export const dynamic = 'force-dynamic';

async function resolveAuth(token: string | null, closerParam: string | null) {
  if (!token) return { error: 'token required', status: 400 } as const;
  const auth = await resolveShareTokenFull(token);
  if (!auth) return { error: 'invalid_token', status: 401 } as const;
  if (auth.scope === 'closer') {
    return { closerEmail: auth.closer_email, scope: 'closer' as const };
  }
  const closer = (closerParam ?? '').trim();
  if (!closer) return { error: 'closer required for manager scope', status: 400 } as const;
  return { closerEmail: closer, scope: 'manager' as const };
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const auth = await resolveAuth(url.searchParams.get('t'), url.searchParams.get('closer'));
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const result = await fetchCoaching(sb, { closerEmail: auth.closerEmail });
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const auth = await resolveAuth(url.searchParams.get('t'), url.searchParams.get('closer'));
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (auth.scope !== 'manager') {
    return NextResponse.json({ error: 'only manager scope can create coaching logs' }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  if (!body.call_date) return NextResponse.json({ error: 'call_date required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const r = await createCoachingLog(sb, {
    closer_email: auth.closerEmail,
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
    coached_by: 'manager',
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

// PATCH dispatches by body shape (same as the internal route):
//   - action_item_id  → both scopes can update items on their own row
//   - log_id          → MANAGER scope only (closers shouldn't edit
//                       their own grade)
export async function PATCH(req: NextRequest) {
  const url = new URL(req.url);
  const auth = await resolveAuth(url.searchParams.get('t'), url.searchParams.get('closer'));
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => ({}));
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  if (body.action_item_id) {
    const r = await updateActionItem(sb, {
      id: body.action_item_id,
      closer_email: auth.closerEmail, // scope-guarded
      status: body.status,
      check_in_note: body.check_in_note,
      description: body.description,
      due_at: body.due_at,
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (body.log_id) {
    if (auth.scope !== 'manager') {
      return NextResponse.json({ error: 'only manager scope can edit coaching logs' }, { status: 403 });
    }
    const r = await updateCoachingLog(sb, {
      id: body.log_id,
      closer_email: auth.closerEmail,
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

// DELETE a coaching log — manager-scope only. Closers can't nuke their
// own coaching record.
//   DELETE /api/sales/coaching/public?t=<token>&closer=<email>&log_id=<uuid>
export async function DELETE(req: NextRequest) {
  const url = new URL(req.url);
  const auth = await resolveAuth(url.searchParams.get('t'), url.searchParams.get('closer'));
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (auth.scope !== 'manager') {
    return NextResponse.json({ error: 'only manager scope can delete coaching logs' }, { status: 403 });
  }

  const log_id = (url.searchParams.get('log_id') ?? '').trim();
  if (!log_id) return NextResponse.json({ error: 'log_id required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const r = await deleteCoachingLog(sb, { id: log_id, closer_email: auth.closerEmail });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });
  return NextResponse.json({ ok: true });
}
