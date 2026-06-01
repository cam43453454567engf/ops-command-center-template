-- Migration 0057 — t61_closer_projections
--
-- Per-closer, per-week targets. Closers set their own; manager (Pat)
-- can override. Surfaced on the Closer Profile Projections tab and used
-- in the Monday call to compare last-week actuals vs target.
--
-- Unique on (closer_email, week_start). week_start is always a Monday
-- (canonical week boundary across the dashboard).

CREATE TABLE IF NOT EXISTS t61_closer_projections (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  closer_email  text NOT NULL,
  week_start    date NOT NULL,

  -- Three core inputs the closer commits to:
  --   1. cash they're going to collect
  --   2. calls they're going to take (shown) — the input that drives 1
  --   3. deals they're going to close — the output that yields 1
  cash_collected_target  numeric NOT NULL DEFAULT 0,
  calls_shown_target     integer NOT NULL DEFAULT 0,
  calls_closed_target    integer NOT NULL DEFAULT 0,

  -- Who last edited this row. 'closer' = via their share link,
  -- 'manager' = via the internal page, or a literal email.
  set_by   text NOT NULL DEFAULT 'closer',
  notes    text,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (closer_email, week_start)
);

CREATE INDEX IF NOT EXISTS idx_t61_closer ON t61_closer_projections (closer_email);
CREATE INDEX IF NOT EXISTS idx_t61_week   ON t61_closer_projections (week_start DESC);
