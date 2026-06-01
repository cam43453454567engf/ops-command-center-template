-- Migration 0060 — pros + feedback columns on t62_coaching_logs
--
-- The screenshot spec splits the coach's narrative into:
--   - PROS    (what the closer did well — green section)
--   - FEEDBACK (what to fix — amber section)
--
-- Migration 0058 only had a single `summary` column. Keep it for back-
-- compat reads, but new logs write pros + feedback.

ALTER TABLE t62_coaching_logs
  ADD COLUMN IF NOT EXISTS pros     text,
  ADD COLUMN IF NOT EXISTS feedback text;
