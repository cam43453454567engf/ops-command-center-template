-- 0040_audit_sort_order.sql
--
-- Adds sort_order so the audit pipeline can be drag-reordered. New rows
-- default to extract(epoch from now()) so the most-recently-added row
-- always lands at the top. Manual drag updates rewrite sort_order to a
-- midpoint between neighbours.

alter table t30_ai_roi_audits
  add column if not exists sort_order double precision
  default extract(epoch from now());

-- Backfill: every existing row gets sort_order keyed off audit_date so
-- the initial order mirrors the date-desc sort that was in use before.
update t30_ai_roi_audits
  set sort_order = extract(epoch from coalesce(audit_date, current_date)) + extract(epoch from created_at) / 1000000
  where sort_order is null;

create index if not exists t30_ai_roi_audits_sort_order_idx
  on t30_ai_roi_audits(sort_order desc);
