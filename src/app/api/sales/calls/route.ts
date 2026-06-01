// Per-call grading list + create.
//
// GET  /api/sales/calls?rep=&band=&outcome=&from=&to=
// POST /api/sales/calls  { ... upsert payload ... }
//
// Cookie-auth only. AI-generated scores (when the worker lands) will
// POST through this same endpoint with scored_by='claude'.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import {
  listCallScores, upsertCallScore,
  type GradeBand, type CallOutcome,
} from '@/lib/sales/call-scores';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const result = await listCallScores(sb, {
    rep_email: url.searchParams.get('rep') ?? undefined,
    band: (url.searchParams.get('band') as GradeBand) ?? undefined,
    outcome: (url.searchParams.get('outcome') as CallOutcome) ?? undefined,
    from: url.searchParams.get('from') ?? undefined,
    to: url.searchParams.get('to') ?? undefined,
  });
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (!body.call_date || !body.rep_name) {
    return NextResponse.json({ error: 'call_date + rep_name required' }, { status: 400 });
  }
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const r = await upsertCallScore(sb, body);
  if (!r.ok) {
    return NextResponse.json(
      { error: r.error, schema_missing: r.schema_missing },
      { status: r.schema_missing ? 503 : 500 },
    );
  }
  return NextResponse.json({ row: r.row });
}
