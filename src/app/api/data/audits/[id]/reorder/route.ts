// POST /api/data/audits/:id/reorder
//
// Body: { sort_order: number }
// Sets the row's sort_order to the supplied numeric value. The client is
// responsible for computing the midpoint between neighbours during drag.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'missing_id' }, { status: 400 });

  const body = await req.json().catch(() => null);
  const sort = body && typeof body.sort_order === 'number' ? body.sort_order : null;
  if (sort === null || !Number.isFinite(sort)) {
    return NextResponse.json({ error: 'invalid_sort_order' }, { status: 400 });
  }

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { error } = await supa
    .from('t30_ai_roi_audits')
    .update({ sort_order: sort })
    .eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, sort_order: sort });
}
