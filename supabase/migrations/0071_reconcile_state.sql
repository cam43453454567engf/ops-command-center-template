-- Migration 0071 — reconcile state + alert state
--
-- Pat 2026-05-17 (data-quality Rule 4). Daily reconciliation job
-- compares our dashboard's view of the world against external ground
-- truth (attribution, etc.) and fires a Slack alert when drift exceeds
-- threshold. This table records every reconciliation run + last-state
-- so we can dedupe alerts ("don't fire the same alert every day,
-- only on transitions").

CREATE TABLE IF NOT EXISTS t91_reconcile_runs (
  id          bigserial PRIMARY KEY,
  ran_at      timestamptz NOT NULL DEFAULT now(),
  check_name  text NOT NULL,                    -- 'attribution_vs_t03_bookings_paid_meta', etc.
  window_from date NOT NULL,
  window_to   date NOT NULL,

  -- Expected vs actual
  expected_count integer,                       -- e.g. attribution's count of paid-Meta bookings
  actual_count   integer,                       -- our t03_bookings count for the same window
  delta          integer,                       -- expected_count - actual_count
  delta_pct      numeric(6, 2),                 -- abs(delta) / expected_count * 100

  -- Status
  status text NOT NULL CHECK (status IN ('OK', 'WARN', 'ERROR')),
  threshold_pct numeric(6, 2),                  -- the alert threshold applied
  alert_fired boolean NOT NULL DEFAULT false,
  alert_message text,
  details jsonb                                 -- arbitrary detail blob (sample emails etc.)
);

CREATE INDEX IF NOT EXISTS idx_t91_reconcile_ran_at
  ON t91_reconcile_runs (ran_at DESC);

CREATE INDEX IF NOT EXISTS idx_t91_reconcile_check_name
  ON t91_reconcile_runs (check_name, ran_at DESC);

-- Dedup state — record the most-recent status per check_name so we only
-- fire an alert on transitions (OK→WARN, WARN→OK), not every day during
-- a sustained drift.
CREATE TABLE IF NOT EXISTS t91_reconcile_dedupe (
  check_name text PRIMARY KEY,
  last_status text NOT NULL,
  last_alert_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

NOTIFY pgrst, 'reload schema';
