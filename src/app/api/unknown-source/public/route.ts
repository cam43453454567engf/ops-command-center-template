/**
 * Public, token-scoped unknown-source lead queue for closers/managers.
 *
 * GET  /api/unknown-source/public?token=<manager-token>
 *   → returns May 2026+ leads where effective source is 'Unknown' or null.
 *     Manager-scope tokens only — closer-scope tokens are 401'd because the
 *     attribution-fix workflow isn't scoped per closer (leads don't belong
 *     to a closer at this stage).
 *
 * POST /api/unknown-source/public
 *   body: { token, lead_id, source }
 *   → upserts an override row in t16_overrides (table_name='t01_leads',
 *     field='source', corrected=<picked>). The dashboard's read path
 *     left-joins overrides so the corrected value wins everywhere.
 *
 * Pat 2026-05-18: mirrors the public needs-review queue at
 * /api/needs-review/public so the sales team can fix lead attribution
 * from a shareable URL without dashboard login.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { resolveShareTokenFull } from '@/lib/hotlist/validate-share-token';

export const dynamic = 'force-dynamic';

// Match the dashboard's SOURCE_OPTIONS exactly — defense in depth so
// arbitrary values can't be written to t16_overrides via this endpoint.
// 'Unknown' is a self-classification: marks the lead as manually reviewed
// (still unknown source) so it drops out of the queue without guessing.
const VALID_SOURCES = new Set([
  'Facebook Ads', 'YouTube', 'Instagram', 'LinkedIn', 'X', 'Referral',
  'Unknown',
]);

const DATE_FLOOR = '2026-05-01';

type LeadRow = {
  id: string;
  date: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  campaign_name: string | null;
  ad_set_name: string | null;
  ad_name: string | null;
  source: string | null;
  contact_link: string | null;
};

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const token = url.searchParams.get('token');
  const resolved = await resolveShareTokenFull(token);
  if (!resolved || resolved.scope !== 'manager') {
    return NextResponse.json({ error: 'invalid_token' }, { status: 401 });
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Pull May+ leads. Fetch a wider window than we'll return so the
  // override-application can filter out leads whose effective source
  // is no longer Unknown (someone already fixed them).
  const { data: leads, error: leadsErr } = await sb
    .from('t01_leads')
    .select('id, date, name, email, phone, campaign_name, ad_set_name, ad_name, source, contact_link')
    .gte('date', DATE_FLOOR)
    .order('date', { ascending: false })
    .limit(2000);
  if (leadsErr) return NextResponse.json({ error: leadsErr.message }, { status: 500 });

  // Pull overrides for these leads. We need both 'source' (to override
  // the raw value) and 'removed_at' (to filter out soft-deleted rows).
  const leadIds = ((leads ?? []) as LeadRow[]).map((l) => l.id);
  if (leadIds.length === 0) {
    return NextResponse.json({ rows: [] });
  }
  const { data: overrides, error: oErr } = await sb
    .from('t16_overrides')
    .select('row_id, field, corrected')
    .eq('table_name', 't01_leads')
    .in('row_id', leadIds)
    .limit(50000);
  if (oErr) return NextResponse.json({ error: oErr.message }, { status: 500 });

  // Index overrides by row_id for O(1) lookup
  const overrideByRow = new Map<string, Record<string, unknown>>();
  for (const o of (overrides ?? [])) {
    const existing = overrideByRow.get(o.row_id) ?? {};
    existing[o.field] = o.corrected;
    overrideByRow.set(o.row_id, existing);
  }

  // Apply overrides + filter:
  //   - drop leads removed via t16_overrides.removed_at
  //   - drop leads with ANY source override (means someone already classified
  //     them — Facebook Ads, Unknown, Referral, etc. — they're "done")
  //   - keep leads where raw source is Unknown / null and untouched
  const result = ((leads ?? []) as LeadRow[])
    .map((l) => {
      const patch = overrideByRow.get(l.id) ?? {};
      const hasSourceOverride = 'source' in patch;
      const removedAt = patch.removed_at ?? null;
      return { lead: l, removedAt, hasSourceOverride };
    })
    .filter((r) => !r.removedAt)
    .filter((r) => !r.hasSourceOverride)
    .filter((r) => r.lead.source === 'Unknown' || !r.lead.source)
    .map((r) => r.lead);

  return NextResponse.json({ rows: result });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as {
    token?: string;
    lead_id?: string;
    source?: string;
    action?: 'classify' | 'delete';
  } | null;
  const token = body?.token;
  const leadId = body?.lead_id;
  const action = body?.action ?? 'classify';
  const source = body?.source;

  if (!leadId) {
    return NextResponse.json({ error: 'lead_id required' }, { status: 400 });
  }

  // Validate per action — classify needs a source, delete doesn't.
  if (action === 'classify') {
    if (!source) {
      return NextResponse.json({ error: 'source required for classify action' }, { status: 400 });
    }
    if (!VALID_SOURCES.has(source)) {
      return NextResponse.json(
        { error: `source must be one of ${Array.from(VALID_SOURCES).join(', ')}` },
        { status: 400 },
      );
    }
  } else if (action !== 'delete') {
    return NextResponse.json({ error: 'action must be classify or delete' }, { status: 400 });
  }

  const resolved = await resolveShareTokenFull(token);
  if (!resolved || resolved.scope !== 'manager') {
    return NextResponse.json({ error: 'invalid_token' }, { status: 401 });
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  if (action === 'delete') {
    // Soft-remove the lead via t16_overrides.removed_at — the dashboard's
    // filterRemoved() in dataSources.ts drops these on every read. Hard
    // delete is intentionally avoided so we keep an audit trail.
    const { error: upErr } = await sb
      .from('t16_overrides')
      .upsert(
        {
          table_name: 't01_leads',
          row_id: leadId,
          field: 'removed_at',
          corrected: new Date().toISOString(),
          edited_by: 'public-share-link-delete',
          edited_at: new Date().toISOString(),
        },
        { onConflict: 'table_name,row_id,field' },
      );
    if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });
    return NextResponse.json({ ok: true, lead_id: leadId, deleted: true });
  }

  // action === 'classify' — write source override.
  // Upsert on (table_name, row_id, field) so re-picking just updates
  // the existing override row instead of duplicating.
  const { error: upErr } = await sb
    .from('t16_overrides')
    .upsert(
      {
        table_name: 't01_leads',
        row_id: leadId,
        field: 'source',
        corrected: source,
        edited_by: source === 'Unknown' ? 'public-share-link-confirm-unknown' : 'public-share-link',
        edited_at: new Date().toISOString(),
      },
      { onConflict: 'table_name,row_id,field' },
    );
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });

  return NextResponse.json({ ok: true, lead_id: leadId, source });
}
