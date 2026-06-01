-- Cache the AI-generated rundown JSON per booking so refreshes don't
-- re-bill Claude and so the same prospect always sees the same content.
-- Populated by /api/typ/rundown on first call, read on every subsequent call.

alter table public.typ_bookings
  add column if not exists rundown_json jsonb;
