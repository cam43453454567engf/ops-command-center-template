// GET /api/data/audits/metrics
//
// Top-strip performance metrics for the AI ROI Audit pipeline. All
// computed on the fly from t30_ai_roi_audits — no caching needed at this
// volume.
//
// Returns:
//   showRate           = audit calls actually taken / audit calls booked
//   closeRate          = closed / audit calls taken
//   avgBuildPrice      = avg build_value over closed deals
//   avgUpfrontCashPct  = avg cash_collected / build_value over closed deals
//   avgSalesCycleDays  = avg date_closed - audit_date over closed deals
//   counts             = { total, booked, taken, closed }
//
// Definitions:
//   booked  = kickoff_date IS NOT NULL OR status = 'ROI Audit Call Booked'
//   taken   = status IN ('Call Taken - Follow Up', 'Closed',
//             'Didn''t Close - Lost Deal')
//   closed  = status = 'Closed'

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

interface Row {
  status: string;
  kickoff_date: string | null;
  audit_date: string | null;
  date_closed: string | null;
  build_value: number | string | null;
  cash_collected: number | string | null;
}

export async function GET() {
  const supa = await getServerSupabaseAsync();
  if (!supa) {
    return NextResponse.json({ configured: false });
  }

  const { data, error } = await supa
    .from('t30_ai_roi_audits')
    .select('status, kickoff_date, audit_date, date_closed, build_value, cash_collected')
    .limit(2000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = (data ?? []) as Row[];
  const total = rows.length;

  const booked = rows.filter((r) =>
    r.kickoff_date != null || r.status === 'ROI Audit Call Booked' || r.status === 'Call Taken - Follow Up' || r.status === 'Closed' || r.status === "Didn't Close - Lost Deal",
  ).length;

  const taken = rows.filter((r) =>
    r.status === 'Call Taken - Follow Up' || r.status === 'Closed' || r.status === "Didn't Close - Lost Deal",
  ).length;

  const closedRows = rows.filter((r) => r.status === 'Closed');
  const closed = closedRows.length;

  const showRate  = booked > 0 ? taken / booked : 0;
  const closeRate = taken > 0 ? closed / taken : 0;

  // Build-price average — only over closed rows with a numeric build_value
  const buildPrices: number[] = [];
  const upfrontPcts: number[] = [];
  const cycleDays: number[] = [];
  for (const r of closedRows) {
    const bv = r.build_value != null ? Number(r.build_value) : NaN;
    const cc = r.cash_collected != null ? Number(r.cash_collected) : NaN;
    if (Number.isFinite(bv) && bv > 0) buildPrices.push(bv);
    if (Number.isFinite(bv) && bv > 0 && Number.isFinite(cc) && cc >= 0) {
      upfrontPcts.push(Math.min(1, cc / bv));
    }
    if (r.date_closed && r.audit_date) {
      const a = new Date(r.audit_date + 'T00:00:00').getTime();
      const c = new Date(r.date_closed + 'T00:00:00').getTime();
      const days = Math.round((c - a) / 86400000);
      if (days >= 0) cycleDays.push(days);
    }
  }

  const avg = (xs: number[]) => xs.length === 0 ? 0 : xs.reduce((s, v) => s + v, 0) / xs.length;

  return NextResponse.json({
    configured: true,
    showRate,
    closeRate,
    avgBuildPrice: avg(buildPrices),
    avgUpfrontCashPct: avg(upfrontPcts),
    avgSalesCycleDays: avg(cycleDays),
    counts: { total, booked, taken, closed },
  });
}
