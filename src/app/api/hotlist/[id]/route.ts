// PATCH / DELETE for individual hotlist rows.
//
// DELETE soft-archives (sets archived_at) rather than hard-deleting, to
// preserve history. Restore by setting archived_at = null.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const EDITABLE_FIELDS = [
  'name', 'type', 'status', 'offer', 'last_fu', 'next_fu', 'contact_link',
  'offer_doc_link', 'notes', 'offer_pitched', 'deal_value_usd',
  'outreach_sent', 'call_booked', 'post_call_nurture', 'deal_closed',
  'clients_closed', 'starred', 'priority_score', 'photo_url',
  'sort_order', 'archived_at',
] as const;

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const b = body as Record<string, unknown>;
  const update: Record<string, unknown> = {};
  for (const k of EDITABLE_FIELDS) {
    if (k in b) update[k] = b[k];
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
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ person: data });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  const { error } = await sb
    .from('t40_hotlist')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
