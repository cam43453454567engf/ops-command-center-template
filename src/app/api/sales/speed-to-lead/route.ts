// Speed-to-Lead read endpoint. Pat 2026-05-19.
//
// GET /api/sales/speed-to-lead?days=30
//   Returns team-aggregate + per-setter speed-to-lead numbers from
//   the t27_speed_to_lead cache (filled by /api/sync/speed-to-lead).
//
// Window defaults to last 30 days. Filters to in_working_hours=true
// (Mon-Fri 9am-5pm EST) per Pat's spec.
//
// Response shape:
//   {
//     window: { since, until, days },
//     team: { leads_in_wh, leads_called, pct_called_within_10min,
//             avg_minutes, p50, p90 },
//     per_setter: [{ setter_ghl_user_id, setter_name, leads,
//                    pct_within_10min, avg_minutes, p50, p90 }],
//     schema_missing: bool   // true when migration 0082 hasn't run yet
//   }

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

interface CacheRow {
  lead_id: string;
  lead_created_at: string;
  first_outbound_call_at: string | null;
  minutes_to_call: number | null;
  setter_ghl_user_id: string | null;
  setter_name: string | null;
  in_working_hours: boolean;
  first_outbound_channel: string | null;
}

interface SetterAgg {
  setter_ghl_user_id: string;
  setter_name: string | null;
  leads: number;
  called: number;
  within_10min: number;
  avg_minutes: number | null;
  p50: number | null;
  p90: number | null;
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache');
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const days = Math.max(1, Math.min(180, Number(url.searchParams.get('days') ?? 30)));
  const since = new Date(Date.now() - days * 86_400_000).toISOString();

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // ── Build the "is this user a setter?" filter ─────────────────────────
  // Pat 2026-05-19: speed-to-lead is a SETTER metric only. Closers
  // don't claim fresh leads — when they reply first to a lead it's
  // usually because they personally know the prospect, which corrupts
  // the response-time stats for the actual setter pipeline.
  //
  // Build a set of GHL user IDs that correspond to active SETTERS in
  // t60_closer_profiles. Rows whose first responder is a closer get
  // dropped entirely. Rows with no userId (auto-SMS from the GHL
  // automation) stay — the auto-flow IS effectively the first stage
  // of the setter response.
  const setterGhlIds = new Set<string>();
  try {
    const { data: profiles } = await sb
      .from('t60_closer_profiles')
      .select('closer_email, role, is_active')
      .eq('is_active', true)
      .eq('role', 'setter');
    const setterEmails = new Set(
      ((profiles ?? []) as Array<{ closer_email: string }>)
        .map(p => p.closer_email.toLowerCase())
    );
    if (setterEmails.size > 0) {
      const { data: ghlUsers } = await sb
        .from('t27_ghl_users')
        .select('ghl_user_id, email')
        .in('email', Array.from(setterEmails));
      for (const u of (ghlUsers ?? []) as Array<{ ghl_user_id: string }>) {
        setterGhlIds.add(u.ghl_user_id);
      }
    }
  } catch (e) {
    console.error('[speed-to-lead] setter filter build error:', e);
  }

  const { data: rows, error } = await sb
    .from('t27_speed_to_lead')
    .select('lead_id, lead_created_at, first_outbound_call_at, minutes_to_call, setter_ghl_user_id, setter_name, in_working_hours, first_outbound_channel')
    .gte('lead_created_at', since)
    .eq('in_working_hours', true)
    .order('lead_created_at', { ascending: false })
    .limit(5000);

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({
        schema_missing: true,
        window: { since, until: new Date().toISOString(), days },
        team: null,
        per_setter: [],
      });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Filter to setter-attributable rows only. KEEP: auto-SMS (no userId
  // = system/automation = first stage of setter pipeline) + rows where
  // a SETTER responded first. DROP: closer-responded, admin-responded,
  // or any other unknown user-id.
  const all = ((rows ?? []) as CacheRow[]);
  const data = all.filter(r =>
    !r.setter_ghl_user_id || setterGhlIds.has(r.setter_ghl_user_id),
  );

  // Team aggregate — every lead in the window, in working hours.
  const teamLeadsInWh = data.length;
  const teamCalled = data.filter(r => r.first_outbound_call_at != null).length;
  const teamMinutes = data
    .map(r => r.minutes_to_call)
    .filter((m): m is number => m != null && m >= 0)
    .sort((a, b) => a - b);
  const teamWithin10 = teamMinutes.filter(m => m <= 10).length;
  const teamAvg = teamMinutes.length > 0
    ? Math.round((teamMinutes.reduce((s, x) => s + x, 0) / teamMinutes.length) * 10) / 10
    : null;

  // Channel breakdown — what mix of first-contacts did the team use?
  // Tells Pat whether "first contact" is mostly real phone calls
  // or mostly SMS/email (which matters for the KPI interpretation).
  const channelCounts = { call: 0, sms: 0, email: 0, other: 0 } as Record<string, number>;
  for (const r of data) {
    if (!r.first_outbound_channel) continue;
    const c = r.first_outbound_channel;
    if (c in channelCounts) channelCounts[c]++;
    else channelCounts.other++;
  }

  // Per-setter aggregate — group by setter_ghl_user_id. Null userIds
  // (auto-SMS) only count toward team aggregate, not the per-rep
  // breakdown. The setter filter above already dropped closer rows so
  // every userId here is guaranteed to be an active setter.
  const bySetter = new Map<string, CacheRow[]>();
  for (const r of data) {
    if (!r.setter_ghl_user_id) continue;
    const list = bySetter.get(r.setter_ghl_user_id) ?? [];
    list.push(r);
    bySetter.set(r.setter_ghl_user_id, list);
  }
  const per_setter: SetterAgg[] = Array.from(bySetter.entries()).map(([id, list]) => {
    const minutes = list
      .map(r => r.minutes_to_call)
      .filter((m): m is number => m != null && m >= 0)
      .sort((a, b) => a - b);
    return {
      setter_ghl_user_id: id,
      setter_name: list[0]?.setter_name ?? null,
      leads: list.length,
      called: list.filter(r => r.first_outbound_call_at != null).length,
      within_10min: minutes.filter(m => m <= 10).length,
      avg_minutes: minutes.length > 0
        ? Math.round((minutes.reduce((s, x) => s + x, 0) / minutes.length) * 10) / 10
        : null,
      p50: percentile(minutes, 0.5),
      p90: percentile(minutes, 0.9),
    };
  }).sort((a, b) => b.leads - a.leads);

  return NextResponse.json({
    schema_missing: false,
    window: { since, until: new Date().toISOString(), days },
    team: {
      leads_in_wh: teamLeadsInWh,
      leads_called: teamCalled,
      pct_called_within_10min: teamLeadsInWh > 0
        ? Math.round((teamWithin10 / teamLeadsInWh) * 100)
        : 0,
      avg_minutes: teamAvg,
      p50: percentile(teamMinutes, 0.5),
      p90: percentile(teamMinutes, 0.9),
      channel_breakdown: channelCounts,
    },
    per_setter,
  });
}
