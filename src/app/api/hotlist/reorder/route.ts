// POST /api/hotlist/reorder — bulk sort_order update.
// Body: { ids: string[] } — order in array becomes new sort_order (1, 2, 3...).

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  // Accept either {ids} (legacy) or {ordered_ids}.
  const body = await req.json().catch(() => null) as { ids?: string[]; ordered_ids?: string[] } | null;
  const ids = body?.ordered_ids ?? body?.ids;
  if (!ids || !Array.isArray(ids)) {
    return NextResponse.json({ error: 'ordered_ids[] required' }, { status: 400 });
  }
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Step in thousands so future inserts can slot between rows.
  let updated = 0;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!id) continue;
    const { error } = await sb
      .from('t40_hotlist')
      .update({ sort_order: (i + 1) * 1000 })
      .eq('id', id);
    if (!error) updated += 1;
  }
  return NextResponse.json({ ok: true, updated });
}
