-- 0055_hotlist_status_rework.sql
-- 2026-05-12: Pat + closer feedback — rework t40_hotlist status enum.
--
-- Old set: cold, dm_sent, follow_up_later, call_booked, deposit_taken, deal_closed, lost
-- New set: called, call_booked, nurturing, working, working_post_call,
--          deposit_taken, deal_closed, lost, long_term_nurture
--
-- Migration:
--   'cold'            → 'called'           (initial outreach)
--   'dm_sent'         → 'called'           (initial outreach attempted)
--   'follow_up_later' → 'working_post_call'
--
-- New statuses added:
--   'nurturing'         — passive warmer than long-term
--   'working'           — actively pursuing, no call yet
--   'working_post_call' — replaces follow_up_later
--   'long_term_nurture' — long-tail, auto-sorts to bottom of list
--                         (UI enforces — see HotListClient.tsx pushNurtureLast)
--
-- Already applied to prod via admin_exec_sql on 2026-05-12; this file is
-- the source-of-truth replay.

alter table public.t40_hotlist
  drop constraint if exists t40_hotlist_status_check;

update public.t40_hotlist set status = 'called'            where status in ('cold','dm_sent');
update public.t40_hotlist set status = 'working_post_call' where status = 'follow_up_later';

alter table public.t40_hotlist
  add constraint t40_hotlist_status_check check (status in (
    'called','call_booked','nurturing','working','working_post_call',
    'deposit_taken','deal_closed','lost','long_term_nurture'
  ));
