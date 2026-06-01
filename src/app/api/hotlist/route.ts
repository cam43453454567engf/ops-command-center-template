// Hot list — per-closer follow-up tracker.
// closer_email scoping so each closer has their own list. The main
// dashboard renders an overview grouped by closer; the per-closer page
// filters by ?closer=<email>.
//
// Phase 1: internal auth only (Supabase service-role behind the existing
// dashboard auth middleware). Public per-closer share-token access is
// Phase 2 (see t41_hotlist_share_tokens).

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { requireManagerOrCookie } from '@/lib/auth/manager-or-cookie';

export const dynamic = 'force-dynamic';

/** DELETE /api/hotlist?closer=<email> — remove a closer's hot list
 *  entirely. Soft-archives all their rows and revokes their share
 *  token. Pat 2026-05-12 — "make it so I can delete different
 *  tabs on here." */
export async function DELETE(req: NextRequest) {
  if (!(await requireManagerOrCookie(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  const closer = (url.searchParams.get('closer') || '').toLowerCase().trim();
  if (!closer) return NextResponse.json({ error: 'closer required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const now = new Date().toISOString();
  // Soft-archive all rows for this closer.
  const { error: archiveErr } = await sb
    .from('t40_hotlist')
    .update({ archived_at: now })
    .eq('closer_email', closer)
    .is('archived_at', null);
  if (archiveErr) return NextResponse.json({ error: archiveErr.message }, { status: 500 });

  // Revoke the closer's share token (if one exists).
  await sb
    .from('t41_hotlist_share_tokens')
    .update({ revoked_at: now })
    .eq('closer_email', closer)
    .eq('scope', 'closer')
    .is('revoked_at', null);

  return NextResponse.json({ ok: true, closer_email: closer });
}

export async function GET(req: NextRequest) {
  if (!(await requireManagerOrCookie(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  const closer = (url.searchParams.get('closer') || '').toLowerCase().trim();
  const includeArchived = url.searchParams.get('archived') === '1';

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  let q = sb
    .from('t40_hotlist')
    .select('*')
    .order('sort_order', { ascending: true, nullsFirst: false })
    .limit(50000);
  if (closer) q = q.eq('closer_email', closer);
  if (!includeArchived) q = q.is('archived_at', null);

  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Optional: when no closer is specified, also return an aggregated
  // count per closer so the overview page renders fast.
  let summary: Array<{ closer_email: string; total: number; in_flight: number; closed: number }> | undefined;
  if (!closer) {
    const all = (data ?? []) as Array<{ closer_email: string; status: string; archived_at: string | null }>;
    const byCloser = new Map<string, { total: number; in_flight: number; closed: number }>();
    for (const r of all) {
      if (!r.closer_email) continue;
      const cur = byCloser.get(r.closer_email) ?? { total: 0, in_flight: 0, closed: 0 };
      cur.total += 1;
      if (r.status === 'deal_closed') cur.closed += 1;
      else if (r.status !== 'lost') cur.in_flight += 1;
      byCloser.set(r.closer_email, cur);
    }
    summary = Array.from(byCloser.entries())
      .map(([closer_email, v]) => ({ closer_email, ...v }))
      .sort((a, b) => b.in_flight - a.in_flight);
  }

  return NextResponse.json({ people: data ?? [], summary });
}

export async function POST(req: NextRequest) {
  if (!(await requireManagerOrCookie(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const b = body as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) return NextResponse.json({ error: 'name_required' }, { status: 400 });
  const closer = typeof b.closer_email === 'string' ? b.closer_email.trim().toLowerCase() : '';
  if (!closer) return NextResponse.json({ error: 'closer_email_required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const insert: Record<string, unknown> = {
    name,
    closer_email: closer,
    type: b.type ?? 'new_client',
    status: b.status ?? 'called',
    sort_order: Date.now() / 1000,  // seeds at insert time so new rows sort to the end
  };
  for (const k of [
    'last_fu', 'next_fu', 'contact_link', 'offer_doc_link', 'notes',
    'offer_pitched', 'offer', 'deal_value_usd', 'outreach_sent', 'call_booked',
    'post_call_nurture', 'deal_closed', 'clients_closed', 'starred',
    'priority_score', 'photo_url',
  ]) {
    if (k in b) insert[k] = b[k];
  }

  const { data, error } = await sb
    .from('t40_hotlist')
    .insert(insert)
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ person: data });
}
