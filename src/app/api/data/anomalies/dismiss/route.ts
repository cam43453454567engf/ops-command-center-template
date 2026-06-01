/**
 * POST /api/data/anomalies/dismiss
 *
 * Body: { dealId: string, reason?: string }
 *
 * Marks a t06_deals_closed or t07_income_processors row as "removed"
 * via t16_overrides (table_name + field='removed_at'). The row stays in
 * the source table for audit/preservation; the anomalies query left-joins
 * the override and filters out anything flagged.
 *
 * Pat 2026-05-18: built so the "Data Anomalies" tab on the Daily
 * Review Queue can have a one-click "Remove issue" action for genuinely
 *-broken entries (empty deal rows, accidental closes, etc.) without
 * touching the upstream Slack data.
 *
 * `dealId` follows the t06-anomalies format:
 *   - `<uuid>`       → t06_deals_closed row
 *   - `t07-<id>`     → t07_income_processors row
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { dealId?: string; reason?: string } | null;
  const dealId = (body?.dealId ?? '').trim();
  const reason = (body?.reason ?? '').trim() || 'Manually dismissed from Daily Review Queue';

  if (!dealId) return NextResponse.json({ error: 'dealId required' }, { status: 400 });

  // Resolve which source table this dealId belongs to
  let tableName: string;
  let rowId: string;
  if (dealId.startsWith('t07-')) {
    tableName = 't07_income_processors';
    rowId = dealId.slice('t07-'.length);
  } else {
    tableName = 't06_deals_closed';
    rowId = dealId;
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Insert override marking the row removed. corrected is jsonb — store
  // the ISO timestamp so downstream readers see WHEN it was dismissed.
  const nowIso = new Date().toISOString();
  const { error } = await sb
    .from('t16_overrides')
    .upsert(
      {
        table_name: tableName,
        row_id: rowId,
        field: 'removed_at',
        corrected: nowIso,
        reason,
        edited_by: 'pat',
        edited_at: nowIso,
      },
      { onConflict: 'table_name,row_id,field' },
    );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, tableName, rowId });
}

export async function DELETE(req: NextRequest) {
  // Restore — removes the override so the row reappears in anomalies
  const url = new URL(req.url);
  const dealId = (url.searchParams.get('dealId') ?? '').trim();
  if (!dealId) return NextResponse.json({ error: 'dealId required' }, { status: 400 });

  let tableName: string;
  let rowId: string;
  if (dealId.startsWith('t07-')) {
    tableName = 't07_income_processors';
    rowId = dealId.slice('t07-'.length);
  } else {
    tableName = 't06_deals_closed';
    rowId = dealId;
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { error } = await sb
    .from('t16_overrides')
    .delete()
    .eq('table_name', tableName)
    .eq('row_id', rowId)
    .eq('field', 'removed_at');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
