// POST /api/sops/ongoing — create a new SOP in the directory.
//
// (Listing is handled by /api/sops/data which returns roles + members
// + ongoing + vault in one round-trip — no need for a separate GET
// here. Phase 4 just adds the write side.)

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { pickFields, SOP_ONGOING_FIELDS } from '@/lib/sop/admin';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const row = pickFields(body, SOP_ONGOING_FIELDS);

  // Required fields
  if (!row.name)       return NextResponse.json({ error: 'name_required' },       { status: 400 });
  if (!row.department) return NextResponse.json({ error: 'department_required' }, { status: 400 });
  if (!row.offer)      row.offer = 'all';

  const { data, error } = await supa.from('t56_sop_ongoing').insert(row).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, row: data });
}
