// Shared CRUD + types for the per-call grading view.
// Powers /sales/calls + /api/sales/calls.

import type { SupabaseClient } from '@supabase/supabase-js';

export type CallOutcome =
  | 'warm_pending' | 'closed' | 'lost' | 'disqualified' | 'no_show' | 'tech_failure';

export type CallBookingStatus = 'booked' | 'no_booking' | 'overdue';

export type CallGrade = 'A' | 'A-' | 'B+' | 'B' | 'C+' | 'C' | 'D' | 'F';

/** Coaching cheat-sheet — deeper-than-scorecard audit doc. Pat's
 *  screenshots show objection-handling tables, weak/strong rephrasings,
 *  banned phrases, key moments + timestamps, buying signals, deal risk,
 *  and a coaching note. All sections optional; the frontend renders
 *  known keys with specific layouts. */
export interface ObjectionRow {
  tier: 'T1' | 'T2' | 'T3';
  objection: string;
  frequency: number;            // percent 0-100
  response: string;
}
export interface WeakStrongPair {
  weak:   { phrase: string; context?: string | null };
  strong: { phrase: string; context?: string | null };
}
export interface BannedPhrase {
  phrase: string;
  context?: string | null;
}
export interface KeyMoment {
  timestamp: string;            // "[05:32]" or "05:32"
  quote: string;
  note?: string | null;
}
export interface BuyingSignal {
  quote: string;
  note?: string | null;
}
export interface CallAuditData {
  objection_handling?: ObjectionRow[];
  weak_vs_strong?: WeakStrongPair[];
  banned_phrases?: BannedPhrase[];
  key_moments?: KeyMoment[];
  buying_signals?: BuyingSignal[];
  deal_risk?: string;
  coaching_note?: string;
}

export interface CallScore {
  id: string;
  call_date: string;
  rep_email: string | null;
  rep_name: string;
  prospect_name: string | null;
  prospect_email: string | null;
  practice: string | null;
  market: string | null;

  discovery_score: number;
  discovery_note: string | null;
  frame_score: number;
  frame_note: string | null;
  objections_score: number;
  objections_note: string | null;
  pricing_score: number;
  pricing_note: string | null;
  close_score: number;
  close_note: string | null;

  total_score: number;
  grade: CallGrade;

  outcome: CallOutcome | null;
  outcome_detail: string | null;
  booking_status: CallBookingStatus | null;

  strengths: string | null;
  critical_failures: string | null;
  summary: string | null;

  grain_recording_url: string | null;
  fathom_recording_url: string | null;
  ghl_contact_id: string | null;
  cheat_sheet_pdf_url: string | null;

  scored_at: string;
  scored_by: string;
  created_at: string;
  updated_at: string;

  // Coaching cheat-sheet — added migration 0065
  audit_title: string | null;
  call_duration_minutes: number | null;
  audit_data: CallAuditData;
}

/** The 5 phases, in display order, with their maximum points. */
export const PHASES = [
  { key: 'discovery',  label: 'Discovery',  max: 20 },
  { key: 'frame',      label: 'Frame',      max: 20 },
  { key: 'objections', label: 'Objections', max: 30 },
  { key: 'pricing',    label: 'Pricing',    max: 15 },
  { key: 'close',      label: 'Close',      max: 15 },
] as const;
export const MAX_TOTAL = 100;

/** Compute letter grade from a /100 score. Bands match the screenshot
 *  Pat showed: A=90+, B+=80+, B=75+ etc. Tunable without a migration. */
export function gradeFor(total: number): CallGrade {
  if (total >= 90) return 'A';
  if (total >= 85) return 'A-';
  if (total >= 80) return 'B+';
  if (total >= 75) return 'B';
  if (total >= 70) return 'C+';
  if (total >= 60) return 'C';
  if (total >= 50) return 'D';
  return 'F';
}

/** Bucket grade letters into the three top-of-list filter pills:
 *  Good (B+ / A) / Needs work / Coaching. Matches Pat's screenshot. */
export type GradeBand = 'all' | 'good' | 'needs_work' | 'coaching';
export function bandFor(grade: CallGrade): GradeBand {
  if (grade === 'A' || grade === 'A-' || grade === 'B+') return 'good';
  if (grade === 'B' || grade === 'C+' || grade === 'C') return 'needs_work';
  return 'coaching'; // D, F
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache');
}

export interface ListFilters {
  rep_email?: string;
  band?: GradeBand;
  outcome?: CallOutcome;
  from?: string;
  to?: string;
  limit?: number;
}

export async function listCallScores(
  sb: SupabaseClient,
  filters: ListFilters = {},
): Promise<{ rows: CallScore[]; schema_missing: boolean }> {
  let q = sb.from('t30_call_scores').select('*').order('call_date', { ascending: false });
  if (filters.rep_email) q = q.eq('rep_email', filters.rep_email.toLowerCase());
  if (filters.outcome) q = q.eq('outcome', filters.outcome);
  if (filters.from) q = q.gte('call_date', filters.from);
  if (filters.to) q = q.lte('call_date', filters.to);
  q = q.limit(filters.limit ?? 200);

  const { data, error } = await q;
  if (error) {
    if (isMissingTableError(error)) return { rows: [], schema_missing: true };
    throw error;
  }
  let rows = (data ?? []) as CallScore[];
  // Band filter is client-side because the band is derived from the
  // letter grade, which isn't an indexed column in itself.
  if (filters.band && filters.band !== 'all') {
    rows = rows.filter(r => bandFor(r.grade) === filters.band);
  }
  return { rows, schema_missing: false };
}

export interface UpsertInput {
  id?: string;                                  // omit for new
  call_date: string;
  rep_email?: string | null;
  rep_name: string;
  prospect_name?: string | null;
  prospect_email?: string | null;
  practice?: string | null;
  market?: string | null;
  discovery_score: number;  discovery_note?: string | null;
  frame_score: number;      frame_note?: string | null;
  objections_score: number; objections_note?: string | null;
  pricing_score: number;    pricing_note?: string | null;
  close_score: number;      close_note?: string | null;
  total_score?: number;                         // computed if absent
  grade?: CallGrade;                            // computed if absent
  outcome?: CallOutcome | null;
  outcome_detail?: string | null;
  booking_status?: CallBookingStatus | null;
  strengths?: string | null;
  critical_failures?: string | null;
  summary?: string | null;
  grain_recording_url?: string | null;
  fathom_recording_url?: string | null;
  ghl_contact_id?: string | null;
  cheat_sheet_pdf_url?: string | null;
  scored_by?: string;
  audit_title?: string | null;
  call_duration_minutes?: number | null;
  audit_data?: CallAuditData;
}

export async function upsertCallScore(
  sb: SupabaseClient,
  input: UpsertInput,
): Promise<{ ok: true; row: CallScore } | { ok: false; error: string; schema_missing?: boolean }> {
  const total = input.total_score ?? (
    (input.discovery_score ?? 0)
    + (input.frame_score ?? 0)
    + (input.objections_score ?? 0)
    + (input.pricing_score ?? 0)
    + (input.close_score ?? 0)
  );
  const grade = input.grade ?? gradeFor(total);

  // Stable ID — use grain recording when available so re-scoring the same
  // call replaces rather than dupes. Otherwise a random uuid.
  const id = input.id
    ?? (input.grain_recording_url
        ? `call-score-${input.grain_recording_url.split('/').pop()?.slice(0, 48) || crypto.randomUUID()}`
        : `call-score-${crypto.randomUUID()}`);

  const row = {
    id,
    call_date: input.call_date,
    rep_email: input.rep_email?.toLowerCase() ?? null,
    rep_name: input.rep_name,
    prospect_name: input.prospect_name ?? null,
    prospect_email: input.prospect_email ?? null,
    practice: input.practice ?? null,
    market: input.market ?? null,
    discovery_score: input.discovery_score,
    discovery_note: input.discovery_note ?? null,
    frame_score: input.frame_score,
    frame_note: input.frame_note ?? null,
    objections_score: input.objections_score,
    objections_note: input.objections_note ?? null,
    pricing_score: input.pricing_score,
    pricing_note: input.pricing_note ?? null,
    close_score: input.close_score,
    close_note: input.close_note ?? null,
    total_score: total,
    grade,
    outcome: input.outcome ?? null,
    outcome_detail: input.outcome_detail ?? null,
    booking_status: input.booking_status ?? null,
    strengths: input.strengths ?? null,
    critical_failures: input.critical_failures ?? null,
    summary: input.summary ?? null,
    grain_recording_url: input.grain_recording_url ?? null,
    fathom_recording_url: input.fathom_recording_url ?? null,
    ghl_contact_id: input.ghl_contact_id ?? null,
    cheat_sheet_pdf_url: input.cheat_sheet_pdf_url ?? null,
    scored_by: input.scored_by ?? 'manager',
    audit_title: input.audit_title ?? null,
    call_duration_minutes: input.call_duration_minutes ?? null,
    audit_data: input.audit_data ?? {},
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await sb
    .from('t30_call_scores')
    .upsert(row, { onConflict: 'id' })
    .select('*')
    .single();
  if (error) {
    if (isMissingTableError(error)) return { ok: false, error: 'schema_missing', schema_missing: true };
    return { ok: false, error: error.message };
  }
  return { ok: true, row: data as CallScore };
}

export async function deleteCallScore(
  sb: SupabaseClient,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await sb.from('t30_call_scores').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
