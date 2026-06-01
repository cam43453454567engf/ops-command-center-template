-- 0035_t30_deal_id.sql
-- 2026-05-11: kill the fragile email-match between t30_ai_roi_audits and
-- t06_deals_closed by adding a direct foreign key.
--
-- Background: every closed audit needs to look up the full-build cash from
-- t06 (the audit form's own cash_collected column is often NULL). The
-- previous chain matched on lowercase(trim(email)) which silently failed
-- whenever the closer typo'd the email in #new-clients or used a different
-- contact email than the one on the audit form (Carla Rey / Redi Rapal
-- being the canonical example).
--
-- This migration:
--   1. Adds nullable deal_id column referencing t06_deals_closed(id).
--   2. Backfills it for every t30 row with a known email by matching to
--      the closest-date t06 'new' deal.
--
-- Going forward the AI Funnel API joins on deal_id directly. Email fallback
-- kept for rows that still don't have a deal_id (audit hasn't closed yet,
-- or backfill couldn't find a match).

ALTER TABLE t30_ai_roi_audits
  ADD COLUMN IF NOT EXISTS deal_id text REFERENCES t06_deals_closed(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS t30_deal_id_idx
  ON t30_ai_roi_audits (deal_id) WHERE deal_id IS NOT NULL;

-- Backfill: for each t30 row with an email, find the closest t06 'new' deal
-- by email (case-insensitive, trimmed). When multiple match, pick the one
-- whose date_closed is closest to t30.audit_date — that's the build close
-- for THIS specific audit (renewals / upsells get sorted lower).
UPDATE t30_ai_roi_audits t30
SET deal_id = sub.t06_id
FROM (
  SELECT DISTINCT ON (t30_inner.id)
    t30_inner.id AS t30_id,
    t06.id AS t06_id
  FROM t30_ai_roi_audits t30_inner
  JOIN t06_deals_closed t06
    ON LOWER(TRIM(COALESCE(t06.email, ''))) = LOWER(TRIM(COALESCE(t30_inner.email, '')))
   AND LOWER(TRIM(COALESCE(t30_inner.email, ''))) <> ''
  WHERE t06.deal_type IN ('new', 'upsell')
  ORDER BY
    t30_inner.id,
    ABS(EXTRACT(EPOCH FROM (
      t06.date_closed::timestamp - t30_inner.audit_date::timestamp
    ))) ASC
) sub
WHERE t30.id = sub.t30_id
  AND t30.deal_id IS NULL;
