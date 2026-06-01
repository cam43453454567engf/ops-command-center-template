-- Migration 0061 — blood + stretch goals on t61_closer_projections
--
-- The Overview tab's "Projection vs Actual — This Week" block needs
-- two committed targets per week (instead of the single one from
-- migration 0057):
--
--   - Blood goal:    minimum acceptable performance
--   - Stretch goal:  what the closer is reaching for
--
-- Both are stored as units (deals) + cash. Actual is computed live
-- from t06_deals_closed + t05_eod_reports, not stored here.

ALTER TABLE t61_closer_projections
  ADD COLUMN IF NOT EXISTS blood_units    integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS blood_cash     numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stretch_units  integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stretch_cash   numeric NOT NULL DEFAULT 0;
