// Token-authed mirror of /api/sales/closes for the public /h/<token>
// closer-share pages so closers can see their own Closes tab without a
// dashboard cookie.
//
// GET /api/sales/closes/public?t=<share_token>&month=YYYY-MM
// Manager scope must also pass &closer=<email> to drill in.

import { NextRequest, NextResponse } from 'next/server';
import { resolveShareTokenFull } from '@/lib/hotlist/validate-share-token';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { computeCloserCloses } from '@/lib/sales/closer-closes';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const token = url.searchParams.get('t');
  const month = url.searchParams.get('month') ?? '';
  if (!token) return NextResponse.json({ error: 'token required' }, { status: 400 });

  const auth = await resolveShareTokenFull(token);
  if (!auth) return NextResponse.json({ error: 'invalid_token' }, { status: 401 });

  let closerEmail: string;
  if (auth.scope === 'closer') {
    closerEmail = auth.closer_email;
  } else {
    const closerParam = (url.searchParams.get('closer') ?? '').trim();
    if (!closerParam) return NextResponse.json({ error: 'closer required for manager scope' }, { status: 400 });
    closerEmail = closerParam;
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const result = await computeCloserCloses(sb, { closerEmail, month });
  return NextResponse.json(result);
}
