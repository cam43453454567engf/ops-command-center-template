-- 0056_hotlist_offer_column.sql
-- 2026-05-12: Pat — new Offer column on t40_hotlist, separate from
-- the existing free-text offer_pitched (which stays for short notes).
--
-- Enum: dfy_ai, license_and_scale, launch_and_land, custom. Nullable.
-- Rendered as a dropdown pill between Type and Status in the table.
--
-- Already applied to prod via admin_exec_sql on 2026-05-12; file is
-- the source-of-truth replay.

alter table public.t40_hotlist
  add column if not exists offer text;

alter table public.t40_hotlist
  drop constraint if exists t40_hotlist_offer_check;

alter table public.t40_hotlist
  add constraint t40_hotlist_offer_check check (
    offer is null or offer in ('dfy_ai', 'license_and_scale', 'launch_and_land', 'custom')
  );
