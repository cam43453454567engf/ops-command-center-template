-- Capture richer Calendly meeting metadata so the /typ Add-to-Calendar
-- button can build a real calendar event (Zoom/Meet link, cancel +
-- reschedule URLs) instead of a bare title-and-time.

alter table public.typ_bookings
  add column if not exists location_type    text,
  add column if not exists join_url         text,
  add column if not exists location_text    text,
  add column if not exists cancel_url       text,
  add column if not exists reschedule_url   text;
