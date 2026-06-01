-- 0054_hotlist_manager_scope.sql
-- 2026-05-12: Pat wants a single share link for his sales manager
-- that covers the overview + drilling into any closer's list. Adds a
-- `scope` column to t41_hotlist_share_tokens with two values:
--   'closer'  → existing per-closer link, closer_email is required
--   'manager' → covers the overview and every closer's list
--
-- Already applied to prod via admin_exec_sql on 2026-05-12; this file
-- is the source-of-truth replay.

alter table public.t41_hotlist_share_tokens
  add column if not exists scope text not null default 'closer'
  check (scope in ('closer','manager'));

-- The closer-scope unique constraint must not block manager rows. Drop
-- the column-level unique (if it exists) and use partial unique indexes.
alter table public.t41_hotlist_share_tokens
  drop constraint if exists t41_hotlist_share_tokens_closer_email_key;

create unique index if not exists t41_share_tokens_per_closer_unique
  on public.t41_hotlist_share_tokens (closer_email)
  where scope = 'closer';

-- One active manager token at a time. Revoked rows are exempt so we can
-- mint a fresh token after revocation without a unique violation.
create unique index if not exists t41_share_tokens_one_manager
  on public.t41_hotlist_share_tokens (scope)
  where scope = 'manager' and revoked_at is null;
