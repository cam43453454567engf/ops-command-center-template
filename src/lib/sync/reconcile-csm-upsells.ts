/**
 * Cross-reference t23_csm_renewals_upsells (parsed from the CSM Slack
 * channel YOUR_SLACK_CHANNEL_ID) against t07_income_processors and re-tag any
 * t07 row that was auto-bucketed as `account_receivable` / `new_client`
 * / `other` but is actually a renewal or upsell that the CSM just
 * posted about.
 *
 * Pat 2026-05-17:
 *   The Revenue Composition donut on the main dashboard was showing
 *   only $4,416 in upsells for the month, which is wildly wrong. Root
 *   cause: Whop reports renewal payments with billing_reason='recurring'
 *   when the customer renews on the same product/subscription, so the
 *   income sync's heuristic mis-buckets them as `account_receivable`.
 *   The CSMs post the actual upsell/renewal closes to Slack — that's
 *   our ground truth.
 *
 * Match rules
 * -----------
 * For each t23 row we look up t07 rows where:
 *   - lowercased trimmed email matches (the strongest signal — Whop +
 *     CSM-typed emails almost always agree)
 *   - status = 'paid'
 *   - date within ±14 days of the t23 post date (CSMs usually post
 *     within a week of the money landing, but give a buffer)
 *   - current payment_type IN {'account_receivable','new_client','other','',null}
 *     — we never overwrite an already-correct or manually-corrected tag
 *
 * If multiple t07 rows match, we take the one whose `final_amount`
 * (or `amount`) is closest to the t23 `cash_collected`. If t23
 * `cash_collected` is 0 we update the single closest-by-date row.
 *
 * The new payment_type is always `upsell_renewal` — t07's vocabulary
 * collapses renewal/upsell/upgrade into a single bucket; the t23 row
 * preserves the fine-grained deal_type for reporting.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

type T23Row = {
  id: string;
  date: string;            // YYYY-MM-DD
  client_email: string | null;
  client_name: string | null;
  cash_collected: number | string | null;
  deal_type: string | null;
};

type T07Row = {
  id: string;
  date: string;
  email: string | null;
  name: string | null;
  amount: number | string | null;
  final_amount: number | string | null;
  payment_type: string | null;
  status: string | null;
};

const RECLASSIFIABLE = new Set(['account_receivable', 'new_client', 'other', '', null as unknown as string]);

function isReclassifiable(pt: string | null): boolean {
  const v = (pt ?? '').trim().toLowerCase();
  return RECLASSIFIABLE.has(v) || v === '';
}

function isoOffset(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface ReconcileResult {
  t23Considered: number;
  t07Reclassified: number;
  skippedAlreadyTagged: number;
  skippedNoMatch: number;
  skippedNoEmail: number;
  errors: string[];
  // Sample of what we touched — handy for the response payload.
  examples: Array<{
    t07Id: string;
    email: string;
    fromPt: string | null;
    toPt: string;
    amount: number;
    date: string;
    dealType: string | null;
  }>;
}

export async function reconcileCsmUpsells(
  supa: SupabaseClient,
  opts: { t23Rows?: T23Row[]; windowDays?: number } = {},
): Promise<ReconcileResult> {
  const windowDays = opts.windowDays ?? 14;
  const result: ReconcileResult = {
    t23Considered: 0,
    t07Reclassified: 0,
    skippedAlreadyTagged: 0,
    skippedNoMatch: 0,
    skippedNoEmail: 0,
    errors: [],
    examples: [],
  };

  // If caller didn't hand us a list, pull every t23 row. Bounded by the
  // table size which is tiny (one row per Slack message).
  let t23: T23Row[];
  if (opts.t23Rows && opts.t23Rows.length) {
    t23 = opts.t23Rows;
  } else {
    const { data, error } = await supa
      .from('t23_csm_renewals_upsells')
      .select('id, date, client_email, client_name, cash_collected, deal_type')
      .limit(10000);
    if (error) {
      result.errors.push(`t23 fetch: ${error.message}`);
      return result;
    }
    t23 = (data ?? []) as T23Row[];
  }
  result.t23Considered = t23.length;

  for (const r of t23) {
    const email = (r.client_email ?? '').trim().toLowerCase();
    if (!email) {
      result.skippedNoEmail += 1;
      continue;
    }
    const from = isoOffset(r.date, -windowDays);
    const to = isoOffset(r.date, +windowDays);
    const cashTarget = Number(r.cash_collected ?? 0);

    const { data: candidates, error } = await supa
      .from('t07_income_processors')
      .select('id, date, email, name, amount, final_amount, payment_type, status')
      .ilike('email', email) // case-insensitive exact match (no wildcards in `email`)
      .eq('status', 'paid')
      .gte('date', from)
      .lte('date', to)
      .limit(50);
    if (error) {
      result.errors.push(`t07 query for ${email}: ${error.message}`);
      continue;
    }
    const rows = (candidates ?? []) as T07Row[];
    if (rows.length === 0) {
      result.skippedNoMatch += 1;
      continue;
    }

    // Filter to rows we're allowed to touch.
    const touchable = rows.filter((row) => isReclassifiable(row.payment_type));
    if (touchable.length === 0) {
      result.skippedAlreadyTagged += 1;
      continue;
    }

    // Pick the best candidate. Prefer closest amount when t23 has a cash
    // figure; otherwise closest date.
    let best: T07Row = touchable[0];
    if (cashTarget > 0) {
      let bestDelta = Infinity;
      for (const row of touchable) {
        const amt = Number(row.final_amount ?? row.amount ?? 0);
        const delta = Math.abs(amt - cashTarget);
        if (delta < bestDelta) { bestDelta = delta; best = row; }
      }
    } else {
      let bestDelta = Infinity;
      for (const row of touchable) {
        const delta = Math.abs(new Date(row.date).getTime() - new Date(r.date).getTime());
        if (delta < bestDelta) { bestDelta = delta; best = row; }
      }
    }

    const newPt = 'upsell_renewal';
    const { error: upErr } = await supa
      .from('t07_income_processors')
      .update({ payment_type: newPt, updated_at: new Date().toISOString() })
      .eq('id', best.id);
    if (upErr) {
      result.errors.push(`t07 update ${best.id}: ${upErr.message}`);
      continue;
    }
    result.t07Reclassified += 1;
    if (result.examples.length < 20) {
      result.examples.push({
        t07Id: best.id,
        email,
        fromPt: best.payment_type,
        toPt: newPt,
        amount: Number(best.final_amount ?? best.amount ?? 0),
        date: best.date,
        dealType: r.deal_type,
      });
    }
  }

  return result;
}
