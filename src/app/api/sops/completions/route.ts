// POST /api/sops/completions          — toggle a module's completion for a team_member
// GET  /api/sops/completions?member_id — list a team_member's completions
//
// Body for POST:
//   { team_member_id: string, module_id: string, completed?: boolean }
// If `completed` is omitted, toggles. Idempotent (upsert on the unique
// (team_member_id, module_id) constraint set in 0045_sop_library_schema.sql).

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const memberId = req.nextUrl.searchParams.get('member_id');
  if (!memberId) return NextResponse.json({ error: 'member_id_required' }, { status: 400 });

  const { data, error } = await supa
    .from('t55_sop_module_completions')
    .select('id, module_id, completed, completed_date')
    .eq('team_member_id', memberId)
    .eq('completed', true);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ completions: data ?? [] });
}

export async function POST(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const body = await req.json().catch(() => null) as {
    team_member_id?: string;
    module_id?: string;
    completed?: boolean;
  } | null;
  if (!body?.team_member_id || !body?.module_id) {
    return NextResponse.json({ error: 'team_member_id_and_module_id_required' }, { status: 400 });
  }

  // Look up existing row to support toggle when `completed` is omitted
  let nextCompleted: boolean;
  if (typeof body.completed === 'boolean') {
    nextCompleted = body.completed;
  } else {
    const { data: existing } = await supa
      .from('t55_sop_module_completions')
      .select('completed')
      .eq('team_member_id', body.team_member_id)
      .eq('module_id', body.module_id)
      .maybeSingle();
    nextCompleted = !(existing?.completed ?? false);
  }

  const row = {
    team_member_id: body.team_member_id,
    module_id:      body.module_id,
    completed:      nextCompleted,
    completed_date: nextCompleted ? new Date().toISOString().slice(0, 10) : null,
  };

  // Upsert on the unique (team_member_id, module_id) constraint
  const { data, error } = await supa
    .from('t55_sop_module_completions')
    .upsert(row, { onConflict: 'team_member_id,module_id' })
    .select('id, module_id, completed, completed_date')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, completion: data });
}
