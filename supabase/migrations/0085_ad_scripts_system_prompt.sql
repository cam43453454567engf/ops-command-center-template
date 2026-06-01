-- Persist the exact system prompt sent to Claude for each script
-- generation. Lets the UI surface a "View prompt" toggle so operators can
-- audit which KB entries actually got injected per generation (vs guessing
-- based on tags). Wired through builders/index.ts + generate-scripts route
-- on 2026-05-20.

ALTER TABLE t42_ad_scripts
  ADD COLUMN IF NOT EXISTS system_prompt TEXT;
