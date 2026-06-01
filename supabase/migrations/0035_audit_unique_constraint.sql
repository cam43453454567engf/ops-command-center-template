-- 0035_audit_unique_constraint.sql
--
-- Bug fix: 0034 created a functional unique index on (lower(email), audit_date)
-- but Supabase's upsert .onConflict('email,audit_date') needs a REAL unique
-- constraint on the literal columns. Postgres can't satisfy ON CONFLICT against
-- a functional index. Result: every webhook write 500'd with
--   "there is no unique or exclusion constraint matching the ON CONFLICT
--    specification"
--
-- Fix: drop the functional index, add a plain UNIQUE constraint on
-- (email, audit_date). Case-insensitive behavior is preserved at the
-- application layer — the webhook + the manual POST endpoint both lowercase
-- email before insert.

drop index if exists t30_ai_roi_audits_email_audit_date_uq;

alter table t30_ai_roi_audits
  add constraint t30_ai_roi_audits_email_audit_date_uq
  unique (email, audit_date);
