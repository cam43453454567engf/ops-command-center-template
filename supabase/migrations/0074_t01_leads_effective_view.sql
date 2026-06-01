-- Migration 0074 — t01_leads_effective view
--
-- Pat 2026-05-18: source overrides (written to t16_overrides via the
-- Unknown Source share link, Daily Review Queue dropdown, etc.) weren't
-- being applied consistently across the dashboard. /api/data/leads (used
-- by Review Queue) correctly applied overrides via dataSources.ts, but
-- /api/main/funnel-by-source and /api/main/ai-funnel read t01_leads.source
-- DIRECTLY, ignoring the override layer. Net result: classifying a lead
-- as Facebook Ads via the share link updated the CRM but NOT the Main
-- Dashboard Sales Funnel by Source card — defeating the whole purpose of
-- the Review Queue workflow.
--
-- This view pre-joins t01_leads with t16_overrides so every API that
-- reads sales-attribution data sees the corrected value automatically.
-- The view exposes:
--   - All t01_leads columns (drop-in replacement)
--   - `source` column = effective (override-applied) value
--   - `raw_source` column = original t01_leads.source (diagnostic)
--   - `removed_at_override` column = non-null when soft-deleted via Remove button
--
-- Going forward (CLAUDE.md rule 16): any API doing source attribution
-- analytics MUST read from t01_leads_effective, not t01_leads directly.
-- The raw table is only for sync writes and audit queries.

CREATE OR REPLACE VIEW t01_leads_effective AS
SELECT
  l.id,
  l.date,
  l.name,
  l.email,
  l.phone,
  l.app_answers,
  l.campaign_name,
  l.ad_set_name,
  l.ad_name,
  l.campaign_id,
  l.ad_set_id,
  l.ad_id,
  l.contact_link,
  l.offer,
  l.created_at,
  l.updated_at,
  -- Effective source: override wins, falls back to raw t01_leads.source.
  COALESCE(o_source.corrected #>> '{}', l.source) AS source,
  -- Raw source preserved for diagnostic queries (e.g. "did the GHL sync
  -- correctly classify this lead, separately from the manual override?").
  l.source AS raw_source,
  -- Non-null when a t16_overrides.removed_at row exists for this lead.
  -- Used by APIs that want to exclude soft-deleted leads from analytics.
  o_removed.corrected #>> '{}' AS removed_at_override
FROM t01_leads l
LEFT JOIN t16_overrides o_source
  ON o_source.table_name = 't01_leads'
  AND o_source.row_id = l.id
  AND o_source.field = 'source'
LEFT JOIN t16_overrides o_removed
  ON o_removed.table_name = 't01_leads'
  AND o_removed.row_id = l.id
  AND o_removed.field = 'removed_at';

NOTIFY pgrst, 'reload schema';
