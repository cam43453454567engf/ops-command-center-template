-- 0042_ad_factory.sql
--
-- Ad Factory tables — ported from the standalone Convex export (see
-- ad-factory-export.zip). Four tables + a Supabase Storage bucket for
-- generated images.
--
-- Architecture (mirrors the original):
--   t40_ad_generations    — one row per "run" of the factory (ad type, qty, category)
--   t41_ad_concepts       — AI-generated concepts (hook + angle + category)
--                           with approval flag — closer reviews before scripts run
--   t42_ad_scripts        — final scripts/copy + optional generated image URL
--   t43_ad_knowledge_base — training docs that feed the AI prompts
--
-- Storage bucket `ad-factory-images` is created via the storage.buckets
-- table at the bottom (Supabase doesn't expose a CREATE BUCKET DDL — we
-- insert directly into the meta table the same way Supabase Studio does).

create table if not exists t40_ad_generations (
  id            uuid        primary key default gen_random_uuid(),
  name          text        not null,
  ad_type       text        not null check (ad_type in ('video', 'image', 'both')),
  quantity      int         not null default 5,
  category      text,                              -- 'A' | 'B' | 'C' | 'D' | 'mixed'
  industry      text,
  notes         text,
  status        text        not null default 'configuring'
    check (status in ('configuring', 'ideating', 'reviewing', 'generating', 'complete', 'error')),
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists t40_ad_generations_created_at_idx on t40_ad_generations(created_at desc);
create index if not exists t40_ad_generations_status_idx     on t40_ad_generations(status);

create table if not exists t41_ad_concepts (
  id             uuid        primary key default gen_random_uuid(),
  generation_id  uuid        not null references t40_ad_generations(id) on delete cascade,
  title          text        not null,
  category       text        not null,                          -- A | B | C | D
  hook           text        not null,
  angle          text        not null,
  industry       text,
  ad_type        text        not null check (ad_type in ('video', 'image')),
  approved       boolean     not null default false,
  created_at     timestamptz not null default now()
);

create index if not exists t41_ad_concepts_generation_idx on t41_ad_concepts(generation_id);
create index if not exists t41_ad_concepts_approved_idx   on t41_ad_concepts(approved);

create table if not exists t42_ad_scripts (
  id              uuid        primary key default gen_random_uuid(),
  concept_id      uuid        not null references t41_ad_concepts(id) on delete cascade,
  generation_id   uuid        not null references t40_ad_generations(id) on delete cascade,
  ad_type         text        not null check (ad_type in ('video', 'image')),
  title           text        not null,
  content         text        not null,           -- full script (video) OR full_copy (image)
  category        text        not null,
  word_count      int         not null default 0,
  est_duration_sec int,
  -- Image-specific structured fields (NULL for video):
  headline        text,                           -- 3-7 words
  image_text      text,                           -- 15-20 words appearing on the image
  visual_direction text,                          -- art-direction prompt for the image gen
  image_url       text,                           -- Supabase Storage public URL
  created_at      timestamptz not null default now()
);

create index if not exists t42_ad_scripts_generation_idx on t42_ad_scripts(generation_id);
create index if not exists t42_ad_scripts_concept_idx    on t42_ad_scripts(concept_id);

create table if not exists t43_ad_knowledge_base (
  id          uuid        primary key default gen_random_uuid(),
  title       text        not null,
  content     text        not null,
  type        text        not null check (type in ('skill', 'competitor_breakdown', 'image_ad_example', 'video_ad_example', 'custom')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists t43_ad_knowledge_base_type_idx on t43_ad_knowledge_base(type);

-- Auto-touch updated_at trigger (re-used for generations + KB).
create or replace function ad_factory_touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end;
$$;

drop trigger if exists t40_ad_generations_touch on t40_ad_generations;
create trigger t40_ad_generations_touch
  before update on t40_ad_generations
  for each row execute function ad_factory_touch_updated_at();

drop trigger if exists t43_ad_knowledge_base_touch on t43_ad_knowledge_base;
create trigger t43_ad_knowledge_base_touch
  before update on t43_ad_knowledge_base
  for each row execute function ad_factory_touch_updated_at();

-- ── Storage bucket for generated ad images ─────────────────────────────────
-- Public bucket so DALL-E images stamped here can be embedded in Slack +
-- the dashboard without signed URLs.

insert into storage.buckets (id, name, public, created_at, updated_at)
values ('ad-factory-images', 'ad-factory-images', true, now(), now())
on conflict (id) do nothing;
