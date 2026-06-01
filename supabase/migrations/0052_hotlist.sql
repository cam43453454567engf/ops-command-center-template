-- 0052_hotlist.sql
-- 2026-05-12: per-closer hot-list with these adaptations for Ops
-- Command Center:
--   1. Added closer_email column — every row belongs to one closer
--      (jordan.avery@acme.example.com, riley.chen@acme.example.com,
--      casey@acme.example.com, etc.)
--   2. Added share_token for public per-closer mirror links (Phase 2)
--   3. Stays internal-only for now; team_token middleware extension comes
--      in a follow-up migration
--
-- Same field set as the imported sheet UI so the port is near-1:1.

create table if not exists public.t40_hotlist (
  id uuid primary key default gen_random_uuid(),
  closer_email text not null,
  name text not null,
  type text not null default 'new_client'
    check (type in ('new_client', 'affiliate', 'hiring', 'other')),
  status text not null default 'cold'
    check (status in (
      'cold','dm_sent','follow_up_later','call_booked',
      'deposit_taken','deal_closed','lost'
    )),
  last_fu date,
  next_fu date,
  contact_link text,
  offer_doc_link text,
  notes text,
  offer_pitched text,
  deal_value_usd numeric,
  outreach_sent boolean not null default false,
  call_booked boolean not null default false,
  deal_closed boolean not null default false,
  post_call_nurture boolean not null default false,
  clients_closed int not null default 0,
  starred boolean not null default false,
  priority_score numeric(3,1),
  photo_url text,
  sort_order numeric,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One sort_order seed per closer so reorder works per-bucket
update public.t40_hotlist
  set sort_order = extract(epoch from created_at)
  where sort_order is null;

create index if not exists t40_hotlist_closer_idx
  on public.t40_hotlist (closer_email) where archived_at is null;
create index if not exists t40_hotlist_next_fu_idx
  on public.t40_hotlist (closer_email, next_fu) where archived_at is null;
create index if not exists t40_hotlist_status_idx
  on public.t40_hotlist (closer_email, status) where archived_at is null;
create index if not exists t40_hotlist_sort_idx
  on public.t40_hotlist (closer_email, sort_order) where archived_at is null;
create index if not exists t40_hotlist_starred_idx
  on public.t40_hotlist (closer_email, starred)
  where archived_at is null and starred = true;

-- updated_at trigger using the existing function (set_updated_at).
-- If it doesn't exist yet, create it. The project convention is set_updated_at.
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists t40_hotlist_updated_at on public.t40_hotlist;
create trigger t40_hotlist_updated_at before update on public.t40_hotlist
  for each row execute function public.set_updated_at();

-- Per-closer share tokens (Phase 2 — public link mirror).
-- A closer accesses https://.../h/<token> and lands on their hotlist.
-- Tokens are revocable; one closer can have one active token at a time.
create table if not exists public.t41_hotlist_share_tokens (
  token text primary key,
  closer_email text not null unique,
  closer_label text,             -- pretty name for the share landing ("Jordan Avery's Hot List")
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
