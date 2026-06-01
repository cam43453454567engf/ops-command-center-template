// Public hotlist API — token-scoped CRUD for the public /h/<token> page.
//
// Auth: ?t=<token> in query string. Resolved against t41_hotlist_share_tokens.
// All operations are scoped to the closer_email the token belongs to —
// closers can only see / edit / delete their own rows.
//
// GET    /api/hotlist/public?t=…             → list (closer-scoped)
// POST   /api/hotlist/public?t=…             → create
// PATCH  /api/hotlist/public?t=…&id=…        → update row
// DELETE /api/hotlist/public?t=…&id=…        → archive row
// POST   /api/hotlist/public?t=…&id=…&action=log_fu → stamp last_fu=today

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { resolveShareTokenFull, type ResolvedToken } from '@/lib/hotlist/validate-share-token';

export const dynamic = 'force-dynamic';

const EDITABLE = [
  'name', 'type', 'status', 'offer', 'last_fu', 'next_fu', 'contact_link',
  'offer_doc_link', 'notes', 'offer_pitched', 'deal_value_usd',
  'outreach_sent', 'call_booked', 'post_call_nurture', 'deal_closed',
  'clients_closed', 'starred', 'priority_score', 'photo_url',
  'sort_order',
] as const;

async function resolveAuth(req: NextRequest): Promise<ResolvedToken | null> {
  const url = new URL(req.url);
  const token = url.searchParams.get('t');
  return resolveShareTokenFull(token);
}
/** Pick the closer to scope a single-closer operation. For closer-scope
 * tokens this is always the token's closer_email. For manager-scope it's
 * whatever closer= query string says (managers can act on any closer). */
function pickCloser(auth: ResolvedToken, req: NextRequest): string | null {
  if (auth.scope === 'closer') return auth.closer_email;
  const url = new URL(req.url);
  const q = (url.searchParams.get('closer') ?? '').toLowerCase().trim();
  return q || null;
}

export async function GET(req: NextRequest) {
  const auth = await resolveAuth(req);
  if (!auth) return NextResponse.json({ error: 'invalid_token' }, { status: 401 });
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Manager scope. Either return overview summary (no closer= param) or
  // drill into a specific closer (closer=…).
  if (auth.scope === 'manager') {
    const url = new URL(req.url);
    const closerParam = (url.searchParams.get('closer') ?? '').toLowerCase().trim();
    if (closerParam) {
      const { data, error } = await sb
        .from('t40_hotlist')
        .select('*')
        .eq('closer_email', closerParam)
        .is('archived_at', null)
        .order('sort_order', { ascending: true, nullsFirst: false })
        .limit(50000);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ scope: 'manager', closer_email: closerParam, people: data ?? [] });
    }
    // Overview: aggregate counts per closer
    const { data: all, error } = await sb
      .from('t40_hotlist')
      .select('closer_email, status, archived_at')
      .is('archived_at', null);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const rows = (all ?? []) as Array<{ closer_email: string; status: string; archived_at: string | null }>;
    const byCloser = new Map<string, { total: number; in_flight: number; closed: number }>();
    for (const r of rows) {
      if (!r.closer_email) continue;
      const cur = byCloser.get(r.closer_email) ?? { total: 0, in_flight: 0, closed: 0 };
      cur.total += 1;
      if (r.status === 'deal_closed') cur.closed += 1;
      else if (r.status !== 'lost') cur.in_flight += 1;
      byCloser.set(r.closer_email, cur);
    }
    const summary = Array.from(byCloser.entries())
      .map(([closer_email, v]) => ({ closer_email, ...v }))
      .sort((a, b) => b.in_flight - a.in_flight);
    return NextResponse.json({ scope: 'manager', summary });
  }

  // Closer scope. Single closer's list.
  const closer = auth.closer_email;
  const { data, error } = await sb
    .from('t40_hotlist')
    .select('*')
    .eq('closer_email', closer)
    .is('archived_at', null)
    .order('sort_order', { ascending: true, nullsFirst: false })
    .limit(50000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ scope: 'closer', closer_email: closer, people: data ?? [] });
}

export async function POST(req: NextRequest) {
  const auth = await resolveAuth(req);
  if (!auth) return NextResponse.json({ error: 'invalid_token' }, { status: 401 });
  const closer = pickCloser(auth, req);
  if (!closer) return NextResponse.json({ error: 'closer_required_for_manager' }, { status: 400 });
  const url = new URL(req.url);
  const id = url.searchParams.get('id');
  const action = url.searchParams.get('action');

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // log_fu sub-action: stamp last_fu=today + schedule next_fu = today + bump_days
  if (id && action === 'log_fu') {
    const body = await req.json().catch(() => null) as { bump_days?: number } | null;
    const bump = Number(body?.bump_days ?? 0);
    const today = new Date();
    const todayIso = today.toISOString().slice(0, 10);
    let nextIso: string | null = null;
    if (Number.isFinite(bump) && bump > 0) {
      const d = new Date(today);
      d.setDate(d.getDate() + bump);
      nextIso = d.toISOString().slice(0, 10);
    }
    const { data, error } = await sb
      .from('t40_hotlist')
      .update({ last_fu: todayIso, next_fu: nextIso })
      .eq('id', id)
      .eq('closer_email', closer)
      .select('*')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ person: data });
  }

  // reorder sub-action: bulk sort_order update for this closer's rows.
  if (action === 'reorder') {
    const body = await req.json().catch(() => null) as { ordered_ids?: string[]; ids?: string[] } | null;
    const ids = body?.ordered_ids ?? body?.ids;
    if (!ids || !Array.isArray(ids)) return NextResponse.json({ error: 'ordered_ids[] required' }, { status: 400 });
    let updated = 0;
    for (let i = 0; i < ids.length; i++) {
      const rid = ids[i];
      if (!rid) continue;
      const { error } = await sb
        .from('t40_hotlist')
        .update({ sort_order: (i + 1) * 1000 })
        .eq('id', rid)
        .eq('closer_email', closer);
      if (!error) updated += 1;
    }
    return NextResponse.json({ ok: true, updated });
  }

  // Default POST = create new person for this closer
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) return NextResponse.json({ error: 'name_required' }, { status: 400 });
  const insert: Record<string, unknown> = {
    closer_email: closer,
    name,
    type: body?.type ?? 'new_client',
    status: body?.status ?? 'called',
    sort_order: Date.now() / 1000,
  };
  for (const k of EDITABLE) {
    if (body && k in body) insert[k] = body[k];
  }
  const { data, error } = await sb.from('t40_hotlist').insert(insert).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ person: data });
}

export async function PATCH(req: NextRequest) {
  const auth = await resolveAuth(req);
  if (!auth) return NextResponse.json({ error: 'invalid_token' }, { status: 401 });
  const closer = pickCloser(auth, req);
  if (!closer) return NextResponse.json({ error: 'closer_required_for_manager' }, { status: 400 });
  const url = new URL(req.url);
  const id = url.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  const update: Record<string, unknown> = {};
  for (const k of EDITABLE) {
    if (k in body) update[k] = body[k];
  }
  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'no_fields' }, { status: 400 });
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  const { data, error } = await sb
    .from('t40_hotlist')
    .update(update)
    .eq('id', id)
    .eq('closer_email', closer)  // scope to this closer's rows only
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ person: data });
}

export async function DELETE(req: NextRequest) {
  const auth = await resolveAuth(req);
  if (!auth) return NextResponse.json({ error: 'invalid_token' }, { status: 401 });
  const closer = pickCloser(auth, req);
  if (!closer) return NextResponse.json({ error: 'closer_required_for_manager' }, { status: 400 });
  const url = new URL(req.url);
  const id = url.searchParams.get('id');
  const action = url.searchParams.get('action');

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Manager-only sub-action: delete this closer's entire hot list.
  // Soft-archives all their rows + revokes their personal share token.
  // Manager auth only (closer-scope tokens can't delete other closers).
  if (action === 'delete_closer') {
    if (auth.scope !== 'manager') {
      return NextResponse.json({ error: 'manager_scope_required' }, { status: 403 });
    }
    const now = new Date().toISOString();
    const { error: archiveErr } = await sb
      .from('t40_hotlist')
      .update({ archived_at: now })
      .eq('closer_email', closer)
      .is('archived_at', null);
    if (archiveErr) return NextResponse.json({ error: archiveErr.message }, { status: 500 });
    await sb
      .from('t41_hotlist_share_tokens')
      .update({ revoked_at: now })
      .eq('closer_email', closer)
      .eq('scope', 'closer')
      .is('revoked_at', null);
    return NextResponse.json({ ok: true, closer_email: closer });
  }

  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const { error } = await sb
    .from('t40_hotlist')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id)
    .eq('closer_email', closer);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
