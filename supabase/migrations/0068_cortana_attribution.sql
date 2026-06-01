-- Migration 0068 — t24_attribution
--
-- Pat 2026-05-17: replaces the t16_overrides-based attribution patch
-- with a structured table that mirrors attribution's view of every conversion
-- event. attribution (his attribution tool) is the source of truth for
-- paid-vs-organic classification — GHL gets first-touch wrong, attribution
-- uses a paid-priority model that matches what Meta actually reports.
--
-- One row per attribution event (Call Booked, Lead, Sale, etc.). Email is
-- not unique because a person can have multiple events over time.
-- Idempotency comes from `id` which is attribution's platform_id (the
-- Calendly invitee URL for Call Booked events) so re-imports of the
-- same CSV don't duplicate.
--
-- Downstream readers (/api/main/ai-funnel + future Calls/Lead Detail
-- pages) join against this table on LOWER(TRIM(email)) and read
-- `paid_priority_source` to classify the email's most-recent-paid
-- attribution.

CREATE TABLE IF NOT EXISTS t24_attribution (
  id text PRIMARY KEY,                            -- attribution platform_id (Calendly invitee URL etc.) or composite when missing
  email text NOT NULL,                            -- normalized to lowercase + trimmed on insert
  name text,
  phone text,
  event_type text NOT NULL,                       -- 'Call Booked' | 'Lead' | 'Sale' | etc. — attribution's vocab
  event_value numeric,                            -- $ value of the event (Sale events mostly)
  event_currency text,
  event_date timestamptz NOT NULL,                -- when the event happened per attribution

  -- Attribution columns — attribution exposes 4 models. We store all 4.
  paid_priority_source   text,                    -- "Meta Ads" | "Google Ads" | "(none)" | etc. — our PRIMARY signal
  paid_priority_campaign text,
  paid_priority_medium   text,
  paid_priority_ad       text,

  first_touch_source text,
  first_touch_campaign text,
  first_touch_medium text,
  first_touch_ad text,

  last_touch_source text,
  last_touch_campaign text,
  last_touch_medium text,
  last_touch_ad text,

  scientific_source text,
  scientific_campaign text,
  scientific_medium text,
  scientific_ad text,

  -- Source provenance — was this row imported from CSV or the API?
  source_kind text NOT NULL DEFAULT 'csv',        -- 'csv' | 'api'
  raw_payload jsonb,                              -- the original CSV row or API payload, for audit

  imported_at timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Per-email lookup is the hot path. Most reads filter by lowercased email
-- + a date range + paid_priority_source.
CREATE INDEX IF NOT EXISTS idx_t24_email
  ON t24_attribution (email);

CREATE INDEX IF NOT EXISTS idx_t24_event_date
  ON t24_attribution (event_date DESC);

CREATE INDEX IF NOT EXISTS idx_t24_event_type
  ON t24_attribution (event_type);

CREATE INDEX IF NOT EXISTS idx_t24_paid_source
  ON t24_attribution (paid_priority_source);

-- A frequent query: "what's the paid-priority source for this email,
-- looking at events between dates X and Y?" Compound index supports it.
CREATE INDEX IF NOT EXISTS idx_t24_email_event_date
  ON t24_attribution (email, event_date DESC);

COMMENT ON TABLE t24_attribution IS
  'attribution attribution events — source of truth for paid-vs-organic classification. Replaces the t16_overrides bandaid for bulk attribution. See migration 0068 + /api/sync/attribution-csv-import.';
