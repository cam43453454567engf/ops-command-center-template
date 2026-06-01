/**
 * Plausible-range definitions for dashboard metrics.
 *
 * Pat 2026-05-17 (data-quality Rule 4). The May 17 incident showed
 * /ai-funnel a $1,148/booked-call number when reality was $208 — and
 * the dashboard rendered $1,148 as if it were any other number. A
 * self-respecting metric system would have said "expected $180-$340 —
 * INVESTIGATE." This module is that self-respect.
 *
 * Each metric has a `plausibleRange` (low, high) inside which values
 * render normally, and an `outlierMessage` shown when the number falls
 * outside. UI components wrap headline metrics with <MetricWithRange/>
 * which displays the warning inline.
 *
 * Ranges are conservative — they're sanity-checks, not targets.
 * Anything inside the range is "not obviously broken." Outside is
 * "something may be wrong; investigate before trusting."
 *
 * Add new metrics here as we wire them. The list of currently-checked
 * metrics is intentionally short — every range needs a real human
 * estimate of "what would be obviously wrong" before it's added.
 */

export interface MetricRange {
  key: string;                          // unique identifier
  label: string;                        // human-readable name
  plausibleLow: number;
  plausibleHigh: number;
  unit: 'currency' | 'percent' | 'count' | 'ratio';
  rationale: string;                    // why this is the range (audit trail)
}

export const METRIC_RANGES: Record<string, MetricRange> = {
  ai_funnel_cac_paid_meta: {
    key: 'ai_funnel_cac_paid_meta',
    label: 'AI Funnel Cost per Booked Call (paid Meta)',
    plausibleLow: 100,
    plausibleHigh: 500,
    unit: 'currency',
    rationale:
      '2026-05-17: 90-day rolling avg was $213 per attribution. Below $100 is suspiciously cheap (likely undercounting ad spend or double-counting bookings); above $500 is suspiciously expensive (likely missing bookings, as we saw at $1,148 on 2026-05-17 — the incident this range is calibrated to catch).',
  },
  combined_show_rate: {
    key: 'combined_show_rate',
    label: 'Combined Show Rate',
    plausibleLow: 40,
    plausibleHigh: 95,
    unit: 'percent',
    rationale:
      'Healthy AI/Pro Plan funnels run 60-80%. Below 40% is alarming; above 95% means either no-shows aren\'t being tracked or the denominator is wrong.',
  },
  combined_close_rate: {
    key: 'combined_close_rate',
    label: 'Combined Close Rate',
    plausibleLow: 10,
    plausibleHigh: 55,
    unit: 'percent',
    rationale:
      'Closer leaderboards range 15-40%. Below 10% suggests miscounting either showed or closed; above 55% is exceptional and worth verifying.',
  },
  weekly_new_cash: {
    key: 'weekly_new_cash',
    label: 'Weekly New Cash',
    plausibleLow: 20000,
    plausibleHigh: 250000,
    unit: 'currency',
    rationale:
      '2026 trailing-12-week range: $40k–$180k/week. Below $20k flags a likely AR/new-cash classification bug; above $250k is a great week worth double-checking against Whop UI.',
  },
  weekly_total_expenses: {
    key: 'weekly_total_expenses',
    label: 'Weekly Total Expenses',
    plausibleLow: 30000,
    plausibleHigh: 150000,
    unit: 'currency',
    rationale:
      'Mercury monthly run-rate divided by 4.33 sits in $50k–$90k. Outside $30k–$150k usually means a status-filter bug (failed transactions counted) or a missing category.',
  },
  refund_rate: {
    key: 'refund_rate',
    label: 'Refund Rate',
    plausibleLow: 0,
    plausibleHigh: 10,
    unit: 'percent',
    rationale:
      'Historical refund rate is 2-6%. Above 10% indicates a real product/process problem (or a misclassification dumping non-refunds into the refund bucket).',
  },
};

export interface RangeAssessment {
  status: 'ok' | 'low' | 'high' | 'unknown';
  message: string | null;
  range: MetricRange | null;
}

export function assessMetric(key: string, value: number | null | undefined): RangeAssessment {
  const range = METRIC_RANGES[key];
  if (!range) return { status: 'unknown', message: null, range: null };
  if (value === null || value === undefined || Number.isNaN(value)) {
    return { status: 'unknown', message: null, range };
  }
  if (value < range.plausibleLow) {
    return {
      status: 'low',
      message: `expected ≥ ${range.plausibleLow}; below the plausible range — verify the data source`,
      range,
    };
  }
  if (value > range.plausibleHigh) {
    return {
      status: 'high',
      message: `expected ≤ ${range.plausibleHigh}; above the plausible range — verify the data source`,
      range,
    };
  }
  return { status: 'ok', message: null, range };
}

/** Format a value according to its unit. Mirrors the format helpers
 *  used in /week + /ai-funnel so warning strings match the headline. */
export function formatForRange(value: number, unit: MetricRange['unit']): string {
  switch (unit) {
    case 'currency':
      return value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
    case 'percent':
      return `${value.toFixed(0)}%`;
    case 'count':
      return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
    case 'ratio':
      return value.toFixed(2);
  }
}
