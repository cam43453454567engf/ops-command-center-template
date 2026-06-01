-- 0038_audit_last_fu.sql
--
-- Adds last_fu_date so the Audit pipeline can show both "Last FU" (when
-- we last followed up) and "Next FU" (the existing follow_up_date column,
-- which now represents the next scheduled follow-up). The "FU done"
-- action button on the audits page sets last_fu_date=today and
-- follow_up_date=tomorrow in one click.

alter table t30_ai_roi_audits
  add column if not exists last_fu_date date;

create index if not exists t30_ai_roi_audits_last_fu_idx
  on t30_ai_roi_audits(last_fu_date);
