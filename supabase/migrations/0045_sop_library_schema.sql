-- 0045_sop_library_schema.sql
--
-- Schema for the SOP Library section.
-- Source-of-truth spec: ~/Downloads/sop_library_spec.md (8 tables).
--
-- Naming convention t50-t57 mirrors the existing dashboard pattern
-- (ad-factory uses t40-t43, projections use t21, etc.). All tables
-- prefixed with `t5x_sop_` so they group together in pgAdmin / supabase
-- dashboard listings.
--
-- Auth model: role-switcher / single shared password (existing dashboard
-- middleware). team_members is data, not auth — operator toggles "view
-- as Marcus" / "view as CEO" via a sidebar role-switcher (Phase 3+).
-- A real per-user auth layer can drop in later without re-shaping these
-- tables; module_completions is keyed by team_member.id which would
-- map 1:1 to a future users.id.

/* ── 1. Roles ────────────────────────────────────────────────────── */
create table if not exists t50_sop_roles (
  id                    uuid        primary key default gen_random_uuid(),
  name                  text        not null,
  department            text        not null,                     -- ceo|ops|sales|creative|client|marketing
  bootcamp_name         text,                                     -- e.g. "Media Buyer Bootcamp"
  visible_departments   text[]      not null default '{}',        -- which Directory tabs this role sees
  offers                text[]      not null default '{}',        -- ai_installation|coaching|all
  color                 text        not null default '#3b82f6',   -- hex for UI
  icon                  text        not null default '👤',         -- emoji
  invite_code           text        unique,                       -- short code for invite URLs (Phase 4+)
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index if not exists t50_sop_roles_dept_idx on t50_sop_roles(department);

/* ── 2. Team members ─────────────────────────────────────────────── */
create table if not exists t51_sop_team_members (
  id          uuid        primary key default gen_random_uuid(),
  name        text        not null,
  email       text        unique not null,
  role_id     uuid        references t50_sop_roles(id) on delete set null,
  user_type   text        not null default 'team_member' check (user_type in ('ceo', 'team_member')),
  status      text        not null default 'active'      check (status in ('active', 'pending', 'completed')),
  start_date  date,
  avatar      text,                                  -- emoji or initials
  created_at  timestamptz not null default now()
);
create index if not exists t51_sop_team_members_role_idx on t51_sop_team_members(role_id);

/* ── 3. Bootcamps ────────────────────────────────────────────────── */
create table if not exists t52_sop_bootcamps (
  id            uuid        primary key default gen_random_uuid(),
  name          text        not null,
  slug          text        unique not null,
  offer         text        not null,                  -- ai_installation|coaching|all
  role          text,                                  -- target role name (loose ref)
  department    text        not null,
  description   text,
  ramp_up_days  int,
  icon          text        not null default '📚',
  color         text        not null default '#3b82f6',
  sort_order    int         not null default 0,        -- order in the team-member view
  created_at    timestamptz not null default now()
);

/* ── 4. Bootcamp folders (sequential — the locking layer) ────────── */
create table if not exists t53_sop_bootcamp_folders (
  id            uuid        primary key default gen_random_uuid(),
  bootcamp_id   uuid        not null references t52_sop_bootcamps(id) on delete cascade,
  name          text        not null,
  sort_order    int         not null,                  -- 1, 2, 3, ... — folder.order > 1 locks until prev complete
  created_at    timestamptz not null default now(),
  unique (bootcamp_id, sort_order)
);
create index if not exists t53_sop_bootcamp_folders_bootcamp_idx on t53_sop_bootcamp_folders(bootcamp_id);

/* ── 5. Bootcamp modules ─────────────────────────────────────────── */
create table if not exists t54_sop_bootcamp_modules (
  id              uuid        primary key default gen_random_uuid(),
  folder_id       uuid        not null references t53_sop_bootcamp_folders(id) on delete cascade,
  name            text        not null,
  sort_order      int         not null,
  video_url       text,                                -- Loom link (optional)
  video_duration  text,                                -- "12 min" string
  sop_link        text,                                -- Google Doc link (optional)
  is_static       boolean     not null default false,  -- "Use Mine" vs "Dynamic - To Create"
  description     text,
  created_at      timestamptz not null default now()
);
create index if not exists t54_sop_bootcamp_modules_folder_idx on t54_sop_bootcamp_modules(folder_id);

/* ── 6. Module completions (per team member) ─────────────────────── */
create table if not exists t55_sop_module_completions (
  id              uuid        primary key default gen_random_uuid(),
  team_member_id  uuid        not null references t51_sop_team_members(id) on delete cascade,
  module_id       uuid        not null references t54_sop_bootcamp_modules(id) on delete cascade,
  completed       boolean     not null default false,
  completed_date  date,
  created_at      timestamptz not null default now(),
  unique (team_member_id, module_id)
);
create index if not exists t55_sop_module_completions_member_idx on t55_sop_module_completions(team_member_id);

/* ── 7. Ongoing SOPs (the flat directory) ────────────────────────── */
create table if not exists t56_sop_ongoing (
  id          uuid        primary key default gen_random_uuid(),
  name        text        not null,
  position    text,                                    -- target position (loose ref to known list)
  department  text        not null,                    -- ceo|ops|sales|creative|client|marketing
  offer       text        not null default 'all',      -- ai_installation|coaching|all
  link        text,                                    -- Google Doc / Loom URL
  link_type   text        default 'google_doc' check (link_type in ('google_doc', 'loom', 'notion', 'other')),
  software    text,                                    -- single tag: Airtable, Slack, etc.
  tags        text[]      not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists t56_sop_ongoing_dept_idx     on t56_sop_ongoing(department);
create index if not exists t56_sop_ongoing_position_idx on t56_sop_ongoing(position);

/* ── 8. CEO Vault (CEO-only personal SOPs) ───────────────────────── */
create table if not exists t57_sop_ceo_vault (
  id           uuid        primary key default gen_random_uuid(),
  name         text        not null,
  category     text        not null,                   -- Strategy|Finance|HR|Events|Product
  link         text,
  link_type    text        default 'google_doc' check (link_type in ('google_doc', 'loom', 'notion', 'other')),
  description  text,
  sort_order   int         not null default 0,
  created_at   timestamptz not null default now()
);
