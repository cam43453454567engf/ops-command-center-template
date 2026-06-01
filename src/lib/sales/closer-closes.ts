// Shared computation for /api/sales/closes (cookie auth) and
// /api/sales/closes/public (token auth). Pulls t06_deals_closed rows for a
// given closer + month and shapes them into:
//   - per-deal table
//   - per-deal-type summary (new / renewal / upsell / upgrade / mastermind)
//
// Matches the closer-stats normalization (lowercase, strip
// @acme.example.com, collapse separators) so name-vs-email mismatches
// in source data don't drop deals.

import type { SupabaseClient } from '@supabase/supabase-js';

export type DealType = 'new' | 'renewal' | 'upsell' | 'upgrade' | 'mastermind' | 'other';

export interface CloseRow {
  id: string;
  date_closed: string;
  name: string | null;
  email: string | null;
  offer: string | null;
  deal_type: DealType;
  cash_collected: number;
  contracted_revenue: number;
  source: string | null;
  payment_structure: string | null;
  sales_call_recording: string | null;
  why_they_bought: string | null;
  ghl_contact_id: string | null;
  slack_ts: string | null;
}

export interface ClosesSummary {
  total_deals: number;
  total_cash: number;
  total_contracted: number;
  by_type: Record<DealType, { count: number; cash: number; contracted: number }>;
}

export interface ClosesResponse {
  closer_email: string;
  month: string;
  range: { start: string; end: string };
  summary: ClosesSummary;
  deals: CloseRow[];
}

function normCloserKey(s: string | null | undefined): string {
  if (!s) return '';
  let v = s.toLowerCase().trim();
  v = v.replace(/@acme\.example\.com$/, '');
  v = v.replace(/[._-]/g, ' ').replace(/\s+/g, ' ').trim();
  return v;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

/**
 * Returns the [start, end] dates (inclusive, ISO YYYY-MM-DD) of the given
 * YYYY-MM month string. Falls back to current month on parse fail.
 */
function monthRange(month: string): { start: string; end: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  const now = new Date();
  const year = m ? Number(m[1]) : now.getFullYear();
  const mon = m ? Number(m[2]) - 1 : now.getMonth();
  const start = new Date(year, mon, 1);
  const end = new Date(year, mon + 1, 0); // last day of month
  const iso = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return { start: iso(start), end: iso(end) };
}

const DEAL_TYPES: DealType[] = ['new', 'renewal', 'upsell', 'upgrade', 'mastermind', 'other'];

function normaliseDealType(raw: string | null | undefined): DealType {
  if (!raw) return 'other';
  const v = raw.toLowerCase().trim();
  if (v === 'new' || v === 'new_client' || v === 'new client') return 'new';
  if (v === 'renewal' || v === 'renew') return 'renewal';
  if (v === 'upsell' || v === 'cross-sell' || v === 'crosssell') return 'upsell';
  if (v === 'upgrade') return 'upgrade';
  if (v === 'mastermind' || v === 'mm') return 'mastermind';
  return 'other';
}

export async function computeCloserCloses(
  sb: SupabaseClient,
  opts: { closerEmail: string; month?: string },
): Promise<ClosesResponse> {
  const month = opts.month && /^\d{4}-\d{2}$/.test(opts.month) ? opts.month : currentMonth();
  const { start, end } = monthRange(month);

  // Pat 2026-05-18: column is `payment_plan` not `payment_structure`.
  // PostgREST silently 400-ed on the bad column → page showed 0 closes
  // for closers who actually had deals (Riley had 5 deals worth $43k
  // in May invisible behind this bug).
  const { data: rows, error } = await sb
    .from('t06_deals_closed')
    .select(
      'id, date_closed, name, email, offer, deal_type, cash_collected, contracted_revenue, source, closer, payment_plan, sales_call_recording, why_they_bought, ghl_contact_id, slack_ts',
    )
    .gte('date_closed', start)
    .lte('date_closed', end)
    .order('date_closed', { ascending: false })
    .limit(5000);
  if (error) {
    console.error('[closer-closes] t06_deals_closed query error:', error.message);
  }

  const closerKey = normCloserKey(opts.closerEmail);
  const closerFirstName = closerKey.split(' ')[0] ?? '';

  const filtered = ((rows ?? []) as Array<Record<string, unknown>>).filter((r) => {
    const k = normCloserKey(r.closer as string);
    if (!k) return false;
    if (k === closerKey) return true;
    if (closerFirstName && k === closerFirstName) return true;
    // Reciprocal first-name match (see closer-projections for the why)
    const kFirst = k.split(' ')[0];
    if (closerFirstName && kFirst === closerFirstName) return true;
    return false;
  });

  const deals: CloseRow[] = filtered.map((r) => ({
    id: String(r.id ?? ''),
    date_closed: String(r.date_closed ?? ''),
    name: (r.name as string) ?? null,
    email: (r.email as string) ?? null,
    offer: (r.offer as string) ?? null,
    deal_type: normaliseDealType(r.deal_type as string),
    cash_collected: Number(r.cash_collected ?? 0),
    contracted_revenue: Number(r.contracted_revenue ?? 0),
    source: (r.source as string) ?? null,
    payment_structure: (r.payment_plan as string) ?? null,
    sales_call_recording: (r.sales_call_recording as string) ?? null,
    why_they_bought: (r.why_they_bought as string) ?? null,
    ghl_contact_id: (r.ghl_contact_id as string) ?? null,
    slack_ts: (r.slack_ts as string) ?? null,
  }));

  const by_type = DEAL_TYPES.reduce((acc, t) => {
    acc[t] = { count: 0, cash: 0, contracted: 0 };
    return acc;
  }, {} as ClosesSummary['by_type']);

  let total_cash = 0;
  let total_contracted = 0;
  for (const d of deals) {
    by_type[d.deal_type].count += 1;
    by_type[d.deal_type].cash += d.cash_collected;
    by_type[d.deal_type].contracted += d.contracted_revenue;
    total_cash += d.cash_collected;
    total_contracted += d.contracted_revenue;
  }

  return {
    closer_email: opts.closerEmail,
    month,
    range: { start, end },
    summary: {
      total_deals: deals.length,
      total_cash,
      total_contracted,
      by_type,
    },
    deals,
  };
}
