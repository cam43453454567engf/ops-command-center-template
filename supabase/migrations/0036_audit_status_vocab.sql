-- 0036_audit_status_vocab.sql
--
-- New canonical status vocabulary (Pat 2026-05-05):
--   1. Audit Pending                  — deposit just paid, no kickoff booked
--   2. ROI Audit Call Booked          — kickoff Calendly booking exists
--   3. Audit Call Taken - Follow Up   — kickoff date in the past, not Closed/Lost
--   4. Closed                         — paid the rest, deal won
--   5. Didn't Close - Lost Deal       — explicit loss
--
-- Replaces the prior set: Audit Pending / In Progress / Pending Partner /
-- Delayed / Closed / Lost.
--
-- Existing rows: collapse the old transitional statuses into the new set
-- BEFORE replacing the check constraint (otherwise the new constraint
-- rejects the migrate).

alter table t30_ai_roi_audits
  drop constraint if exists t30_ai_roi_audits_status_check;

update t30_ai_roi_audits set status = 'ROI Audit Call Booked'
  where status in ('In Progress');
update t30_ai_roi_audits set status = 'Audit Pending'
  where status in ('Pending Partner', 'Delayed');
update t30_ai_roi_audits set status = 'Didn''t Close - Lost Deal'
  where status in ('Lost');

alter table t30_ai_roi_audits
  alter column status set default 'Audit Pending';

alter table t30_ai_roi_audits
  add constraint t30_ai_roi_audits_status_check
  check (status in (
    'Audit Pending',
    'ROI Audit Call Booked',
    'Audit Call Taken - Follow Up',
    'Closed',
    'Didn''t Close - Lost Deal'
  ));
