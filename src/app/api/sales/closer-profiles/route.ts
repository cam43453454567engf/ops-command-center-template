// Closer profile master record CRUD. Cookie auth.
//
// GET  /api/sales/closer-profiles?closer=<email>   → single profile
// GET  /api/sales/closer-profiles                   → all profiles
// POST /api/sales/closer-profiles                   → upsert one
//   Body: { closer_email, full_name?, avatar_url?, role?, offer?, start_date?, is_active? }

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { fetchCloserProfiles, upsertCloserProfile, deriveFullName } from '@/lib/sales/closer-profiles';
import { requireManagerOrCookie } from '@/lib/auth/manager-or-cookie';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!(await requireManagerOrCookie(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  const closer = (url.searchParams.get('closer') ?? '').trim().toLowerCase();
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  if (closer) {
    const { profiles, schema_missing } = await fetchCloserProfiles(sb, [closer]);
    return NextResponse.json({ profile: profiles.get(closer), schema_missing });
  }
  // List — pull both the master rows AND every closer email we know
  // about in t40_hotlist so the team page sees everyone even before
  // their profile row is created.
  const { data: hotlistRows } = await sb
    .from('t40_hotlist').select('closer_email').is('archived_at', null).limit(5000);
  const emailSet = new Set<string>();
  for (const r of (hotlistRows ?? [])) {
    if (r.closer_email) emailSet.add((r.closer_email as string).toLowerCase());
  }
  const { profiles, schema_missing } = await fetchCloserProfiles(sb, Array.from(emailSet));
  return NextResponse.json({
    profiles: Array.from(profiles.values()),
    schema_missing,
  });
}

export async function POST(req: NextRequest) {
  if (!(await requireManagerOrCookie(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const closer_email = String(body.closer_email ?? '').trim().toLowerCase();
  if (!closer_email) return NextResponse.json({ error: 'closer_email required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const r = await upsertCloserProfile(sb, {
    closer_email,
    full_name: body.full_name ?? deriveFullName(closer_email),
    avatar_url: body.avatar_url ?? null,
    role: body.role ?? 'closer',
    offer: body.offer ?? null,
    start_date: body.start_date ?? null,
    is_active: body.is_active ?? true,
  });
  if (!r.ok) {
    return NextResponse.json(
      { error: r.error, schema_missing: r.schema_missing },
      { status: r.schema_missing ? 503 : 500 },
    );
  }
  return NextResponse.json({ profile: r.profile });
}

export async function DELETE(req: NextRequest) {
  if (!(await requireManagerOrCookie(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  const closer = (url.searchParams.get('closer') ?? '').trim().toLowerCase();
  if (!closer) return NextResponse.json({ error: 'closer required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { error } = await sb.from('t60_closer_profiles').delete().eq('closer_email', closer);
  if (error) {
    const code = error.code || '';
    const msg = (error.message || '').toLowerCase();
    if (code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache')) {
      // Table doesn't exist yet — nothing to delete, treat as success.
      return NextResponse.json({ ok: true, schema_missing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
