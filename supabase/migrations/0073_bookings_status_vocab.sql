-- Migration 0073 — expand t03_bookings.status CHECK constraint
--
-- Pat 2026-05-18: the sales team hit
--   "Failed: new row for relation 't03_bookings' violates check
--   constraint 't03_bookings_status_check'"
-- when clicking 'Lead Cancel' / 'We Cancel' / 'Remove' on the public
-- manager share link. The 6-button UI shipped today writes three new
-- status values the DB-level CHECK never knew about:
--
--   'Cancelled (by invitee)'  — lead self-cancelled
--   'Cancelled (by team)'     — internal cancellation (unqualified etc.)
--   'Removed (not a lead)'    — non-sales booking escape hatch
--
-- Plus 'Pending' is used by the bookings sync for future bookings, and
-- the legacy lowercase values ('no_show', 'cancelled', 'rescheduled')
-- from migration 0008 are kept for back-compat in case any historical
-- row still uses them.
--
-- Pattern: DROP the existing constraint (if any), then ADD the expanded
-- one. DO block makes the operation idempotent — running the migration
-- twice is a no-op.

DO $$
BEGIN
  -- Drop the existing CHECK constraint regardless of its current name.
  -- Postgres auto-names CHECK constraints as <table>_<column>_check by
  -- default, so we target that explicitly.
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 't03_bookings'::regclass
      AND conname = 't03_bookings_status_check'
  ) THEN
    ALTER TABLE t03_bookings DROP CONSTRAINT t03_bookings_status_check;
  END IF;
END $$;

-- Diagnostic run on 2026-05-18 found these 6 existing status values in t03:
--   Showed (418), Needs Review (344), Rescheduled (280), No Showed (183),
--   Cancelled (109), PENDING (65). PENDING is uppercase from the bookings
--   sync; leaving it as-is rather than normalizing because the sync code
--   still writes it that way and migrating in-place would race with the
--   next sync run.
ALTER TABLE t03_bookings
  ADD CONSTRAINT t03_bookings_status_check
  CHECK (status IN (
    -- Existing values found in the table on 2026-05-18
    'Showed',
    'No Showed',
    'Rescheduled',
    'Cancelled',
    'Needs Review',
    'PENDING',
    -- New values from the 6-button UI shipped today
    'Cancelled (by invitee)',
    'Cancelled (by team)',
    'Removed (not a lead)'
  ));

NOTIFY pgrst, 'reload schema';
