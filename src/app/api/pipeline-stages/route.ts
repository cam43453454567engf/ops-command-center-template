/**
 * GET /api/pipeline-stages?program=AI%20Installation
 *
 * Pat 2026-05-17 (Rule 5). Returns the ordered list of funnel
 * stages for a program. Replaces tribal knowledge ("the funnel is
 * paid Meta → intro → strategy → close") with a queryable contract
 * that the dashboard reads from.
 *
 * When you add a new stage (e.g. a 30-min audit upgrade call), you
 * insert a row into t25_pipeline_stages. Pages that consume this
 * endpoint pick it up automatically.
 *
 * Returns: { stages: [{ id, program, stage_order, label, stage_type }] }
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const program = url.searchParams.get('program');

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  let q = supa
    .from('t25_pipeline_stages')
    .select('id, program, stage_order, label, stage_type, active')
    .eq('active', true)
    .order('program', { ascending: true })
    .order('stage_order', { ascending: true });
  if (program) q = q.eq('program', program);

  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ stages: data ?? [] });
}
