// Cross-team coaching feed. Backs /sales/coaching — Pat sees every
// closer's recent coaching activity in one screen.
//
// GET /api/sales/coaching-overview
//   → { logs, action_items, overdue_items, profiles, dimensions, schema_missing }
//
// Joins t62_coaching_logs + t63_action_items + t60_closer_profiles so
// the table can render full names + avatars without N+1 lookups.

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { DEFAULT_DIMENSIONS } from '@/lib/sales/closer-coaching';
import { fetchCloserProfiles, type CloserProfile } from '@/lib/sales/closer-profiles';

export const dynamic = 'force-dynamic';

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache');
}

/**
 * Coerce a t04 list-field into a real string[]. Mirrors the helper in
 * lib/sales/closer-coaching.ts — duplicated here because Pat's
 * t04 schema mixes text[] (real arrays) and text (JSON-stringified
 * arrays) for these list-shaped fields, and the UI's CallBulletList
 * crashes on .map when handed a string.
 */
function coerceListShape(v: unknown): string[] | null {
  if (v == null) return null;
  if (Array.isArray(v)) return v.filter(x => typeof x === 'string');
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.filter(x => typeof x === 'string');
      } catch { /* fall through */ }
    }
    return [trimmed];
  }
  return null;
}

export async function GET() {
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  let schema_missing = false;

  // 1. Every coaching log (last 100 — plenty for the activity feed)
  let logsData: Array<Record<string, unknown>> = [];
  {
    const { data, error } = await sb
      .from('t62_coaching_logs')
      .select('*')
      .order('call_date', { ascending: false })
      .limit(100);
    if (error && isMissingTableError(error)) {
      schema_missing = true;
    } else if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    } else {
      logsData = data ?? [];
    }
  }

  // 2. Every action item (limit 500 to bound payload)
  let itemsData: Array<Record<string, unknown>> = [];
  {
    const { data, error } = await sb
      .from('t63_action_items')
      .select('*')
      .order('due_at', { ascending: true })
      .limit(500);
    if (error && isMissingTableError(error)) {
      schema_missing = true;
    } else if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    } else {
      itemsData = data ?? [];
    }
  }

  // 3. Sales call recordings — team-wide.
  //    Pat 2026-05-19: "I want to see a breakdown of each of their
  //    calls so I know which calls are worth auditing." The per-closer
  //    Coaching tab already shows these for one closer; this is the
  //    cross-team feed so the manager can browse audit candidates
  //    without picking a closer first.
  let callRecData: Array<Record<string, unknown>> = [];
  {
    const { data, error } = await sb
      .from('t04_call_recordings')
      .select('id, source, call_date, call_title, prospect_name, closer_email, duration_min, grain_url, transcript_txt_url, qual_score, qual_summary, motivation_to_show, pain_points, desires_goals, objections, buying_questions, why_didnt_close, offer')
      .order('call_date', { ascending: false })
      .limit(300);
    if (error && !isMissingTableError(error)) {
      // Non-fatal — coaching feed still works without t04.
      console.error('[coaching-overview] t04 fetch error:', error.message);
    } else if (data) {
      callRecData = data;
    }
  }

  // Index coaching logs by (closer_email + call_date + prospect_name) so
  // each call row knows whether it's already been graded.
  const logsByKey = new Map<string, { id: string; score: number | null }>();
  for (const l of logsData) {
    const closer = String((l.closer_email as string | null) ?? '').toLowerCase();
    const date = String(l.call_date ?? '');
    const name = String((l.prospect_name as string | null) ?? '').toLowerCase().trim();
    logsByKey.set(`${closer}|${date}|${name}`, {
      id: String(l.id),
      score: l.overall_score == null ? null : Number(l.overall_score),
    });
  }

  const call_recordings = callRecData.map(r => {
    const closer = String((r.closer_email as string | null) ?? '').toLowerCase();
    const date = String(r.call_date ?? '');
    const name = String((r.prospect_name as string | null) ?? '').toLowerCase().trim();
    const linked = logsByKey.get(`${closer}|${date}|${name}`);
    return {
      id: String(r.id),
      source: String(r.source ?? 'unknown'),
      call_date: date,
      call_title: (r.call_title as string | null) ?? null,
      prospect_name: (r.prospect_name as string | null) ?? null,
      closer_email: (r.closer_email as string | null) ?? null,
      duration_min: r.duration_min == null ? null : Number(r.duration_min),
      recording_url: (r.grain_url as string | null) ?? null,
      transcript_url: (r.transcript_txt_url as string | null) ?? null,
      qual_score: r.qual_score == null ? null : Number(r.qual_score),
      qual_summary: (r.qual_summary as string | null) ?? null,
      motivation_to_show: (r.motivation_to_show as string | null) ?? null,
      // Pat 2026-05-19: pain_points + desires_goals stored as JSON
      // strings (text column), objections + buying_questions as text[]
      // arrays. coerceList normalises both shapes so the UI's .map
      // doesn't crash. See lib/sales/closer-coaching.ts for the helper.
      pain_points:      coerceListShape(r.pain_points),
      desires_goals:    coerceListShape(r.desires_goals),
      objections:       coerceListShape(r.objections),
      buying_questions: coerceListShape(r.buying_questions),
      why_didnt_close: (r.why_didnt_close as string | null) ?? null,
      offer: (r.offer as string | null) ?? null,
      coaching_log_id: linked?.id ?? null,
      coaching_log_score: linked?.score ?? null,
    };
  });

  // 4. Profiles for everyone in logs / action_items / call recordings,
  //    so the table can render full names + avatars without N+1 lookups.
  const emails = new Set<string>();
  for (const r of logsData) if (r.closer_email) emails.add((r.closer_email as string).toLowerCase());
  for (const r of itemsData) if (r.closer_email) emails.add((r.closer_email as string).toLowerCase());
  for (const r of callRecData) if (r.closer_email) emails.add((r.closer_email as string).toLowerCase());
  const { profiles: profileMap } = await fetchCloserProfiles(sb, Array.from(emails));

  // 5. Auto-mark client-side overdue (won't write back; UI uses this for
  //    the red "OVERDUE" pill + the team-level overdue alert).
  const nowIso = new Date().toISOString();
  const action_items = itemsData.map(i => ({
    ...i,
    status: i.status === 'open' && (i.due_at as string) < nowIso ? 'overdue' : i.status,
  }));
  const overdue_items = action_items.filter(i => i.status === 'overdue');

  return NextResponse.json({
    logs: logsData,
    action_items,
    overdue_items,
    profiles: Object.fromEntries(profileMap.entries()) as Record<string, CloserProfile>,
    dimensions: DEFAULT_DIMENSIONS,
    call_recordings,
    schema_missing,
  });
}
