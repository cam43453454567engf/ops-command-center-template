// POST /api/sops/team-members — add a team member manually (for cases
// where the operator wants to seed a member directly rather than via
// the invite flow).

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { pickFields, SOP_TEAM_MEMBER_FIELDS } from '@/lib/sop/admin';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const row = pickFields(body, SOP_TEAM_MEMBER_FIELDS);

  if (!row.name)  return NextResponse.json({ error: 'name_required' },  { status: 400 });
  if (!row.email) return NextResponse.json({ error: 'email_required' }, { status: 400 });
  if (!row.user_type) row.user_type = 'team_member';
  if (!row.status)    row.status    = 'active';

  const { data, error } = await supa.from('t51_sop_team_members').insert(row).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, row: data });
}
