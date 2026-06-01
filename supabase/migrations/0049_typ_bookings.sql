-- Bookings keyed by invitee email, populated by Calendly webhooks.
-- The /typ thank-you page polls this table by email so it can personalise
-- the headline and Add-to-Calendar button when going through the embedded
-- Typeform -> Calendly flow (where Typeform's redirect URL can't carry
-- the meeting time as a recall variable).

create table if not exists public.typ_bookings (
  email             text primary key,
  event_start_time  timestamptz not null,
  event_end_time    timestamptz,
  event_type_name   text,
  invitee_full_name text,
  invitee_uri       text,
  scheduled_event_uri text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists typ_bookings_created_idx
  on public.typ_bookings (created_at desc);

-- The lookup endpoint is public (keyed by email — anyone with the email
-- can already query). RLS is intentionally NOT enabled here because the
-- service-role key is what writes/reads it via the API routes.
