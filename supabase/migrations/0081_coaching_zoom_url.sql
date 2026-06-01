-- Migration 0081 — separate Zoom Breakdown URL column on t62_coaching_logs
--
-- Pat's coaching-spec PDF lists the call recording URL (Grain or
-- Fathom) and a Zoom Breakdown URL as two distinct fields. The Zoom
-- breakdown is a deeper screen-recorded walkthrough of the audit, kept
-- separate from the raw call recording so the closer can review them
-- independently.
--
-- Existing `grain_recording_url` still holds the raw call link.

ALTER TABLE t62_coaching_logs
  ADD COLUMN IF NOT EXISTS zoom_breakdown_url text;
