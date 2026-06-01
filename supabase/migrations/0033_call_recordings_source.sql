-- 0033_call_recordings_source.sql
--
-- Background: we're migrating from Grain → Fathom for call recordings. During
-- the transition both systems will be writing to t04_call_recordings, so we
-- need a `source` column to:
--   1. Distinguish where each row came from
--   2. Power the dedup logic in the Fathom sync worker (skip writing a Fathom
--      row if a Grain row already exists for the same prospect/date and is
--      already scored — avoids re-scoring the same call twice)
--   3. Allow the scoring/calls route to branch on auth scheme
--      (Grain uses Bearer tokens for transcript URLs; Fathom uses X-Api-Key)
--
-- All existing rows are stamped 'grain' since that's the only source up to now.

alter table t04_call_recordings
  add column if not exists source text not null default 'grain';

-- Constrain to known sources. New sources can be added by altering this.
alter table t04_call_recordings
  drop constraint if exists t04_call_recordings_source_check;
alter table t04_call_recordings
  add constraint t04_call_recordings_source_check
  check (source in ('grain', 'fathom'));

create index if not exists t04_call_recordings_source_idx
  on t04_call_recordings(source);

-- Composite index for the dedup lookup the Fathom sync does on every row.
create index if not exists t04_call_recordings_prospect_date_idx
  on t04_call_recordings(prospect_name, call_date);
