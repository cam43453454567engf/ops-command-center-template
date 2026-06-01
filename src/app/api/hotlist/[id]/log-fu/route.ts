// POST /api/hotlist/[id]/log-fu — quick "FU done" action.
// Stamps last_fu = today and clears next_fu (caller can choose to set
// a new next_fu via the regular PATCH after).

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  // bump_days = how many days from today to schedule the NEXT follow-up.
  // 0 / null → just stamp last_fu and clear next_fu.
  const body = await req.json().catch(() => null) as { bump_days?: number } | null;
  const bump = Number(body?.bump_days ?? 0);

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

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
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ person: data });
}
