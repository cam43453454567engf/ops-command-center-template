-- Migration 0058 — coaching logs + action items
--
-- t62_coaching_logs: one row per call coached. The 13 dimension scores
-- live in a JSONB column so the framework can evolve without DB churn.
-- Pat's DEMO Call Coaching Log PDF is the source of the dimension
-- list; we ship sensible defaults in code and Pat can rename live.
--
-- t63_action_items: tasks spawned from a coaching log, each defaulting
-- to a 48h check-in cadence (Pat's coaching rhythm).

CREATE TABLE IF NOT EXISTS t62_coaching_logs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  closer_email  text NOT NULL,

  -- The call being coached
  call_date           date NOT NULL,
  prospect_name       text,
  prospect_email      text,
  grain_recording_url text,                -- so the coach can re-listen
  call_outcome        text,                -- 'closed','no_close','no_show','rescheduled','other'

  -- Aggregate (mean of dimension scores, or manually set)
  overall_score numeric,                   -- 1-10

  -- Per-dimension scores. Shape:
  -- { "<dimension_key>": { "score": 8, "notes": "..." }, ... }
  dimension_scores jsonb NOT NULL DEFAULT '{}'::jsonb,

  summary    text,                         -- coach's overall takeaways
  coached_by text NOT NULL,                -- email of the coach (usually Pat)

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_t62_closer       ON t62_coaching_logs (closer_email);
CREATE INDEX IF NOT EXISTS idx_t62_call_date    ON t62_coaching_logs (call_date DESC);
CREATE INDEX IF NOT EXISTS idx_t62_created_at   ON t62_coaching_logs (created_at DESC);


CREATE TABLE IF NOT EXISTS t63_action_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  closer_email    text NOT NULL,
  coaching_log_id uuid REFERENCES t62_coaching_logs(id) ON DELETE CASCADE,

  description text NOT NULL,
  due_at      timestamptz NOT NULL,        -- defaults to created_at + 48h

  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'checked_in', 'completed', 'overdue', 'skipped')),

  -- 48h check-in
  check_in_note text,
  checked_in_at timestamptz,
  completed_at  timestamptz,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_t63_closer ON t63_action_items (closer_email);
CREATE INDEX IF NOT EXISTS idx_t63_status ON t63_action_items (status);
CREATE INDEX IF NOT EXISTS idx_t63_due_at ON t63_action_items (due_at);
CREATE INDEX IF NOT EXISTS idx_t63_log    ON t63_action_items (coaching_log_id);
