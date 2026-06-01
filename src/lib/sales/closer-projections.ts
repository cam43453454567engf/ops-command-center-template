// Shared computation for per-closer weekly projections.
// Pulls targets from t61_closer_projections + actuals from t05_eod_reports
// for a window of weeks (default: previous 4 + current + next 3), matched
// against the same normalized closer key the rest of the sales pages use.

import type { SupabaseClient } from '@supabase/supabase-js';
import { eodShows } from './eodShows';

export interface WeekProjection {
  week_start: string; // ISO date (Monday)
  week_end: string;   // ISO date (Sunday)
  /** Set targets — null when the closer hasn't committed yet. */
  cash_collected_target: number | null;
  calls_shown_target: number | null;
  calls_closed_target: number | null;
  /** Blood / Stretch targets (Phase 5b — migration 0061).
   *  V2 (2026-05-19): now DERIVED from inputs when present; the stored
   *  values are kept in sync server-side on every save so callers that
   *  only read blood/stretch keep working. */
  blood_units: number;
  blood_cash: number;
  stretch_units: number;
  stretch_cash: number;
  /** V2 inputs — Keys to High Performance SOP projection model.
   *  scheduled × show% × close% = expected closes (Blood unit goal)
   *  blood units × unit_price × uf% = expected UF cash. Persisted as
   *  JSON inside the `notes` text column so the schema didn't need a
   *  migration. Migration 0080 promotes these to real columns. */
  scheduled_calls_target: number;
  expected_show_pct: number;
  expected_close_pct: number;
  uf_cash_pct: number;
  unit_price: number;
  performance_notes: string;
  /** Live actuals from t05_eod_reports for the same week. */
  cash_collected_actual: number;
  calls_shown_actual: number;
  calls_closed_actual: number;
  /** Per-day actuals (Mon-Sun) for the Daily Tracker table. */
  daily_actuals: Array<{
    date: string;
    units: number;
    cash: number;
  }>;
  /** Provenance + bookkeeping (null if no target row exists). */
  set_by: string | null;
  notes: string | null;
  updated_at: string | null;
}

/** Inputs serialised into the `notes` column as JSON. Falls back to
 *  treating any non-JSON `notes` value as legacy performance_notes text. */
interface ProjectionInputs {
  scheduled_calls: number;
  show_pct: number;
  close_pct: number;
  uf_cash_pct: number;
  unit_price: number;
  performance_notes: string;
}
const DEFAULT_INPUTS: ProjectionInputs = {
  scheduled_calls: 0, show_pct: 0, close_pct: 0,
  uf_cash_pct: 0, unit_price: 0, performance_notes: '',
};
export function parseProjectionInputs(notes: string | null | undefined): ProjectionInputs {
  if (!notes) return { ...DEFAULT_INPUTS };
  try {
    const obj = JSON.parse(notes);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      return {
        ...DEFAULT_INPUTS,
        scheduled_calls: Number(obj.scheduled_calls ?? 0),
        show_pct:        Number(obj.show_pct ?? 0),
        close_pct:       Number(obj.close_pct ?? 0),
        uf_cash_pct:     Number(obj.uf_cash_pct ?? 0),
        unit_price:      Number(obj.unit_price ?? 0),
        performance_notes: String(obj.performance_notes ?? ''),
      };
    }
  } catch { /* fall through */ }
  // Legacy plaintext notes — treat as performance notes.
  return { ...DEFAULT_INPUTS, performance_notes: String(notes) };
}
export function serializeProjectionInputs(i: ProjectionInputs): string {
  return JSON.stringify(i);
}

/** Derive Blood/Stretch goals + the legacy cash/shown/closed targets
 *  from the V2 inputs. Stretch defaults to 1.5× Blood per Pat's SOP
 *  ("you should only hit your stretch 75-80% of the time"). */
export function deriveProjectionTargets(i: ProjectionInputs): {
  blood_units: number; blood_cash: number;
  stretch_units: number; stretch_cash: number;
  cash_collected_target: number;
  calls_shown_target: number;
  calls_closed_target: number;
} {
  const shownFrac = (i.show_pct || 0) / 100;
  const closeFrac = (i.close_pct || 0) / 100;
  const ufFrac    = (i.uf_cash_pct || 0) / 100;
  const calls_shown_target  = Math.round((i.scheduled_calls || 0) * shownFrac);
  const calls_closed_target = Math.round(calls_shown_target * closeFrac);
  const blood_units = calls_closed_target;
  const blood_cash  = Math.round(blood_units * (i.unit_price || 0) * ufFrac);
  const stretch_units = Math.round(blood_units * 1.5);
  const stretch_cash  = Math.round(blood_cash * 1.5);
  return {
    blood_units, blood_cash, stretch_units, stretch_cash,
    cash_collected_target: blood_cash,
    calls_shown_target, calls_closed_target,
  };
}

export interface ProjectionsResponse {
  closer_email: string;
  weeks: WeekProjection[];
  /** When true, t61 doesn't exist yet (migration 0057 not applied). The UI
   * should render a friendly setup-required state instead of empty rows. */
  schema_missing: boolean;
}

function pad2(n: number) { return String(n).padStart(2, '0'); }
function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function mondayOf(d: Date): Date {
  const day = d.getDay();
  const offset = day === 0 ? 6 : day - 1;
  const m = new Date(d);
  m.setDate(d.getDate() - offset);
  m.setHours(0, 0, 0, 0);
  return m;
}
function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(d.getDate() + n);
  return out;
}

export function normCloserKey(s: string | null | undefined): string {
  if (!s) return '';
  let v = s.toLowerCase().trim();
  v = v.replace(/@acme\.example\.com$/, '');
  v = v.replace(/[._-]/g, ' ').replace(/\s+/g, ' ').trim();
  return v;
}

/** Build the visible week range. Pat 2026-05-18: defaults reduced
 *  from "4 back + 3 ahead" to "1 back + 3 ahead" so the current week
 *  is visible without scrolling past a month of historical weeks.
 *  Component renders current-week first, then ahead, then past below. */
export function buildWeekRange(now = new Date(), back = 1, ahead = 3): Array<{ start: Date; end: Date }> {
  const thisMonday = mondayOf(now);
  const out: Array<{ start: Date; end: Date }> = [];
  for (let i = -back; i <= ahead; i++) {
    const start = addDays(thisMonday, i * 7);
    const end = addDays(start, 6);
    out.push({ start, end });
  }
  return out;
}

export async function computeCloserProjections(
  sb: SupabaseClient,
  opts: { closerEmail: string; back?: number; ahead?: number },
): Promise<ProjectionsResponse> {
  const range = buildWeekRange(new Date(), opts.back ?? 4, opts.ahead ?? 3);
  const firstStart = isoDate(range[0].start);
  const lastEnd = isoDate(range[range.length - 1].end);

  // 1. Targets from t61 — gracefully handle missing table (migration not run)
  let targets: Array<Record<string, unknown>> = [];
  let schema_missing = false;
  {
    const { data, error } = await sb
      .from('t61_closer_projections')
      .select('week_start, cash_collected_target, calls_shown_target, calls_closed_target, blood_units, blood_cash, stretch_units, stretch_cash, set_by, notes, updated_at')
      .eq('closer_email', opts.closerEmail)
      .gte('week_start', firstStart)
      .lte('week_start', lastEnd);
    if (error) {
      // Postgres "relation does not exist" surfaces as PGRST205 or 42P01.
      const msg = (error.message || '').toLowerCase();
      const code = (error.code || '');
      if (code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache')) {
        schema_missing = true;
      } else {
        throw error;
      }
    } else if (data) {
      targets = data as Array<Record<string, unknown>>;
    }
  }
  const targetMap = new Map<string, Record<string, unknown>>();
  for (const t of targets) targetMap.set(String(t.week_start), t);

  // 2. Actuals from t05_eod_reports for the same window
  const { data: eodRows } = await sb
    .from('t05_eod_reports')
    .select('date, closer_name, calls_shown, calls_closed, offers_given, cash_collected')
    .gte('date', firstStart)
    .lte('date', lastEnd)
    .limit(5000);

  const closerKey = normCloserKey(opts.closerEmail);
  const closerFirstName = closerKey.split(' ')[0] ?? '';
  const filteredEod = ((eodRows ?? []) as Array<Record<string, unknown>>).filter((r) => {
    const k = normCloserKey(r.closer_name as string);
    if (!k) return false;
    if (k === closerKey) return true;
    if (closerFirstName && k === closerFirstName) return true;
    // Reciprocal first-name match — email "riley@..." (key "riley")
    // should still claim EOD rows logged as "Riley Chen".
    const kFirst = k.split(' ')[0];
    if (closerFirstName && kFirst === closerFirstName) return true;
    return false;
  });

  // 3. Deal-count actuals for the Blood/Stretch unit tracker — t06_deals_closed.
  //    EOD's calls_closed is a self-report and includes deposits-only deals;
  //    t06 is the canonical "real units closed" source.
  const { data: dealRows } = await sb
    .from('t06_deals_closed')
    .select('date_closed, closer, cash_collected, deal_type')
    .gte('date_closed', firstStart)
    .lte('date_closed', lastEnd)
    .limit(5000);
  const filteredDeals = ((dealRows ?? []) as Array<Record<string, unknown>>).filter((r) => {
    const k = normCloserKey(r.closer as string);
    if (!k) return false;
    if (k === closerKey) return true;
    if (closerFirstName && k === closerFirstName) return true;
    const kFirst = k.split(' ')[0];
    if (closerFirstName && kFirst === closerFirstName) return true;
    return false;
  });

  const weeks: WeekProjection[] = range.map(({ start, end }) => {
    const wStart = isoDate(start);
    const wEnd = isoDate(end);
    let cash = 0, shown = 0, closed = 0;
    // Per-day actuals for the Daily Tracker. Mon-Sun based on the week range.
    const daily: Record<string, { units: number; cash: number }> = {};
    for (let i = 0; i < 7; i++) {
      const d = isoDate(addDays(start, i));
      daily[d] = { units: 0, cash: 0 };
    }
    for (const r of filteredEod) {
      const d = r.date as string;
      if (d >= wStart && d <= wEnd) {
        const c = Number(r.cash_collected ?? 0);
        cash += c;
        // eodShows() corrects the new emoji-EOD format's blank "Showed" box.
        shown += eodShows(r);
        closed += Number(r.calls_closed ?? 0);
        if (daily[d]) daily[d].cash += c;
      }
    }
    // Units = NEW deals from t06 (canonical), per day
    for (const r of filteredDeals) {
      const d = r.date_closed as string;
      if (d >= wStart && d <= wEnd && daily[d]) {
        daily[d].units += 1;
      }
    }
    const daily_actuals = Object.entries(daily)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, v]) => ({ date, units: v.units, cash: v.cash }));

    const t = targetMap.get(wStart);
    // Parse V2 inputs from the notes JSON. Fall back to legacy plain notes.
    const inputs = parseProjectionInputs(t?.notes as string | null);
    // Derived blood/stretch + cash/calls targets. When the row exists but
    // hasn't been migrated yet (e.g. only blood_units stored directly), the
    // stored values still win — derive only when at least one V2 input is set.
    const hasV2 = inputs.scheduled_calls > 0 || inputs.show_pct > 0 ||
                  inputs.close_pct > 0 || inputs.uf_cash_pct > 0;
    const derived = deriveProjectionTargets(inputs);
    return {
      week_start: wStart,
      week_end: wEnd,
      cash_collected_target: t ? Number(t.cash_collected_target ?? 0) : null,
      calls_shown_target:    t ? Number(t.calls_shown_target ?? 0) : null,
      calls_closed_target:   t ? Number(t.calls_closed_target ?? 0) : null,
      blood_units:    hasV2 ? derived.blood_units    : (t ? Number(t.blood_units    ?? 0) : 0),
      blood_cash:     hasV2 ? derived.blood_cash     : (t ? Number(t.blood_cash     ?? 0) : 0),
      stretch_units:  hasV2 ? derived.stretch_units  : (t ? Number(t.stretch_units  ?? 0) : 0),
      stretch_cash:   hasV2 ? derived.stretch_cash   : (t ? Number(t.stretch_cash   ?? 0) : 0),
      scheduled_calls_target: inputs.scheduled_calls,
      expected_show_pct:      inputs.show_pct,
      expected_close_pct:     inputs.close_pct,
      uf_cash_pct:            inputs.uf_cash_pct,
      unit_price:             inputs.unit_price,
      performance_notes:      inputs.performance_notes,
      cash_collected_actual: cash,
      calls_shown_actual:    shown,
      calls_closed_actual:   closed,
      daily_actuals,
      set_by:     (t?.set_by as string) ?? null,
      notes:      (t?.notes as string)  ?? null,
      updated_at: (t?.updated_at as string) ?? null,
    };
  });

  return {
    closer_email: opts.closerEmail,
    weeks,
    schema_missing,
  };
}

/** Upsert one week's targets. set_by tracks who wrote it.
 *
 * V2 (2026-05-19): accepts the new SOP inputs (scheduled_calls, show_pct,
 * close_pct, uf_cash_pct, unit_price, performance_notes). When provided,
 * derives blood/stretch + cash/shown/closed targets server-side and
 * stores the inputs as JSON inside the `notes` column. Legacy direct
 * blood/stretch + cash/calls targets still accepted for back-compat. */
export async function upsertCloserProjection(
  sb: SupabaseClient,
  args: {
    closer_email: string;
    week_start: string;
    // V2 inputs (optional — when set, derive everything below)
    scheduled_calls_target?: number;
    expected_show_pct?: number;
    expected_close_pct?: number;
    uf_cash_pct?: number;
    unit_price?: number;
    performance_notes?: string;
    // Legacy direct targets (used when V2 inputs are absent)
    cash_collected_target?: number;
    calls_shown_target?: number;
    calls_closed_target?: number;
    blood_units?: number;
    blood_cash?: number;
    stretch_units?: number;
    stretch_cash?: number;
    set_by: string;
    notes?: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string; schema_missing?: boolean }> {
  // V2 path: when any of the SOP inputs is provided, derive blood/stretch +
  // cash/calls targets from them so the stored data stays consistent.
  const hasV2 = (args.scheduled_calls_target ?? 0) > 0
             || (args.expected_show_pct ?? 0) > 0
             || (args.expected_close_pct ?? 0) > 0
             || (args.uf_cash_pct ?? 0) > 0
             || (args.unit_price ?? 0) > 0;

  let cash_collected_target = args.cash_collected_target ?? 0;
  let calls_shown_target    = args.calls_shown_target ?? 0;
  let calls_closed_target   = args.calls_closed_target ?? 0;
  let blood_units    = args.blood_units    ?? 0;
  let blood_cash     = args.blood_cash     ?? 0;
  let stretch_units  = args.stretch_units  ?? 0;
  let stretch_cash   = args.stretch_cash   ?? 0;
  let notesPayload: string | null = args.notes ?? null;

  if (hasV2) {
    const inputs: ProjectionInputs = {
      scheduled_calls:   args.scheduled_calls_target ?? 0,
      show_pct:          args.expected_show_pct ?? 0,
      close_pct:         args.expected_close_pct ?? 0,
      uf_cash_pct:       args.uf_cash_pct ?? 0,
      unit_price:        args.unit_price ?? 0,
      performance_notes: args.performance_notes ?? '',
    };
    const d = deriveProjectionTargets(inputs);
    cash_collected_target = d.cash_collected_target;
    calls_shown_target    = d.calls_shown_target;
    calls_closed_target   = d.calls_closed_target;
    blood_units    = d.blood_units;
    blood_cash     = d.blood_cash;
    stretch_units  = d.stretch_units;
    stretch_cash   = d.stretch_cash;
    notesPayload   = serializeProjectionInputs(inputs);
  }

  const { error } = await sb
    .from('t61_closer_projections')
    .upsert(
      {
        closer_email: args.closer_email,
        week_start: args.week_start,
        cash_collected_target,
        calls_shown_target,
        calls_closed_target,
        blood_units, blood_cash, stretch_units, stretch_cash,
        set_by: args.set_by,
        notes: notesPayload,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'closer_email,week_start' },
    );
  if (error) {
    const code = error.code || '';
    const msg = (error.message || '').toLowerCase();
    if (code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache')) {
      return { ok: false, error: 'schema_missing', schema_missing: true };
    }
    return { ok: false, error: error.message };
  }
  return { ok: true };
}
