-- Migration 0066 — t08_expenses.status
--
-- Pat 2026-05-17: the "Flagged Transactions" list on /week was
-- including failed/declined card charges. Until now t08 had no status
-- column at all — the Mercury mapper skipped status='failed' at sync
-- time, but other failure statuses (cancelled, declined, reversed,
-- voided, rejected, refused, expired) were slipping through.
--
-- Adding a status column lets the read-side filter rows reliably AND
-- gives the team a way to audit what got dropped. Backfilled to NULL
-- for existing rows (treated as 'completed' downstream for back-compat).

ALTER TABLE t08_expenses
  ADD COLUMN IF NOT EXISTS status text;

CREATE INDEX IF NOT EXISTS idx_t08_status ON t08_expenses (status);

-- Optional cleanup once the new sync has populated status — wipe any
-- already-categorised failure rows. Commented out so it doesn't run
-- automatically; Pat can paste this in Supabase after the next sync.
--
--   DELETE FROM t08_expenses
--   WHERE LOWER(status) IN ('failed','cancelled','declined','reversed',
--                           'voided','rejected','refused','expired');
