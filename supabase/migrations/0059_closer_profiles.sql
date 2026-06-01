-- Migration 0059 — t60_closer_profiles
--
-- Master record per closer. Until now everything was derived from
-- t40_hotlist.closer_email + t05_eod_reports.closer_name, which means
-- the dashboard only knew the email local-part — not the closer's full
-- name, avatar, role, or which offer they sell.
--
-- This table makes the Sales Team Profile cards real:
--   - Avatar circle (uploaded to the existing 'avatars' bucket)
--   - Full name (so "Jordan Avery" doesn't render as "Jordan.shaw")
--   - Role + offer tag (e.g. "Closer · AI Installation")
--   - is_active so leavers stay in history but drop off the team grid
--
-- closer_email is the canonical key — every other sales table already
-- normalises against it.

CREATE TABLE IF NOT EXISTS t60_closer_profiles (
  closer_email text PRIMARY KEY,
  full_name    text NOT NULL,
  avatar_url   text,
  role         text NOT NULL DEFAULT 'closer'
                 CHECK (role IN ('closer', 'setter', 'csm', 'manager')),
  offer        text,                      -- 'AI Installation' / 'Pro Plan' / 'Coaching' / etc.
  start_date   date,
  is_active    boolean NOT NULL DEFAULT true,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_t60_active ON t60_closer_profiles (is_active);
CREATE INDEX IF NOT EXISTS idx_t60_role   ON t60_closer_profiles (role);
