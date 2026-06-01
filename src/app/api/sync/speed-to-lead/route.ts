/**
 * Speed-to-Lead sync — Pat 2026-05-19.
 *
 * KPI: minutes from t01_leads.created_at → first outbound CALL placed
 * to that lead's GHL contact, restricted to Mon-Fri 9am-5pm EST.
 * Target: under 10 minutes.
 *
 * This route walks recent t01_leads rows and, for each, looks up the
 * lead's first outbound call via the GHL Conversations API. Results
 * cache in t27_speed_to_lead so the team-page card reads from a
 * single Supabase query instead of fanning out to GHL per render.
 *
 * Runs hourly via Vercel Cron (see vercel.json). Idempotent — only
 * computes rows missing from t27 OR rows that don't yet have a
 * first_outbound_call_at AND were created within the last 24h (might
 * still be called). Older nulls stay null forever.
 *
 * Cron: GET /api/sync/speed-to-lead?max=100&days=30
 *   max:  hard cap on leads processed per run (default 100)
 *   days: lookback window for which leads to consider (default 30)
 *
 * Setter attribution: each outbound call carries a userId — we upsert
 * it into t27_ghl_users so we know who the team is, then attribute by
 * matching that userId on later reads. setter_name is denormalised onto
 * each t27_speed_to_lead row at sync time for fast joins.
 */

import { NextResponse } from 'next/server';
import { runSync } from '@/lib/sync/runner';
import { requireEnv } from '@/lib/env';
import { fetchFirstOutboundCall, isWithinWorkingHours } from '@/lib/mappers/ghl';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

interface LeadRow {
  id: string;
  email: string | null;
  created_at: string;
  source: string | null;
  offer: string | null;
}

interface CachedRow {
  lead_id: string;
  first_outbound_call_at: string | null;
  lead_created_at: string;
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const max = Number(url.searchParams.get('max') ?? 100);
  const days = Number(url.searchParams.get('days') ?? 30);

  const result = await runSync('sync:speed-to-lead', async (sb) => {
    const ghlToken = requireEnv('GHL_API_KEY');
    const ghlLocationId = requireEnv('GHL_LOCATION_ID');

    // ── 1. Fetch t01 leads created within the lookback window ────────
    // Pat 2026-05-19: t01_leads.id IS the GHL contact ID (verified
    // against the contact_link URL tail). No separate ghl_contact_id
    // column to query.
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const { data: leadRows, error: leadsErr } = await sb
      .from('t01_leads')
      .select('id, email, created_at, source, offer')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(2000);
    if (leadsErr) throw leadsErr;
    const leads = ((leadRows ?? []) as LeadRow[]).map(l => ({
      ...l,
      ghl_contact_id: l.id, // t01 id == GHL contact id
    }));

    // ── 2. Find which we still need to compute ──────────────────────
    // Already-cached rows: skip if we have first_outbound_call_at OR if
    // the lead is older than 24h and STILL has null call (no setter ever
    // got to them — that's the data, don't re-fetch).
    const { data: cachedRows } = await sb
      .from('t27_speed_to_lead')
      .select('lead_id, first_outbound_call_at, lead_created_at')
      .in('lead_id', leads.map(l => l.id));
    const cached = new Map<string, CachedRow>(
      ((cachedRows ?? []) as CachedRow[]).map(r => [r.lead_id, r]),
    );
    const now = Date.now();
    const ONE_DAY = 24 * 60 * 60 * 1000;

    const todo = leads.filter(l => {
      if (!l.ghl_contact_id) return false; // no contact in GHL, can't look up
      const c = cached.get(l.id);
      if (!c) return true; // never computed
      if (c.first_outbound_call_at) return false; // already have a call
      // Cached null — only refresh if the lead is < 24h old. Otherwise
      // assume no setter ever called them and stop polling GHL.
      const age = now - new Date(c.lead_created_at).getTime();
      return age < ONE_DAY;
    }).slice(0, max);

    if (todo.length === 0) {
      return { rowsUpserted: 0, rowsSkipped: 0 };
    }

    // ── 3. For each, hit GHL conversations API + compute ─────────────
    type UpsertRow = {
      lead_id: string;
      ghl_contact_id: string | null;
      lead_created_at: string;
      first_outbound_call_at: string | null;
      minutes_to_call: number | null;
      setter_ghl_user_id: string | null;
      setter_name: string | null;
      in_working_hours: boolean;
      lead_source: string | null;
      offer: string | null;
      first_outbound_channel: string | null;
      computed_at: string;
    };
    const upserts: UpsertRow[] = [];
    let fetchedCalls = 0;
    let errors = 0;

    for (const l of todo) {
      try {
        // Pass lead_created_at as the "since" filter so we don't match
        // outbound messages from BEFORE the lead existed (GHL contacts
        // can pre-date our t01 row by months — was causing negative
        // minutes-to-contact values).
        const first = await fetchFirstOutboundCall(ghlToken, ghlLocationId, l.ghl_contact_id!, l.created_at);
        const minutes = first
          ? (new Date(first.timestamp).getTime() - new Date(l.created_at).getTime()) / 60_000
          : null;
        upserts.push({
          lead_id: l.id,
          ghl_contact_id: l.ghl_contact_id,
          lead_created_at: l.created_at,
          first_outbound_call_at: first?.timestamp ?? null,
          minutes_to_call: minutes != null ? Math.round(minutes * 10) / 10 : null,
          setter_ghl_user_id: first?.userId ?? null,
          setter_name: null, // backfilled below via t27_ghl_users join
          in_working_hours: isWithinWorkingHours(l.created_at),
          lead_source: l.source,
          offer: l.offer,
          first_outbound_channel: first?.channel ?? null,
          computed_at: new Date().toISOString(),
        });
        if (first) fetchedCalls++;
      } catch (e) {
        console.error(`[sync:speed-to-lead] error on lead ${l.id}:`, e);
        errors++;
      }
    }

    // ── 4. Resolve setter names via t27_ghl_users ───────────────────
    const userIds = Array.from(new Set(upserts.map(r => r.setter_ghl_user_id).filter(Boolean) as string[]));
    if (userIds.length > 0) {
      const { data: userRows } = await sb
        .from('t27_ghl_users')
        .select('ghl_user_id, full_name')
        .in('ghl_user_id', userIds);
      const nameByUserId = new Map<string, string>(
        ((userRows ?? []) as Array<{ ghl_user_id: string; full_name: string | null }>)
          .map(r => [r.ghl_user_id, r.full_name ?? '']),
      );
      // Backfill any unknown user IDs by hitting the GHL users endpoint.
      const unknown = userIds.filter(id => !nameByUserId.has(id));
      if (unknown.length > 0) {
        // Fetch the full users list (small — single API call).
        try {
          const res = await fetch(`https://services.leadconnectorhq.com/users/?locationId=${encodeURIComponent(ghlLocationId)}`, {
            headers: { Authorization: `Bearer ${ghlToken}`, Version: '2021-07-28' },
            cache: 'no-store',
          });
          if (res.ok) {
            const j = (await res.json()) as { users?: Array<{ id: string; name?: string; email?: string; roles?: { role?: string } }> };
            const userUpserts: Array<{ ghl_user_id: string; full_name: string | null; email: string | null; role: string | null; last_seen_at: string }> = [];
            for (const u of j.users ?? []) {
              userUpserts.push({
                ghl_user_id: u.id,
                full_name: u.name ?? null,
                email: u.email ?? null,
                role: u.roles?.role ?? null,
                last_seen_at: new Date().toISOString(),
              });
              if (u.name) nameByUserId.set(u.id, u.name);
            }
            if (userUpserts.length > 0) {
              await sb.from('t27_ghl_users').upsert(userUpserts, { onConflict: 'ghl_user_id' });
            }
          }
        } catch (e) {
          console.error('[sync:speed-to-lead] users fetch failed:', e);
        }
      }
      // Stamp setter_name on each upsert row.
      for (const r of upserts) {
        if (r.setter_ghl_user_id) r.setter_name = nameByUserId.get(r.setter_ghl_user_id) ?? null;
      }
    }

    // ── 5. Upsert into t27 ──────────────────────────────────────────
    const { error: upsertErr } = await sb
      .from('t27_speed_to_lead')
      .upsert(upserts, { onConflict: 'lead_id' });
    if (upsertErr) throw upsertErr;

    console.log(`[sync:speed-to-lead] processed=${upserts.length} found_calls=${fetchedCalls} errors=${errors}`);
    return { rowsUpserted: upserts.length, rowsSkipped: errors };
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export const GET = POST;
