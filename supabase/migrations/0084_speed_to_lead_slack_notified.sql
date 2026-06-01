-- Migration 0084 — Slack dedupe for the slow-lead alert cron.
--
-- Pat 2026-05-19: /api/cron/slow-lead-alert runs every 5 min and
-- pings #new-leads-and-texts when a setter hasn't responded to a fresh
-- lead within 5 minutes. We don't want to ping for the same lead on
-- consecutive cron ticks — set this column when we post, skip rows
-- where it's already set.
--
-- NULL = never pinged. timestamptz = ping time.

ALTER TABLE t27_speed_to_lead
  ADD COLUMN IF NOT EXISTS slack_notified_at timestamptz;
