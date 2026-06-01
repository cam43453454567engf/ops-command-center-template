/**
 * POST /api/sync/reconcile-csm-upsells
 *
 * One-shot backfill that walks every t23_csm_renewals_upsells row and
 * re-tags the matching t07_income_processors row's payment_type to
 * `upsell_renewal`. Safe to re-run — only touches rows currently
 * bucketed as account_receivable / new_client / other / null. Manual
 * categorizations are preserved.
 *
 * Pat 2026-05-17: Revenue Composition donut on the main dashboard
 * showed $4,416 in upsells for the month while the CSMs had clearly
 * closed more than that — the Whop sync defaults `recurring` billing
 * reasons to `account_receivable`. This script reconciles t07 against
 * the CSM Slack channel (YOUR_SLACK_CHANNEL_ID, parsed into t23) so the donut
 * reflects reality.
 *
 * Also runs automatically at the end of every /api/slack/sync POST so
 * new renewals self-heal without needing a manual trigger.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { reconcileCsmUpsells } from '@/lib/sync/reconcile-csm-upsells';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function run(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) {
    return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  }
  const url = new URL(req.url);
  const windowDays = Number(url.searchParams.get('window_days') ?? '14');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result = await reconcileCsmUpsells(supa as any, { windowDays });
  return NextResponse.json({ ok: true, windowDays, ...result });
}

export async function POST(req: NextRequest) { return run(req); }
export async function GET(req: NextRequest)  { return run(req); }
