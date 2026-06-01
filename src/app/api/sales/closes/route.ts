// Per-closer closes endpoint for the Closer Profile Closes tab.
//
// GET /api/sales/closes?closer=<email>&month=YYYY-MM
//
// Returns the closer's deals from t06_deals_closed for the given month,
// grouped by deal_type (new / renewal / upsell / upgrade / mastermind),
// with a per-deal table and summary cards. Defaults to current month.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { computeCloserCloses } from '@/lib/sales/closer-closes';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const closer = (url.searchParams.get('closer') ?? '').trim();
  const month = (url.searchParams.get('month') ?? '').trim(); // YYYY-MM, optional
  if (!closer) return NextResponse.json({ error: 'closer required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const result = await computeCloserCloses(sb, { closerEmail: closer, month });
  return NextResponse.json(result);
}
