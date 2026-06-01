-- Migration 0064 — t30_call_scores
--
-- Per-call AI-graded scorecard. One row per Grain (or Fathom) sales call.
-- Pat 2026-05-15: "I want to be able to see, for each call, a
-- grading like this. I can see a breakdown of how they did in each
-- individual point and a link to the call."
--
-- Rubric: 5 phases summing to 100 (matches the screenshot UI Pat
-- shared). Each phase carries a numeric score + a short critique
-- ("Full 6-question discovery", "EVRER pattern executed", etc).
--
-- Grade letters are computed at write-time, not in SQL, so the band
-- can be tuned without a migration:
--   90+ = A, 85+ = A-, 80+ = B+, 75+ = B, 70+ = C+, 60+ = C, 50+ = D, else F
--
-- Outcome captures the call's actual disposition independent of score:
-- a perfectly-graded call can still be "lost" if the prospect ghosted.

CREATE TABLE IF NOT EXISTS t30_call_scores (
  id text PRIMARY KEY,                          -- "call-score-<grain_id>" or uuid

  -- Call identification
  call_date    date NOT NULL,
  rep_email    text,                            -- closer's email
  rep_name     text NOT NULL,                   -- "Tyler" for display
  prospect_name  text,
  prospect_email text,
  practice text,                                -- "Gentle Dental Care"
  market   text,                                -- "Lorton, VA"

  -- Phase scores (5 phases summing to 100)
  discovery_score   integer NOT NULL DEFAULT 0,   -- /20
  discovery_note    text,
  frame_score       integer NOT NULL DEFAULT 0,   -- /20
  frame_note        text,
  objections_score  integer NOT NULL DEFAULT 0,   -- /30
  objections_note   text,
  pricing_score     integer NOT NULL DEFAULT 0,   -- /15
  pricing_note      text,
  close_score       integer NOT NULL DEFAULT 0,   -- /15
  close_note        text,

  total_score integer,                          -- 0-100 (sum or override)
  grade text,                                   -- 'A','A-','B+','B','C+','C','D','F'

  -- Outcome (independent of score)
  outcome text
    CHECK (outcome IS NULL OR outcome IN (
      'warm_pending','closed','lost','disqualified','no_show','tech_failure'
    )),
  outcome_detail text,                          -- "HOT - Follow-up booked May 21 10:00 AM"
  booking_status text
    CHECK (booking_status IS NULL OR booking_status IN ('booked','no_booking','overdue')),

  -- Narrative
  strengths         text,
  critical_failures text,
  summary           text,

  -- External links
  grain_recording_url   text,
  fathom_recording_url  text,
  ghl_contact_id        text,
  cheat_sheet_pdf_url   text,

  -- Provenance
  scored_at  timestamptz NOT NULL DEFAULT now(),
  scored_by  text NOT NULL DEFAULT 'manager',   -- 'claude' | 'manager' | email

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_t30_call_date  ON t30_call_scores (call_date DESC);
CREATE INDEX IF NOT EXISTS idx_t30_rep_email  ON t30_call_scores (rep_email);
CREATE INDEX IF NOT EXISTS idx_t30_grade      ON t30_call_scores (grade);
CREATE INDEX IF NOT EXISTS idx_t30_outcome    ON t30_call_scores (outcome);
