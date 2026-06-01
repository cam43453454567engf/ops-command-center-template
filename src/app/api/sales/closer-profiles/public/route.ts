// Token-authed read of a single closer profile (name + avatar + offer
// + role). Used by the public /h/<token> share-link header.
//
// GET /api/sales/closer-profiles/public?t=<token>[&closer=<email>]

import { NextRequest, NextResponse } from 'next/server';
import { resolveShareTokenFull } from '@/lib/hotlist/validate-share-token';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { fetchCloserProfiles } from '@/lib/sales/closer-profiles';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const token = url.searchParams.get('t');
  if (!token) return NextResponse.json({ error: 'token required' }, { status: 400 });

  const auth = await resolveShareTokenFull(token);
  if (!auth) return NextResponse.json({ error: 'invalid_token' }, { status: 401 });

  let closerEmail: string;
  if (auth.scope === 'closer') {
    closerEmail = auth.closer_email;
  } else {
    const c = (url.searchParams.get('closer') ?? '').trim();
    if (!c) return NextResponse.json({ error: 'closer required for manager scope' }, { status: 400 });
    closerEmail = c;
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { profiles, schema_missing } = await fetchCloserProfiles(sb, [closerEmail]);
  return NextResponse.json({ profile: profiles.get(closerEmail.toLowerCase()), schema_missing });
}
