-- 0043_ad_factory_image_format.sql
--
-- Adds the image_format column to t42_ad_scripts so we know which of the
-- 4 proven image-ad archetypes the script committed to:
--   bold_poster | document_mockup | social_mockup | warning_notice
--
-- Background: the original AI-generated image ads were unreadable
-- garbled text because the visual_direction prompt was too vague. The
-- new prompt forces the model to pick one of 4 proven Pat-format
-- archetypes (each with a fully-specified layout + typography spec)
-- and write the visual_direction to that format's exact rules. This
-- column lets the UI surface which format each ad uses + lets us A/B
-- test format performance later.

alter table t42_ad_scripts
  add column if not exists image_format text;

-- Optional check — only enforce when present, so existing rows
-- (which are NULL) remain valid.
alter table t42_ad_scripts
  drop constraint if exists t42_ad_scripts_image_format_check;
alter table t42_ad_scripts
  add constraint t42_ad_scripts_image_format_check
  check (
    image_format is null
    or image_format in ('bold_poster', 'document_mockup', 'social_mockup', 'warning_notice')
  );
