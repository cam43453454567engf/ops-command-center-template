// POST /api/data/audits/:id/fu-done
//
// One-click follow-up logger. Sets:
//   last_fu_date  = today
//   follow_up_date (Next FU) = tomorrow
//
// Mirrors the "FU done" action on the Hot List dashboard so the closer
// can pound through their Call Taken - Follow Up queue without
// fiddling with date pickers.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'missing_id' }, { status: 400 });

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const today = new Date();
  const tomorrow = new Date(today.getTime() + 86400000);
  const todayIso = today.toISOString().slice(0, 10);
  const tomorrowIso = tomorrow.toISOString().slice(0, 10);

  const { error } = await supa
    .from('t30_ai_roi_audits')
    .update({
      last_fu_date: todayIso,
      follow_up_date: tomorrowIso,
    })
    .eq('id', id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({
    ok: true,
    last_fu_date: todayIso,
    follow_up_date: tomorrowIso,
  });
}
