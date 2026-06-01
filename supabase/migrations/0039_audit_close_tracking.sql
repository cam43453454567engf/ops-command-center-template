-- 0039_audit_close_tracking.sql
--
-- Adds the columns needed to (a) auto-flip audit rows to Closed when a
-- "Pew Pew" notification lands in #new-clients, and (b) compute the
-- top-strip metrics (sales-cycle length, upfront-cash %, etc.).

alter table t30_ai_roi_audits add column if not exists kickoff_at         timestamptz;
alter table t30_ai_roi_audits add column if not exists date_closed        date;
alter table t30_ai_roi_audits add column if not exists cash_collected     numeric(12,2);
alter table t30_ai_roi_audits add column if not exists contracted_revenue numeric(12,2);

create index if not exists t30_ai_roi_audits_date_closed_idx on t30_ai_roi_audits(date_closed);
create index if not exists t30_ai_roi_audits_kickoff_at_idx  on t30_ai_roi_audits(kickoff_at);
