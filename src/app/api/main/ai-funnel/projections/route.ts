// AI Funnel projections — get/set the 12 input cells that feed the Actuals
// vs Projection view on /ai-funnel.
//
// One row per month (month_year = 'YYYY-MM'). Falls back to PDF-template
// defaults when no row exists, so Pat sees something useful out of
// the box before saving custom targets.
//
// Pat 2026-05-11: GET accepts EITHER ?month_year=YYYY-MM (raw, for the
// edit modal) OR ?from=YYYY-MM-DD&to=YYYY-MM-DD (prorated across whatever
// window the timeframe filter picked).
//
// Pace-through-today (Pat 2026-05-11 #2): in window mode, the effective
// end date is clamped to min(window.to, today_ET). This is what makes the
// variance column meaningful mid-month — comparing actuals at day 11 to a
// full EOM projection always reads "$170k behind on ad spend." With pace
// clamping, the projection becomes "(monthly target) × (11/31)" which
// answers the real question: are we on pace today? Behavior:
//   • Window entirely past   → no clamp, full window projection
//   • Window crosses today   → clamp upper bound to today
//   • Window entirely future → projection = 0 (nothing should have happened)
// Set ?pace=false to disable clamping (see EOM target vs partial actuals).

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export interface AIFunnelProjection {
  month_year: string;
  ad_spend: number;
  total_leads: number;
  booked_calls: number;
  showed_calls: number;
  leads_dqd: number;
  audit_deposits_sold: number;
  onboarding_calls_attended: number;
  full_builds_closed: number;
  avg_deposit_price: number;
  avg_full_build_price: number;
  upfront_cash_pct: number;
  sales_team_comp_pct: number;
  updated_at?: string;
  updated_by?: string;
}

// Defaults from the PDF template — Pat's typical at-capacity month.
function defaults(month_year: string): AIFunnelProjection {
  return {
    month_year,
    ad_spend: 200000,
    total_leads: 1000,
    booked_calls: 600,
    showed_calls: 420,
    leads_dqd: 84,
    audit_deposits_sold: 74,
    onboarding_calls_attended: 60,
    full_builds_closed: 30,
    avg_deposit_price: 1000,
    avg_full_build_price: 20000,
    upfront_cash_pct: 60,
    sales_team_comp_pct: 10,
  };
}

// month_year must be YYYY-MM. Reject anything else so we don't drift.
function isValidMonth(m: string): boolean {
  return /^\d{4}-\d{2}$/.test(m);
}

function isValidDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

// Days in a calendar month (1-indexed month).
function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

// For a window [from..to] (inclusive), return [{month_year, dayCount}, ...]
// with how many days of each month the window covers.
function monthCoverage(from: string, to: string): Array<{ month_year: string; dayCount: number }> {
  const [yF, mF, dF] = from.split('-').map(Number);
  const [yT, mT, dT] = to.split('-').map(Number);
  const start = new Date(Date.UTC(yF, mF - 1, dF));
  const end = new Date(Date.UTC(yT, mT - 1, dT));
  if (end < start) return [];

  const out: Array<{ month_year: string; dayCount: number }> = [];
  const cur = new Date(start);
  while (cur <= end) {
    const y = cur.getUTCFullYear();
    const m = cur.getUTCMonth() + 1;
    const monthEnd = new Date(Date.UTC(y, m - 1, daysInMonth(y, m)));
    const segmentEnd = monthEnd < end ? monthEnd : end;
    const dayCount = Math.round((segmentEnd.getTime() - cur.getTime()) / 86400000) + 1;
    out.push({ month_year: `${y}-${String(m).padStart(2, '0')}`, dayCount });
    cur.setUTCDate(monthEnd.getUTCDate() + 1);
  }
  return out;
}

// Sum two projections with one prorated by `fraction`. Counts/cash are
// additive; prices and percentages are weighted-averaged.
function addProjection(
  acc: AIFunnelProjection,
  src: AIFunnelProjection,
  fraction: number,
  accWeight: number,
): { proj: AIFunnelProjection; nextWeight: number } {
  const w = accWeight + fraction;
  const wAvg = (a: number, b: number) => w === 0 ? 0 : (a * accWeight + b * fraction) / w;
  return {
    proj: {
      month_year: acc.month_year, // primary month for the editor
      ad_spend:                 acc.ad_spend + src.ad_spend * fraction,
      total_leads:              acc.total_leads + src.total_leads * fraction,
      booked_calls:             acc.booked_calls + src.booked_calls * fraction,
      showed_calls:             acc.showed_calls + src.showed_calls * fraction,
      leads_dqd:                acc.leads_dqd + src.leads_dqd * fraction,
      audit_deposits_sold:      acc.audit_deposits_sold + src.audit_deposits_sold * fraction,
      onboarding_calls_attended: acc.onboarding_calls_attended + src.onboarding_calls_attended * fraction,
      full_builds_closed:       acc.full_builds_closed + src.full_builds_closed * fraction,
      // Prices + percentages are intrinsic, not time-additive — weighted-avg.
      avg_deposit_price:        wAvg(acc.avg_deposit_price, src.avg_deposit_price),
      avg_full_build_price:     wAvg(acc.avg_full_build_price, src.avg_full_build_price),
      upfront_cash_pct:         wAvg(acc.upfront_cash_pct, src.upfront_cash_pct),
      sales_team_comp_pct:      wAvg(acc.sales_team_comp_pct, src.sales_team_comp_pct),
    },
    nextWeight: w,
  };
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const month = (url.searchParams.get('month_year') || '').trim();
  const from = (url.searchParams.get('from') || '').trim();
  const to = (url.searchParams.get('to') || '').trim();
  const pace = url.searchParams.get('pace') !== 'false'; // default ON

  // Window mode — prorate across the months the window covers.
  if (from && to && isValidDate(from) && isValidDate(to)) {
    // Pace-through-today: clamp the upper bound to today (ET) so a "full
    // month" window mid-month shows a pace projection, not an EOM target.
    let effectiveTo = to;
    let pacedThroughToday = false;
    if (pace) {
      const todayET = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }))
        .toISOString().slice(0, 10);
      if (to > todayET) {
        // Cap at today only if today is within (or before) the window
        if (from <= todayET) {
          effectiveTo = todayET;
          pacedThroughToday = true;
        } else {
          // Window starts in the future — no projection accumulated yet
          return NextResponse.json({
            projection: { ...defaults(from.slice(0, 7)), ad_spend: 0, total_leads: 0, booked_calls: 0, showed_calls: 0, leads_dqd: 0, audit_deposits_sold: 0, onboarding_calls_attended: 0, full_builds_closed: 0 },
            isDefault: true, window: { from, to }, effectiveTo: from, pacedThroughToday: true,
            primaryMonth: from.slice(0, 7), monthsCovered: [],
          });
        }
      }
    }

    const coverage = monthCoverage(from, effectiveTo);
    if (coverage.length === 0) {
      return NextResponse.json({ error: 'invalid window' }, { status: 400 });
    }

    // Fetch saved projections for any months the window touches.
    const months = coverage.map(c => c.month_year);
    const { data: saved } = await sb
      .from('t31_ai_funnel_projections')
      .select('*')
      .in('month_year', months);
    const savedByMonth = new Map<string, AIFunnelProjection>();
    for (const row of (saved ?? []) as AIFunnelProjection[]) savedByMonth.set(row.month_year, row);

    // Primary month = whichever has the most days in the window (used as
    // the edit-modal target).
    const primary = [...coverage].sort((a, b) => b.dayCount - a.dayCount)[0];
    const primaryMonth = primary.month_year;
    const primaryProjection = savedByMonth.get(primaryMonth) ?? defaults(primaryMonth);

    // Sum across the months proportionally.
    let acc: AIFunnelProjection = {
      ...primaryProjection,
      // Zero out additive counts; we'll add them per-month with weights.
      ad_spend: 0, total_leads: 0, booked_calls: 0, showed_calls: 0, leads_dqd: 0,
      audit_deposits_sold: 0, onboarding_calls_attended: 0, full_builds_closed: 0,
      avg_deposit_price: 0, avg_full_build_price: 0, upfront_cash_pct: 0, sales_team_comp_pct: 0,
    };
    let weight = 0;
    for (const c of coverage) {
      const src = savedByMonth.get(c.month_year) ?? defaults(c.month_year);
      const dim = daysInMonth(Number(c.month_year.slice(0, 4)), Number(c.month_year.slice(5, 7)));
      const fraction = c.dayCount / dim;
      const next = addProjection(acc, src, fraction, weight);
      acc = next.proj;
      weight = next.nextWeight;
    }

    return NextResponse.json({
      projection: acc,
      isDefault: coverage.every(c => !savedByMonth.has(c.month_year)),
      window: { from, to },
      effectiveTo,
      pacedThroughToday,
      primaryMonth,
      monthsCovered: coverage,
    });
  }

  // Single-month mode — for the edit modal.
  if (!isValidMonth(month)) {
    return NextResponse.json({ error: 'month_year=YYYY-MM or from+to required' }, { status: 400 });
  }
  const { data, error } = await sb
    .from('t31_ai_funnel_projections')
    .select('*')
    .eq('month_year', month)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({
    projection: data ?? defaults(month),
    isDefault: !data,
  });
}

// Whitelist of input columns we accept. Anything else is ignored so a
// stray field can't poison the row.
const EDITABLE_FIELDS = [
  'ad_spend', 'total_leads', 'booked_calls', 'showed_calls', 'leads_dqd',
  'audit_deposits_sold', 'onboarding_calls_attended', 'full_builds_closed',
  'avg_deposit_price', 'avg_full_build_price', 'upfront_cash_pct',
  'sales_team_comp_pct',
] as const;

const COUNT_FIELDS = new Set([
  'total_leads', 'booked_calls', 'showed_calls', 'leads_dqd',
  'audit_deposits_sold', 'onboarding_calls_attended', 'full_builds_closed',
]);

// POST accepts EITHER:
//   • Bulk update (modal): { month_year, ad_spend, total_leads, ... }
//     → all 12 fields are written
//   • Single-cell update (inline edit): { month_year, field: 'ad_spend', value: 23000 }
//     → only that one field is written; others remain unchanged
// Pat 2026-05-11: the inline-edit shape was added so the page can save
// per-cell edits without round-tripping every field.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as
    | (Partial<AIFunnelProjection> & { field?: string; value?: number })
    | null;
  if (!body || !body.month_year || !isValidMonth(body.month_year)) {
    return NextResponse.json({ error: 'month_year=YYYY-MM required in body' }, { status: 400 });
  }
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Build the patch — either a single field or all fields.
  const patch: Record<string, unknown> = {
    month_year: body.month_year,
    updated_at: new Date().toISOString(),
    updated_by: (body as { updated_by?: string }).updated_by || 'dashboard',
  };

  if (body.field && typeof body.value === 'number') {
    if (!(EDITABLE_FIELDS as readonly string[]).includes(body.field)) {
      return NextResponse.json({ error: `unknown field "${body.field}"` }, { status: 400 });
    }
    // Pat 2026-05-11 fix: when no row exists yet, an upsert with only
    // the one edited field would let Postgres fill the rest with COLUMN
    // defaults (0 for most). That clobbers the PDF defaults. Backfill the
    // other fields from the saved row (or PDF defaults) so the single-field
    // edit is truly single-field.
    const { data: existing } = await sb
      .from('t31_ai_funnel_projections')
      .select('*')
      .eq('month_year', body.month_year)
      .maybeSingle();
    const base = (existing ?? defaults(body.month_year)) as Record<string, unknown>;
    for (const f of EDITABLE_FIELDS) {
      patch[f] = base[f];
    }
    // Apply the single-field edit on top.
    patch[body.field] = COUNT_FIELDS.has(body.field) ? Math.round(body.value) : body.value;
  } else {
    // Bulk shape — set all 12 fields from body. Missing fields default to
    // the saved row's value (we fetch first to preserve them).
    const { data: existing } = await sb
      .from('t31_ai_funnel_projections')
      .select('*')
      .eq('month_year', body.month_year)
      .maybeSingle();
    for (const f of EDITABLE_FIELDS) {
      const v = (body as Record<string, unknown>)[f];
      if (v !== undefined && v !== null) {
        patch[f] = COUNT_FIELDS.has(f) ? Math.round(Number(v)) : Number(v);
      } else if (existing && (existing as Record<string, unknown>)[f] !== undefined) {
        patch[f] = (existing as Record<string, unknown>)[f];
      }
    }
  }

  const { data, error } = await sb
    .from('t31_ai_funnel_projections')
    .upsert(patch, { onConflict: 'month_year' })
    .select()
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ projection: data, ok: true });
}
