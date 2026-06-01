-- 0041_audit_status_rename.sql
--
-- Renames 'Audit Call Taken - Follow Up' → 'Call Taken - Follow Up'
-- (Pat 2026-05-06: drop the redundant 'Audit' prefix).
--
-- Migrate existing rows BEFORE swapping the check constraint.

alter table t30_ai_roi_audits
  drop constraint if exists t30_ai_roi_audits_status_check;

update t30_ai_roi_audits set status = 'Call Taken - Follow Up'
  where status = 'Audit Call Taken - Follow Up';

alter table t30_ai_roi_audits
  add constraint t30_ai_roi_audits_status_check
  check (status in (
    'Audit Pending',
    'ROI Audit Call Booked',
    'Call Taken - Follow Up',
    'Closed',
    'Didn''t Close - Lost Deal'
  ));
