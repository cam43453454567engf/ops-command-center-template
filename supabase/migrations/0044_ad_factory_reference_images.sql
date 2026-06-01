-- 0044_ad_factory_reference_images.sql
--
-- Adds reference_image_urls to t40_ad_generations so the operator can
-- upload example image ads they want the AI to model when generating
-- image-format ads. The script-generation step passes these to Claude
-- as vision content blocks so the model literally SEES the references
-- and writes visual_direction that mimics their style.
--
-- We store the public URLs (Supabase Storage `ad-factory-images`
-- bucket) so the references survive across deploys + can be re-fetched
-- by the script-generation step regardless of how the original upload
-- happened.

alter table t40_ad_generations
  add column if not exists reference_image_urls text[];
