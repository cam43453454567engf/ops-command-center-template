// PATCH  /api/data/audits/:id    — single-cell edits from the inline editor.
//                                   When a doc URL field is set for the first
//                                   time we ALSO post the doc to Slack so the
//                                   sales team sees it without leaving Slack.
// DELETE /api/data/audits/:id    — soft-delete handled at the UI layer; we
//                                   actually delete here.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { postMessage } from '@/lib/bot/slack';

export const dynamic = 'force-dynamic';

const DEPOSIT_CHANNEL = process.env.SLACK_AUDIT_DEPOSIT_CHANNEL ?? 'YOUR_SLACK_CHANNEL_ID';

// Only allow editing this set — protect computed/system columns.
const EDITABLE_FIELDS = new Set([
  'audit_date',
  'client_name',
  'email',
  'phone',
  'closer',
  'tier',
  'build_value',
  'deposit',
  'status',
  'objection',
  'objection_category',
  'decision_maker_present',
  'contract_sent',
  'contract_signed',
  'onboarding_done',
  'kickoff_booked',
  'kickoff_date',
  'kickoff_at',
  'follow_up_date',
  'last_fu_date',
  'date_closed',
  'cash_collected',
  'contracted_revenue',
  'sales_call_link',
  'audit_call_link',
  'onboarding_call_link',
  'roi_report_url',
  'pricing_tier_url',
  'context_notes',
]);

// Notify Slack the FIRST time these get set (transition from null → value).
const NOTIFY_ON_FIRST_SET = new Set(['roi_report_url', 'pricing_tier_url']);

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'missing_id' }, { status: 400 });

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Strip everything that isn't an editable column. Coerce empty strings to
  // null so the UI can clear a field by sending "".
  const update: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    if (!EDITABLE_FIELDS.has(k)) continue;
    update[k] = v === '' ? null : v;
  }
  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'no_editable_fields' }, { status: 400 });
  }

  // Check current state for the "first-set" notification logic.
  const { data: before } = await supa
    .from('t30_ai_roi_audits')
    .select('client_name, email, roi_report_url, pricing_tier_url')
    .eq('id', id)
    .single();

  const { error } = await supa
    .from('t30_ai_roi_audits')
    .update(update)
    .eq('id', id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // First-time-set Slack notify for the AI engineer's docs.
  if (before) {
    for (const field of NOTIFY_ON_FIRST_SET) {
      const wasEmpty = !((before as Record<string, unknown>)[field]);
      const newValue = update[field];
      if (wasEmpty && typeof newValue === 'string' && newValue.length > 0) {
        const label = field === 'roi_report_url'
          ? 'ROI Report & Pricing Tool'
          : 'Agent Breakdown / Pricing Tier';
        try {
          await postMessage({
            channel: DEPOSIT_CHANNEL,
            text:
              `:bookmark_tabs: *${label} ready* — \`${before.client_name}\` (${before.email})\n` +
              `${newValue}`,
          });
        } catch (e) {
          console.error('[audits PATCH] slack notify failed:', e);
        }
      }
    }
  }

  return NextResponse.json({ ok: true, updated: Object.keys(update) });
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'missing_id' }, { status: 400 });

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { error } = await supa
    .from('t30_ai_roi_audits')
    .delete()
    .eq('id', id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
