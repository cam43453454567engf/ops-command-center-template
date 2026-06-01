-- 0053_avatars_bucket.sql
-- 2026-05-12: public bucket for hot list contact avatars.
--
-- Public so the dashboard can <img src="..."> straight from the bucket
-- without signed URLs. 5 MB cap + image-only MIME whitelist.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  5 * 1024 * 1024,            -- 5MB max
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
