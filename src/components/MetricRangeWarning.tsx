'use client';

/**
 * Inline warning badge for metrics that fall outside their plausible
 * range. Rendered next to (or under) a headline number whenever
 * assessMetric() returns status='low' or 'high'.
 *
 * Pat 2026-05-17 (Rule 4). The May 17 incident was the dashboard
 * showing a 5.5× wrong number with zero context. This component is the
 * minimum bar for "context": if the number looks unreasonable, say so
 * inline, point at the expected range, suggest investigating.
 */

import { AlertTriangle } from 'lucide-react';
import { assessMetric, formatForRange } from '@/lib/metric-ranges';

export interface MetricRangeWarningProps {
  /** The metric key from METRIC_RANGES — e.g. 'ai_funnel_cac_paid_meta'. */
  metricKey: string;
  /** The current value to assess. */
  value: number | null | undefined;
  /** Render style. 'inline' shows a small pill; 'banner' shows a full row. */
  variant?: 'inline' | 'banner';
}

export function MetricRangeWarning({ metricKey, value, variant = 'inline' }: MetricRangeWarningProps) {
  const a = assessMetric(metricKey, value);
  if (a.status === 'ok' || a.status === 'unknown' || !a.range) return null;

  const expected = `${formatForRange(a.range.plausibleLow, a.range.unit)} – ${formatForRange(a.range.plausibleHigh, a.range.unit)}`;
  const direction = a.status === 'low' ? 'below' : 'above';

  if (variant === 'banner') {
    return (
      <div className="mt-2 bg-amber-950/30 border border-amber-700/40 rounded px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
        <AlertTriangle size={14} className="text-amber-300 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold">
            {direction === 'above' ? '↑' : '↓'} {a.range.label} is outside plausible range
          </div>
          <div className="text-amber-300/80 mt-0.5">
            Expected {expected} · investigate before trusting.{' '}
            <span className="text-amber-300/50 italic">Rationale: {a.range.rationale}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="inline-flex items-center gap-1 text-[10px] text-amber-300 ml-2"
      title={`Outside plausible range (${expected}). ${a.range.rationale}`}
    >
      <AlertTriangle size={11} />
      <span>outlier</span>
    </div>
  );
}
