/**
 * Slow-Lead Alert — Pat 2026-05-19, threshold raised to 10 min 2026-05-20.
 *
 * Runs every 5 minutes. Finds leads created 10-25 minutes ago (in
 * Mon-Fri 9am-5pm EST) that the setter team hasn't responded to yet,
 * and posts a single grouped message to #new-leads-and-texts
 * (YOUR_SLACK_CHANNEL_ID) calling them out.
 *
 * Why 10-25 min window:
 *   • <10 min ago → still inside the target SLA, don't ping
 *   • 10-25 min ago → exceeded SLA, worth flagging
 *   • >25 min ago → either already pinged or stale enough that the
 *     setter team has likely been alerted via other means
 *
 * Dedupe — each row gets `slack_notified_at` set when we ping. We
 * never ping the same lead twice. Migration 0083 adds this column.
 *
 * Working hours = Mon-Fri 9am-5pm America/New_York. Outside that
 * window we no-op so the team doesn't get woken up at 3am.
 *
 * Auto-SMS doesn't count — the GHL automation usually fires an
 * outbound SMS within seconds of a lead arriving. That sets
 * first_outbound_call_at and the lead drops out of this query.
 */

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { sendSlackAlert } from '@/lib/notifications/slack';
import {
  fetchFirstOutboundCall,
  isWithinWorkingHours,
} from '@/lib/mappers/ghl';
import { requireEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';
export const maxDuration = 90;

/** Channel for new-leads alerts — per Pat's spec.
 *  Hard-coded since this is a single-purpose route. */
const ALERT_CHANNEL = 'YOUR_SLACK_CHANNEL_ID'; // #new-leads-and-texts

interface LeadRow {
  id: string;
  name: string | null;
  source: string | null;
  offer: string | null;
  created_at: string;
}

export async function GET() {
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const now = new Date();
  // SLA threshold raised to 10 min — see file header.
  const tenMinAgo = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
  const twentyFiveMinAgo = new Date(now.getTime() - 25 * 60 * 1000).toISOString();

  // Pat 2026-05-22: DO NOT short-circuit on cron-run time. A lead
  // created at 4:46 PM EDT would enter the 10-min danger zone at 4:56
  // (cron at 5:00 would have skipped because 17:00 is excluded from
  // working hours by definition). Result: late-afternoon leads were
  // invisible. Now we filter each CANDIDATE lead on whether its own
  // created_at falls in working hours — captures the "lead came in
  // during work, response should have happened during work" intent
  // without losing edge-of-day leads.

  // ── 1. Find leads in the 10-25 min danger zone ──────────────────────
  const { data: candidateLeads, error: leadsErr } = await sb
    .from('t01_leads')
    .select('id, name, source, offer, created_at')
    .gte('created_at', twentyFiveMinAgo)
    .lte('created_at', tenMinAgo)
    .order('created_at', { ascending: true })
    .limit(50);
  if (leadsErr) {
    return NextResponse.json({ error: leadsErr.message }, { status: 500 });
  }
  // Drop leads that were created outside working hours (overnight, weekend).
  // We DO still process leads created in working hours even if the cron
  // is firing slightly past 5 PM EDT — the team is on the hook for those.
  const allCandidates = (candidateLeads ?? []) as LeadRow[];
  const leads = allCandidates.filter(l => isWithinWorkingHours(l.created_at));
  if (leads.length === 0) {
    return NextResponse.json({
      ok: true,
      candidates_raw: allCandidates.length,
      candidates: 0,
      pinged: 0,
      skipped_off_hours: allCandidates.length,
    });
  }

  // ── 2. Drop leads we've already pinged ──────────────────────────────
  // Look up t27 cache rows for these leads — if slack_notified_at is
  // already set, skip. If first_outbound_call_at is already set, also
  // skip (someone responded between cron runs).
  const leadIds = leads.map(l => l.id);
  const { data: cacheRows } = await sb
    .from('t27_speed_to_lead')
    .select('lead_id, first_outbound_call_at, slack_notified_at')
    .in('lead_id', leadIds);
  const cacheByLead = new Map<string, { responded: boolean; pinged: boolean }>();
  for (const r of (cacheRows ?? []) as Array<{
    lead_id: string;
    first_outbound_call_at: string | null;
    slack_notified_at: string | null;
  }>) {
    cacheByLead.set(r.lead_id, {
      responded: r.first_outbound_call_at != null,
      pinged: r.slack_notified_at != null,
    });
  }

  // ── 3. For each candidate, do a LIVE check against GHL ──────────────
  // The 5-min cron tick is faster than the speed-to-lead sync (hourly),
  // so t27 may not have a row yet for the freshest leads. We hit GHL
  // directly with the lead's created_at as the since-filter to confirm
  // there's still no outbound contact.
  const ghlToken = requireEnv('GHL_API_KEY');
  const ghlLocationId = requireEnv('GHL_LOCATION_ID');

  // Build setter ID set (so we don't count closer-replies as "answered").
  // Reuses the t27_ghl_users cache populated by /api/sync/speed-to-lead
  // — avoids a slow live GHL /users call on every 5-min cron tick.
  const setterIds = new Set<string>();
  try {
    const { data: setterProfiles } = await sb
      .from('t60_closer_profiles')
      .select('closer_email')
      .eq('role', 'setter')
      .eq('is_active', true);
    const setterEmails = ((setterProfiles ?? []) as Array<{ closer_email: string }>)
      .map(p => p.closer_email.toLowerCase());
    if (setterEmails.length > 0) {
      const { data: ghlUsers } = await sb
        .from('t27_ghl_users')
        .select('ghl_user_id, email')
        .in('email', setterEmails);
      for (const u of (ghlUsers ?? []) as Array<{ ghl_user_id: string }>) {
        setterIds.add(u.ghl_user_id);
      }
    }
  } catch (e) {
    console.error('[slow-lead-alert] setter id lookup failed:', e);
  }

  const slowLeads: Array<{ lead: LeadRow; minutesAgo: number }> = [];

  for (const lead of leads) {
    const cached = cacheByLead.get(lead.id);
    if (cached?.responded) continue; // someone already replied
    if (cached?.pinged) continue;    // we already pinged this one

    // Live check — is there a real outbound message since lead creation?
    // Auto-SMS counts as a response (it's the first stage of setter
    // pipeline — the channel doesn't need to be a manual call).
    let isSlow = false;
    try {
      const first = await fetchFirstOutboundCall(
        ghlToken,
        ghlLocationId,
        lead.id, // t01_leads.id IS the GHL contact id
        lead.created_at,
      );
      if (!first) {
        // Truly no response yet — slow.
        isSlow = true;
      } else if (first.userId && !setterIds.has(first.userId)) {
        // A closer responded, but no setter has. Per Pat: closer
        // replies don't count toward setter speed-to-lead. Still slow
        // from the setter's perspective.
        isSlow = true;
      }
    } catch (e) {
      console.error(`[slow-lead-alert] GHL check failed for ${lead.id}:`, e);
      continue;
    }

    if (!isSlow) continue;
    const minutesAgo = Math.floor((now.getTime() - new Date(lead.created_at).getTime()) / 60000);
    slowLeads.push({ lead, minutesAgo });
  }

  if (slowLeads.length === 0) {
    return NextResponse.json({ ok: true, candidates: leads.length, pinged: 0 });
  }

  // ── 4. Post a single grouped Slack message ──────────────────────────
  const ghlBase = `https://app.gohighlevel.com/v2/location/${ghlLocationId}/contacts/detail/`;
  const lines = slowLeads.map(({ lead, minutesAgo }) => {
    const name = lead.name || '(no name)';
    const src = lead.source ? ` · ${lead.source}` : '';
    const url = ghlBase + lead.id;
    return `• *${name}* — ${minutesAgo} min ago${src} — <${url}|Open in GHL>`;
  });

  const header = slowLeads.length === 1
    ? ':alarm_clock: *Speed-to-lead warning* — 1 lead waiting >10 min'
    : `:alarm_clock: *Speed-to-lead warning* — ${slowLeads.length} leads waiting >10 min`;

  const message = [
    header,
    lines.join('\n'),
    '',
    'Target: setter responds within 10 min. <!here>',
  ].join('\n');

  const sent = await sendSlackAlert(message, ALERT_CHANNEL);

  // ── 5. Mark slack_notified_at so we don't re-ping ───────────────────
  if (sent) {
    const nowIso = now.toISOString();
    // Upsert — cache row may not exist for very fresh leads. Use the
    // lead_id PK + the bare-minimum required NOT NULL columns.
    const upserts = slowLeads.map(({ lead }) => ({
      lead_id: lead.id,
      ghl_contact_id: lead.id,
      lead_created_at: lead.created_at,
      in_working_hours: true,
      slack_notified_at: nowIso,
    }));
    const { error: upsertErr } = await sb
      .from('t27_speed_to_lead')
      .upsert(upserts, { onConflict: 'lead_id', ignoreDuplicates: false });
    if (upsertErr) {
      console.error('[slow-lead-alert] dedupe upsert failed:', upsertErr.message);
    }
  }

  return NextResponse.json({
    ok: true,
    candidates: leads.length,
    pinged: slowLeads.length,
    slack_ok: sent,
  });
}

// Allow POST too for manual triggering during dev.
export const POST = GET;
