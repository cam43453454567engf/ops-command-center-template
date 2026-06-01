// Shared CRUD for the Coaching tab.
//
// Backs:
//   /api/sales/coaching        (cookie auth, internal)
//   /api/sales/coaching/public (token auth, share-link)
//
// Two tables — t62_coaching_logs (one row per coached call) and
// t63_action_items (tasks spawned from a log, 48h default cadence).

import type { SupabaseClient } from '@supabase/supabase-js';

/** Default dimension framework — 15 categories sourced from Pat's
 * DEMO Call Coaching Log PDF. Stored on each log as JSONB so the
 * labels can change without a migration. */
export const DEFAULT_DIMENSIONS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'frame_set',        label: 'Frame Set Execution',          hint: 'How well you set the frame and take control of the call' },
  { key: 'finding_pain',     label: 'Finding The Pain',             hint: 'How well you find the problem and create depth' },
  { key: 'current_state',    label: 'Understanding Current State',  hint: 'Crystal clear on where their business is at' },
  { key: 'past_attempts',    label: 'Exhausting Past Attempts',     hint: 'Cover all past attempts to solve the problem' },
  { key: 'cost_inaction',    label: 'Cost Of Inaction',             hint: 'Clear, tangible consequence of not acting now' },
  { key: 'find_goal',        label: 'Find The Goal',                hint: 'Crystal clear on where they want to be and why' },
  { key: 'transition_pitch', label: 'Transitioning To Pitch',       hint: 'Smooth transition without triggering sales resistance' },
  { key: 'pitching',         label: 'Pitching Your Product',        hint: 'Position solution as different, tie back to past attempts' },
  { key: 'investment_close', label: 'Investment & Close',           hint: 'Tie down on product before price, execute price pitch' },
  { key: 'objections',       label: 'Objections',                   hint: 'Stick to process, isolate the real objection' },
  { key: 'process',          label: 'Process',                      hint: 'How well you follow the script and guidelines' },
  { key: 'confidence',       label: 'Confidence',                   hint: 'Knowledge, control, conviction — you are the authority' },
  { key: 'flow',             label: 'Flow',                         hint: 'Fluid call, congruent questioning, powerful pauses' },
  { key: 'tonality',         label: 'Tonality',                     hint: 'Clear leadership energy, mirroring, tailored speed' },
  { key: 'closing_deal',     label: 'Closing The Deal',             hint: 'Smooth transition to payment, next steps, onboarding' },
];

/** Max possible score = dimension_count × 10. Used for /150 displays. */
export const MAX_SCORE = DEFAULT_DIMENSIONS.length * 10;

export type DimensionScores = Record<string, { score: number | null; notes: string | null }>;

export interface CoachingLog {
  id: string;
  closer_email: string;
  call_date: string;
  prospect_name: string | null;
  prospect_email: string | null;
  grain_recording_url: string | null;
  /** Separate from the raw call recording — a screen-recorded Zoom
   *  walkthrough of the audit. Added migration 0081 (2026-05-19). */
  zoom_breakdown_url: string | null;
  call_outcome: string | null;
  /** Sum of dimension scores. /150 when all 15 dimensions are scored. */
  overall_score: number | null;
  dimension_scores: DimensionScores;
  /** "What you did well" — green section in the UI. */
  pros: string | null;
  /** "What to fix" — amber section in the UI. */
  feedback: string | null;
  /** Legacy single-narrative field from migration 0058. Still surfaced
   * for back-compat reads; new logs write pros + feedback instead. */
  summary: string | null;
  coached_by: string;
  created_at: string;
  updated_at: string;
}

export interface ActionItem {
  id: string;
  closer_email: string;
  coaching_log_id: string | null;
  description: string;
  due_at: string;
  status: 'open' | 'checked_in' | 'completed' | 'overdue' | 'skipped';
  check_in_note: string | null;
  checked_in_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Sales call recording surfaced under the Coaching tab so the manager can
 * browse what's worth auditing. Pulled from t04_call_recordings (the
 * canonical Grain + Fathom store) and joined client-side against the
 * coaching logs so each row knows whether it's already been graded.
 *
 * Pat 2026-05-19 — "I want a score and a grade for each call, with
 * grading in each of the key parts of the call." This list IS that
 * surface; the grade lives on the linked coaching log.
 */
export interface CallRecordingItem {
  id: string;
  source: 'grain' | 'fathom' | string;
  call_date: string;
  call_title: string | null;
  prospect_name: string | null;
  closer_email: string | null;
  duration_min: number | null;
  recording_url: string | null;
  transcript_url: string | null;
  /** AI-generated qual score (0-10) from the t04 analysis pass. NULL
   *  when the call is too thin / unscored. */
  qual_score: number | null;
  qual_summary: string | null;
  /** Structured Claude-extracted fields, surfaced for the "is this worth
   *  auditing?" decision. Match the PDF spec — strengths, objections,
   *  outcome — without making the manager open every call. */
  motivation_to_show: string | null;
  pain_points: string[] | null;
  desires_goals: string[] | null;
  objections: string[] | null;
  buying_questions: string[] | null;
  why_didnt_close: string | null;
  offer: string | null;
  /** When set, this call has been coached — points at the coaching_log
   *  row. The UI uses this to show a "Graded" badge + "Edit grade"
   *  button instead of "Grade this call". */
  coaching_log_id: string | null;
  coaching_log_score: number | null;
}

export interface CoachingResponse {
  closer_email: string;
  logs: CoachingLog[];
  action_items: ActionItem[];
  dimensions: typeof DEFAULT_DIMENSIONS;
  call_recordings: CallRecordingItem[];
  schema_missing: boolean;
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache');
}

export async function fetchCoaching(
  sb: SupabaseClient,
  opts: { closerEmail: string; limit?: number },
): Promise<CoachingResponse> {
  const limit = opts.limit ?? 30;
  let schema_missing = false;

  const { data: logsData, error: logsErr } = await sb
    .from('t62_coaching_logs')
    .select('*')
    .eq('closer_email', opts.closerEmail)
    .order('call_date', { ascending: false })
    .limit(limit);

  if (logsErr && isMissingTableError(logsErr)) {
    schema_missing = true;
  } else if (logsErr) {
    throw logsErr;
  }

  const { data: itemsData, error: itemsErr } = await sb
    .from('t63_action_items')
    .select('*')
    .eq('closer_email', opts.closerEmail)
    .order('due_at', { ascending: true })
    .limit(limit * 4);

  if (itemsErr && isMissingTableError(itemsErr)) {
    schema_missing = true;
  } else if (itemsErr) {
    throw itemsErr;
  }

  // Auto-mark overdue (only client-side surfacing; we don't write back).
  const now = new Date().toISOString();
  const items = ((itemsData ?? []) as ActionItem[]).map(i =>
    i.status === 'open' && i.due_at < now ? { ...i, status: 'overdue' as const } : i,
  );

  // ─── Sales call recordings for this closer ────────────────────────────
  // Pat 2026-05-19: "I want to see a breakdown of each of their calls
  // so I know which calls are worth auditing." Pulled from t04 ordered
  // newest-first, then joined client-side against the coaching logs so
  // each row knows if it's already been graded.
  //
  // Name matching mirrors the rest of the sales surfaces — email's local
  // part + first-name fallback handle "jordan.avery@…" matching t04 rows
  // logged under closer_email "jordan@…" or vice versa.
  const closerKey = normCloserKey(opts.closerEmail);
  const closerFirstName = closerKey.split(' ')[0] ?? '';

  let callRows: Array<Record<string, unknown>> = [];
  {
    const { data, error } = await sb
      .from('t04_call_recordings')
      .select('id, source, call_date, call_title, prospect_name, closer_email, duration_min, grain_url, transcript_txt_url, qual_score, qual_summary, motivation_to_show, pain_points, desires_goals, objections, buying_questions, why_didnt_close, offer')
      .order('call_date', { ascending: false })
      .limit(200);
    if (error && !isMissingTableError(error)) {
      // t04 missing isn't a fatal — coaching still works without it.
      // Log + continue with empty list.
      console.error('[coaching] t04 fetch error:', error.message);
    } else if (data) {
      callRows = data as Array<Record<string, unknown>>;
    }
  }

  // Filter to this closer (covers email + first-name fallback like elsewhere)
  const myCalls = callRows.filter(r => {
    const e = normCloserKey((r.closer_email as string | null) ?? '');
    if (!e) return false;
    if (e === closerKey) return true;
    const eFirst = e.split(' ')[0];
    if (closerFirstName && (e === closerFirstName || eFirst === closerFirstName)) return true;
    return false;
  });

  // Index coaching logs by (call_date + prospect_name) so we can flag
  // calls that have already been coached. We use date + name because
  // logs don't store t04.id directly.
  const logsByKey = new Map<string, { id: string; score: number | null }>();
  for (const l of (logsData ?? []) as CoachingLog[]) {
    const k = `${l.call_date}|${(l.prospect_name ?? '').toLowerCase().trim()}`;
    logsByKey.set(k, { id: l.id, score: l.overall_score });
  }

  const call_recordings: CallRecordingItem[] = myCalls.slice(0, 100).map(r => {
    const date = String(r.call_date ?? '');
    const name = ((r.prospect_name as string | null) ?? '').toLowerCase().trim();
    const linked = logsByKey.get(`${date}|${name}`);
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
      pain_points:      coerceList(r.pain_points),
      desires_goals:    coerceList(r.desires_goals),
      objections:       coerceList(r.objections),
      buying_questions: coerceList(r.buying_questions),
      why_didnt_close: (r.why_didnt_close as string | null) ?? null,
      offer: (r.offer as string | null) ?? null,
      coaching_log_id: linked?.id ?? null,
      coaching_log_score: linked?.score ?? null,
    };
  });

  return {
    closer_email: opts.closerEmail,
    logs: (logsData ?? []) as CoachingLog[],
    action_items: items,
    dimensions: DEFAULT_DIMENSIONS,
    call_recordings,
    schema_missing,
  };
}

/** Normaliser shared with the other sales lib modules — lowercase, strip
 *  @acme.example.com, collapse separators. Lets "Riley Chen" in
 *  t04.closer_email match the closer profile keyed on "riley". */
function normCloserKey(s: string | null | undefined): string {
  if (!s) return '';
  let v = s.toLowerCase().trim();
  v = v.replace(/@acme\.example\.com$/, '');
  v = v.replace(/[._-]/g, ' ').replace(/\s+/g, ' ').trim();
  return v;
}

/**
 * Coerce a t04 list-field into a real string[].
 *
 * Pat 2026-05-19: pain_points + desires_goals come back from
 * Supabase as JSON-encoded STRINGS (e.g. `'["item1","item2"]'`) because
 * the column type is text + the analyser writes JSON.stringify. The
 * other list-shaped fields (objections, buying_questions) use Postgres
 * text[] and come back as real arrays. When the UI passed the string
 * to `<CallBulletList items={...}>` it crashed with "Application error:
 * a client-side exception" on `.map`.
 *
 * Handles all three shapes safely:
 *   • null/undefined  → null
 *   • real array      → returned as-is
 *   • JSON string     → parsed to array
 *   • unparseable str → wrapped as single-item array (no crash)
 */
function coerceList(v: unknown): string[] | null {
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
    // Plain text — render as a single-line bullet rather than crash.
    return [trimmed];
  }
  return null;
}

export interface CreateLogInput {
  closer_email: string;
  call_date: string;
  prospect_name?: string | null;
  prospect_email?: string | null;
  grain_recording_url?: string | null;
  zoom_breakdown_url?: string | null;
  call_outcome?: string | null;
  overall_score?: number | null;
  dimension_scores?: DimensionScores;
  pros?: string | null;
  feedback?: string | null;
  /** Deprecated — back-compat with the migration 0058 single-narrative field. */
  summary?: string | null;
  coached_by: string;
  // Action items to spawn alongside the log. Each defaults to +48h due.
  action_items?: Array<{ description: string; due_at?: string }>;
}

export async function createCoachingLog(
  sb: SupabaseClient,
  input: CreateLogInput,
): Promise<{ ok: true; log_id: string } | { ok: false; error: string; schema_missing?: boolean }> {
  const { data, error } = await sb
    .from('t62_coaching_logs')
    .insert({
      closer_email: input.closer_email,
      call_date: input.call_date,
      prospect_name: input.prospect_name ?? null,
      prospect_email: input.prospect_email ?? null,
      grain_recording_url: input.grain_recording_url ?? null,
      zoom_breakdown_url: input.zoom_breakdown_url ?? null,
      call_outcome: input.call_outcome ?? null,
      overall_score: input.overall_score ?? null,
      dimension_scores: input.dimension_scores ?? {},
      pros: input.pros ?? null,
      feedback: input.feedback ?? null,
      summary: input.summary ?? null,
      coached_by: input.coached_by,
    })
    .select('id')
    .single();

  if (error) {
    if (isMissingTableError(error)) return { ok: false, error: 'schema_missing', schema_missing: true };
    return { ok: false, error: error.message };
  }
  const logId = String(data.id);

  if (input.action_items && input.action_items.length > 0) {
    const rows = input.action_items.map(a => ({
      closer_email: input.closer_email,
      coaching_log_id: logId,
      description: a.description,
      due_at: a.due_at ?? new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      status: 'open',
    }));
    const { error: itemErr } = await sb.from('t63_action_items').insert(rows);
    if (itemErr && !isMissingTableError(itemErr)) {
      // Log row landed; surface the partial failure for the UI to show.
      return { ok: false, error: `log saved, action items failed: ${itemErr.message}` };
    }
  }

  return { ok: true, log_id: logId };
}

/** Partial update on an existing coaching log. Used by the inline Edit
 *  flow inside the per-closer Coaching tab. */
export interface UpdateLogInput {
  id: string;
  closer_email: string; // scope guard
  call_date?: string;
  prospect_name?: string | null;
  prospect_email?: string | null;
  grain_recording_url?: string | null;
  zoom_breakdown_url?: string | null;
  call_outcome?: string | null;
  overall_score?: number | null;
  dimension_scores?: DimensionScores;
  pros?: string | null;
  feedback?: string | null;
}

export async function updateCoachingLog(
  sb: SupabaseClient,
  input: UpdateLogInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  // Only set fields explicitly provided (don't blow away pros if the
  // edit form only changed dimension_scores).
  if (input.call_date !== undefined)            patch.call_date            = input.call_date;
  if (input.prospect_name !== undefined)        patch.prospect_name        = input.prospect_name;
  if (input.prospect_email !== undefined)       patch.prospect_email       = input.prospect_email;
  if (input.grain_recording_url !== undefined)  patch.grain_recording_url  = input.grain_recording_url;
  if (input.zoom_breakdown_url !== undefined)   patch.zoom_breakdown_url   = input.zoom_breakdown_url;
  if (input.call_outcome !== undefined)         patch.call_outcome         = input.call_outcome;
  if (input.overall_score !== undefined)        patch.overall_score        = input.overall_score;
  if (input.dimension_scores !== undefined)     patch.dimension_scores     = input.dimension_scores;
  if (input.pros !== undefined)                 patch.pros                 = input.pros;
  if (input.feedback !== undefined)             patch.feedback             = input.feedback;

  const { error } = await sb
    .from('t62_coaching_logs')
    .update(patch)
    .eq('id', input.id)
    .eq('closer_email', input.closer_email);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Delete a coaching log. Action items cascade via the FK on t63. */
export async function deleteCoachingLog(
  sb: SupabaseClient,
  args: { id: string; closer_email: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await sb
    .from('t62_coaching_logs')
    .delete()
    .eq('id', args.id)
    .eq('closer_email', args.closer_email);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export interface UpdateActionItemInput {
  id: string;
  closer_email: string; // scope guard — must match the row's closer
  status?: ActionItem['status'];
  check_in_note?: string | null;
  description?: string;
  due_at?: string;
}

export async function updateActionItem(
  sb: SupabaseClient,
  input: UpdateActionItemInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.status) {
    patch.status = input.status;
    if (input.status === 'checked_in') patch.checked_in_at = new Date().toISOString();
    if (input.status === 'completed')  patch.completed_at  = new Date().toISOString();
  }
  if (input.check_in_note !== undefined) patch.check_in_note = input.check_in_note;
  if (input.description) patch.description = input.description;
  if (input.due_at) patch.due_at = input.due_at;

  const { error } = await sb
    .from('t63_action_items')
    .update(patch)
    .eq('id', input.id)
    .eq('closer_email', input.closer_email);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
