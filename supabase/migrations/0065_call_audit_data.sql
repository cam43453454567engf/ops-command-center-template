-- Migration 0065 — coaching cheat-sheet payload on t30_call_scores
--
-- Pat 2026-05-15 sent screenshots of a "Coaching Cheat-Sheet" view
-- that goes deeper than the 5-phase scorecard. Each call gets a rich
-- audit doc with multiple sections: objection-handling table (tiered
-- by frequency), weak→strong rephrasings, banned phrases, key moments
-- with timestamps, buying signals, deal risk, coaching note.
--
-- Storing as a single JSONB column rather than 6 separate tables —
-- sections evolve fast and Pat tweaks the rubric mid-flight. The
-- frontend has known renderers for known section keys and ignores
-- unknown ones.
--
-- Shape (all sections optional):
--   {
--     objection_handling: [{ tier: 'T1'|'T2'|'T3', objection, frequency, response }],
--     weak_vs_strong: [{ weak: {phrase, context}, strong: {phrase, context?} }],
--     banned_phrases: [{ phrase, context? }],
--     key_moments:    [{ timestamp, quote, note? }],
--     buying_signals: [{ quote, note? }],
--     deal_risk:      "...",
--     coaching_note:  "..."
--   }

ALTER TABLE t30_call_scores
  ADD COLUMN IF NOT EXISTS audit_data            jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS audit_title           text,
  ADD COLUMN IF NOT EXISTS call_duration_minutes integer;
