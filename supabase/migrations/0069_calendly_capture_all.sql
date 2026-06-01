-- Migration 0069 — Calendly capture-all rewrite (data-quality Rule 2)
--
-- Pat 2026-05-17 incident: the bookings sync only captured events
-- whose event_name appeared in a hardcoded SALES_CALENDARS allowlist.
-- Any new Calendly calendar (the 15-min AI Integration Intro Call,
-- etc.) was silently dropped — every booking on it lost forever, no
-- error, no log line. That's how 31 paid-Meta bookings disappeared
-- from the dashboard for ~6 weeks before anyone noticed.
--
-- The new pattern: capture EVERY Calendly event, map offer at READ
-- time, and route unknown event_names into a review queue. This
-- migration creates the two supporting tables.

-- ── t03b_calendly_offer_map ───────────────────────────────────────
-- Editable map from Calendly event_name → offer. The sync used to
-- bake this into a Record<string, string> literal in code. Now it's
-- data, editable from the dashboard. New calendars get a row here
-- and downstream queries pick them up without a code change.
CREATE TABLE IF NOT EXISTS t03b_calendly_offer_map (
  event_name text PRIMARY KEY,                  -- exact event_name as Calendly returns it
  offer text NOT NULL,                          -- 'AI Installation' | 'Pro Plan' | 'Internal' | etc.
  active boolean NOT NULL DEFAULT true,         -- soft-delete: deactivated mappings stop counting
  notes text,                                   -- why this mapping exists (audit trail)
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT 'system',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed the map with the four event_names we historically had in the
-- code's SALES_CALENDARS literal. The AI Integration Intro Call entry
-- is intentionally an APPROXIMATE name — we'll correct it once the
-- /admin/unmapped-calendars page shows us the true Calendly string.
INSERT INTO t03b_calendly_offer_map (event_name, offer, notes, created_by) VALUES
  ('AI-ROI Audit (Strategy Call)',  'AI Installation', 'Migrated from SALES_CALENDARS literal',            'migration-0069'),
  ('AI Integration Intro Call',     'AI Installation', '15-min setter call — Pat 2026-05-17 (verify)', 'migration-0069'),
  ('*Agency Systems Call [ORG]',    'Pro Plan',             'Migrated from SALES_CALENDARS literal',            'migration-0069'),
  ('$100k/mo Agency Scaling Call',  'Pro Plan',             'Migrated from SALES_CALENDARS literal',            'migration-0069'),
  ('*Agency Launch Call [NEW-ORG]', 'Pro Plan',             'Migrated from SALES_CALENDARS literal',            'migration-0069')
ON CONFLICT (event_name) DO NOTHING;

-- ── t03a_unmapped_calendly_events ─────────────────────────────────
-- Audit queue. Every Calendly event_name the sync sees but can't
-- find in t03b_calendly_offer_map lands here. Daily review: look at
-- this table, decide whether each unknown name is a real sales call
-- (add to offer_map) or noise (set ignored=true so it stops appearing).
CREATE TABLE IF NOT EXISTS t03a_unmapped_calendly_events (
  event_name text PRIMARY KEY,                  -- the Calendly display name we don't know
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  occurrences   integer NOT NULL DEFAULT 1,     -- how many events with this name we've seen
  sample_event_uri text,                        -- one event URI for debugging
  ignored boolean NOT NULL DEFAULT false,       -- set true to stop alerting (non-sales calendars etc.)
  reviewed_at timestamptz,
  reviewed_by text,
  notes text
);

CREATE INDEX IF NOT EXISTS idx_t03a_unmapped_last_seen
  ON t03a_unmapped_calendly_events (last_seen_at DESC)
  WHERE ignored = false;

-- ── t03_bookings.offer relaxation ─────────────────────────────────
-- Make offer nullable so capture-all sync can insert rows for unknown
-- calendars without faking a value. Read-time joins handle the rest.
-- (Postgres no-ops the ALTER if offer is already nullable.)
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='t03_bookings' AND column_name='offer' AND is_nullable='NO'
  ) THEN
    EXECUTE 'ALTER TABLE t03_bookings ALTER COLUMN offer DROP NOT NULL';
  END IF;
END $$;

-- ── t03_bookings.event_name ───────────────────────────────────────
-- Store the raw Calendly event display name on every booking so the
-- offer column can be re-derived if the offer_map changes. Without
-- this, deactivating or re-mapping an event_name in t03b_calendly_offer_map
-- would leave historical t03 rows pointing at the old offer.
ALTER TABLE t03_bookings ADD COLUMN IF NOT EXISTS event_name text;

CREATE INDEX IF NOT EXISTS idx_t03_event_name
  ON t03_bookings (event_name)
  WHERE event_name IS NOT NULL;

NOTIFY pgrst, 'reload schema';
