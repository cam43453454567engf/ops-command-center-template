-- Migration 0062 — t22_phone_setter_eod_reports
--
-- Setters submit a different EOD format than closers in #sales-rep-eods.
-- Message starts with "New Phone Setter EOD!" and carries a richer set
-- of dialer-level fields the closer EOD schema can't hold:
--
--   Dials / Connections / Appointments Set / Sets Showed / Conversations /
--   Quality Conversations / Triaged-on-low-ticket fields / Talk Time /
--   Cash + Revenue split between Sets and Triages
--
-- Pat 2026-05-15: legacy DM Setter parser overloads t05_eod_reports
-- columns (e.g. dms_sent → new_calls), which worked for one setter but
-- can't represent the full phone-setter workflow. This table is the
-- proper home for phone setter data. The team-overview API joins t22
-- onto setter cards and shows actual Dials / Connections / Conversations
-- instead of placeholder dashes.

CREATE TABLE IF NOT EXISTS t22_phone_setter_eod_reports (
  id          text PRIMARY KEY,           -- "phone-setter-eod-<date>-<slug>"
  date        date NOT NULL,
  setter_name text NOT NULL,

  -- Dialer activity
  dials                integer NOT NULL DEFAULT 0,
  connections          integer NOT NULL DEFAULT 0,
  conversations        integer NOT NULL DEFAULT 0,
  quality_conversations integer NOT NULL DEFAULT 0,
  talk_time_minutes    integer NOT NULL DEFAULT 0,

  -- Appointments funnel
  appointments_set     integer NOT NULL DEFAULT 0,
  sets_showed          integer NOT NULL DEFAULT 0,

  -- Triage funnel (low ticket)
  appointments_triaged integer NOT NULL DEFAULT 0,
  triaged_showed       integer NOT NULL DEFAULT 0,
  triages_booked       integer NOT NULL DEFAULT 0,
  triages_dqd          integer NOT NULL DEFAULT 0,
  offers_given_low_ticket integer NOT NULL DEFAULT 0,

  -- Outcomes
  deals_closed_ht      integer NOT NULL DEFAULT 0,
  deals_closed_lt      integer NOT NULL DEFAULT 0,

  -- Cash split between Sets vs Triages vs Low-Ticket
  cash_collected_sets        numeric NOT NULL DEFAULT 0,
  revenue_generated_sets     numeric NOT NULL DEFAULT 0,
  cash_collected_triages     numeric NOT NULL DEFAULT 0,
  revenue_generated_triages  numeric NOT NULL DEFAULT 0,
  low_ticket_cash_collected  numeric NOT NULL DEFAULT 0,
  low_ticket_revenue_generated numeric NOT NULL DEFAULT 0,

  -- Daily reflection
  feedback text,

  -- Bookkeeping
  raw_message text,
  slack_ts    text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_t22_date        ON t22_phone_setter_eod_reports (date DESC);
CREATE INDEX IF NOT EXISTS idx_t22_setter_name ON t22_phone_setter_eod_reports (setter_name);
