// GET /api/sops/data
//
// Returns everything the SOP Library page needs in one round-trip:
//   • roles (for the role-switcher)
//   • team_members (for the role-switcher avatars + which member is active)
//   • ongoing SOPs (the flat directory)
//   • CEO vault (only included when ?include_ceo=true so non-CEO views
//     never even receive the data — defense in depth)
//
// Filtering by team-member role happens client-side because the cost
// of sending all SOPs is trivial (49 rows) and the filter logic
// (visible_departments + offers) is light. If the table grows past a
// few hundred rows we'll move filtering to the server.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const includeCeo = req.nextUrl.searchParams.get('include_ceo') === 'true';

  const [rolesRes, membersRes, ongoingRes, vaultRes] = await Promise.all([
    supa.from('t50_sop_roles').select('*').order('name'),
    supa.from('t51_sop_team_members').select('*').order('user_type', { ascending: false }).order('name'),
    supa.from('t56_sop_ongoing').select('*').order('department').order('name'),
    includeCeo
      ? supa.from('t57_sop_ceo_vault').select('*').order('sort_order')
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (rolesRes.error)   return NextResponse.json({ error: rolesRes.error.message },   { status: 500 });
  if (membersRes.error) return NextResponse.json({ error: membersRes.error.message }, { status: 500 });
  if (ongoingRes.error) return NextResponse.json({ error: ongoingRes.error.message }, { status: 500 });

  return NextResponse.json({
    roles:        rolesRes.data ?? [],
    teamMembers:  membersRes.data ?? [],
    ongoingSops:  ongoingRes.data ?? [],
    ceoVault:     'data' in vaultRes ? (vaultRes.data ?? []) : [],
  });
}
