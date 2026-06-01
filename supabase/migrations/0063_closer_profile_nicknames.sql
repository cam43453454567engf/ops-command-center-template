-- Migration 0063 — nicknames[] on t60_closer_profiles
--
-- The Slack EOD parser captures whatever name the rep typed:
--   "Jay Gicquel" in Phone Setter EODs
--   "Devin Gicquel" in their dashboard profile
-- The first-name reciprocal match (kFirst === closerFirstName) fails
-- here because "jay" !== "devin". Adding a flexible aliases column on
-- the profile so Pat can manage these per-person without touching
-- code.

ALTER TABLE t60_closer_profiles
  ADD COLUMN IF NOT EXISTS nicknames text[] NOT NULL DEFAULT ARRAY[]::text[];

-- Seed Devin ↔ Jay so the screenshot Pat sent populates without
-- requiring a manual UI edit. Safe to re-run; merges into the existing
-- array without dupes.
UPDATE t60_closer_profiles
SET nicknames = ARRAY(SELECT DISTINCT UNNEST(nicknames || ARRAY['Jay']))
WHERE LOWER(full_name) LIKE 'devin%'
  AND NOT ('Jay' = ANY(nicknames));
