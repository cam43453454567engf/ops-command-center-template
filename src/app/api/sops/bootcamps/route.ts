// GET /api/sops/bootcamps?member_id=...
//
// Returns the full bootcamp tree the active team_member should see:
//   - Company Onboarding (always — every role does this)
//   - Their role's named bootcamp (e.g. "Media Buyer Bootcamp")
//
// Each bootcamp comes with:
//   folders: [{ id, name, sort_order, locked, completedCount, totalCount,
//               modules: [{ id, name, sort_order, video_url, video_duration,
//                           sop_link, is_static, completed }] }]
//
// Locking rule (per spec §5): a folder is LOCKED when its sort_order > 1
// AND any module in the previous folder is not yet completed.
//
// CEO sees ALL bootcamps unlocked end-to-end (passes ?ceo=true).

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

interface ModuleRow {
  id: string;
  folder_id: string;
  name: string;
  sort_order: number;
  video_url: string | null;
  video_duration: string | null;
  sop_link: string | null;
  is_static: boolean;
  description: string | null;
}

interface FolderRow {
  id: string;
  bootcamp_id: string;
  name: string;
  sort_order: number;
}

interface BootcampRow {
  id: string;
  name: string;
  slug: string;
  offer: string;
  role: string | null;
  department: string;
  description: string | null;
  ramp_up_days: number | null;
  icon: string;
  color: string;
  sort_order: number;
}

interface MemberRow {
  id: string;
  user_type: string;
  role_id: string | null;
}

interface RoleRow {
  id: string;
  name: string;
  bootcamp_name: string | null;
}

export async function GET(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const memberId = req.nextUrl.searchParams.get('member_id');
  const ceoFlag  = req.nextUrl.searchParams.get('ceo') === 'true';

  // 1. Resolve which bootcamps to return
  let bootcampSlugs: Set<string> | null = null;     // null = return all (CEO mode)
  let activeMember: MemberRow | null = null;
  if (memberId && !ceoFlag) {
    const { data: member } = await supa
      .from('t51_sop_team_members')
      .select('id, user_type, role_id')
      .eq('id', memberId)
      .maybeSingle();
    activeMember = member as MemberRow | null;
    if (activeMember && activeMember.user_type !== 'ceo') {
      bootcampSlugs = new Set<string>(['company-onboarding']);
      if (activeMember.role_id) {
        const { data: role } = await supa
          .from('t50_sop_roles')
          .select('id, name, bootcamp_name')
          .eq('id', activeMember.role_id)
          .maybeSingle();
        const bootcampName = (role as RoleRow | null)?.bootcamp_name;
        if (bootcampName) {
          // Resolve role's bootcamp_name → slug
          const { data: bc } = await supa
            .from('t52_sop_bootcamps')
            .select('slug')
            .eq('name', bootcampName)
            .maybeSingle();
          if (bc?.slug) bootcampSlugs.add(bc.slug);
        }
      }
    }
  }

  // 2. Pull bootcamps (filtered if not CEO)
  let bootcampQuery = supa.from('t52_sop_bootcamps').select('*').order('sort_order');
  if (bootcampSlugs) bootcampQuery = bootcampQuery.in('slug', Array.from(bootcampSlugs));
  const { data: bootcamps, error: bcErr } = await bootcampQuery;
  if (bcErr) return NextResponse.json({ error: bcErr.message }, { status: 500 });
  const bootcampList = (bootcamps ?? []) as BootcampRow[];

  if (bootcampList.length === 0) {
    return NextResponse.json({ bootcamps: [], completions: [] });
  }

  // 3. Folders + modules in one round-trip each
  const bootcampIds = bootcampList.map((b) => b.id);
  const [{ data: folders, error: fErr }, { data: completionsRaw }] = await Promise.all([
    supa.from('t53_sop_bootcamp_folders').select('*').in('bootcamp_id', bootcampIds).order('sort_order'),
    memberId
      ? supa.from('t55_sop_module_completions').select('module_id, completed').eq('team_member_id', memberId).eq('completed', true)
      : Promise.resolve({ data: [] as Array<{ module_id: string; completed: boolean }> }),
  ]);
  if (fErr) return NextResponse.json({ error: fErr.message }, { status: 500 });
  const folderList = (folders ?? []) as FolderRow[];

  const folderIds = folderList.map((f) => f.id);
  const { data: modules, error: mErr } = await supa
    .from('t54_sop_bootcamp_modules')
    .select('*')
    .in('folder_id', folderIds)
    .order('sort_order');
  if (mErr) return NextResponse.json({ error: mErr.message }, { status: 500 });
  const moduleList = (modules ?? []) as ModuleRow[];

  const completedSet = new Set<string>(
    (completionsRaw ?? []).map((c) => c.module_id),
  );

  // 4. Stitch the tree
  const result = bootcampList.map((bc) => {
    const bcFolders = folderList
      .filter((f) => f.bootcamp_id === bc.id)
      .sort((a, b) => a.sort_order - b.sort_order);

    let prevFolderComplete = true;
    const folders = bcFolders.map((folder) => {
      const folderModules = moduleList
        .filter((m) => m.folder_id === folder.id)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((m) => ({
          id: m.id,
          name: m.name,
          sort_order: m.sort_order,
          video_url: m.video_url,
          video_duration: m.video_duration,
          sop_link: m.sop_link,
          is_static: m.is_static,
          description: m.description,
          completed: completedSet.has(m.id),
        }));
      const completedCount = folderModules.filter((m) => m.completed).length;
      const totalCount = folderModules.length;
      const allDone = totalCount > 0 && completedCount === totalCount;
      // CEO sees everything unlocked. Team members face folder-locking.
      const locked = !ceoFlag && !prevFolderComplete && folder.sort_order > 1;
      const next = {
        id: folder.id,
        name: folder.name,
        sort_order: folder.sort_order,
        locked,
        completedCount,
        totalCount,
        modules: folderModules,
      };
      prevFolderComplete = allDone;
      return next;
    });

    const totalModules = folders.reduce((s, f) => s + f.totalCount, 0);
    const doneModules  = folders.reduce((s, f) => s + f.completedCount, 0);

    return {
      id: bc.id,
      name: bc.name,
      slug: bc.slug,
      offer: bc.offer,
      department: bc.department,
      description: bc.description,
      ramp_up_days: bc.ramp_up_days,
      icon: bc.icon,
      color: bc.color,
      sort_order: bc.sort_order,
      totalModules,
      doneModules,
      progressPct: totalModules > 0 ? Math.round((doneModules / totalModules) * 100) : 0,
      folders,
    };
  });

  return NextResponse.json({ bootcamps: result, memberId, ceoMode: ceoFlag });
}
