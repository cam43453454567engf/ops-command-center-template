-- 0074_marketing_factory.sql
--
-- Generalises the Ad Factory tables into a Marketing Asset Factory.
-- Adds asset_type to t40, tags to t43, meta jsonb to t42, and broadens
-- the ad_type CHECK constraints on t41/t42 so new asset types
-- (email_batch / vsl / thank_you_video / retargeting_content) can share
-- the existing concept + script tables.
--
-- Backwards compatible: existing rows are backfilled (ad → video_ad/image_ad)
-- and the new columns default sensibly so old code keeps working.

-- ── t40_ad_generations: add asset_type ────────────────────────────────────
alter table t40_ad_generations
  add column if not exists asset_type text not null default 'video_ad';

update t40_ad_generations
   set asset_type = case
     when ad_type = 'video' then 'video_ad'
     when ad_type = 'image' then 'image_ad'
     when ad_type = 'both'  then 'video_ad'  -- 'both' rows get split into separate generations going forward
     else 'video_ad'
   end
 where asset_type = 'video_ad';

alter table t40_ad_generations
  drop constraint if exists t40_ad_generations_asset_type_check;
alter table t40_ad_generations
  add constraint t40_ad_generations_asset_type_check
  check (asset_type in (
    'video_ad', 'image_ad',
    'email_batch', 'vsl', 'thank_you_video', 'retargeting_content'
  ));

create index if not exists t40_ad_generations_asset_type_idx
  on t40_ad_generations(asset_type);

-- ── t41_ad_concepts: broaden ad_type to cover non-ad asset types ──────────
-- Email batches + retargeting have a concept phase (pick which angles to
-- write); VSL + thank-you don't. The column name stays `ad_type` for now
-- to avoid touching the existing concept-generation code path. We can
-- rename to `unit_type` in a later cleanup migration.
alter table t41_ad_concepts
  drop constraint if exists t41_ad_concepts_ad_type_check;
alter table t41_ad_concepts
  add constraint t41_ad_concepts_ad_type_check
  check (ad_type in (
    'video', 'image',
    'email', 'vsl', 'thank_you', 'retargeting'
  ));

-- ── t42_ad_scripts: broaden ad_type + add meta jsonb ──────────────────────
-- meta holds asset-type-specific structured fields that don't fit the
-- existing ad-shaped columns:
--   email_batch       → { day: 'Mon', subject, preview, cta }
--   vsl               → { sections: { hook, lead, problem, ... }, runtime_min }
--   thank_you_video   → { runtime_sec, offer_purchased }
--   retargeting       → { objection, format }
alter table t42_ad_scripts
  drop constraint if exists t42_ad_scripts_ad_type_check;
alter table t42_ad_scripts
  add constraint t42_ad_scripts_ad_type_check
  check (ad_type in (
    'video', 'image',
    'email', 'vsl', 'thank_you', 'retargeting'
  ));

alter table t42_ad_scripts
  add column if not exists meta jsonb;

-- ── t43_ad_knowledge_base: add tags ───────────────────────────────────────
-- Tags scope which builder loads which KB entries. An entry can carry
-- multiple tags (e.g. an email-examples doc tagged ['email','retargeting']
-- shows up for both builders). Existing rows default to ['general'] so
-- they continue to feed every builder until they're retagged.
alter table t43_ad_knowledge_base
  add column if not exists tags text[] not null default array['general'];

create index if not exists t43_ad_knowledge_base_tags_idx
  on t43_ad_knowledge_base using gin (tags);
