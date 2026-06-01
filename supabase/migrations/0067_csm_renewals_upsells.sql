-- Migration 0067 — t23_csm_renewals_upsells
--
-- CSMs post renewal / upsell / upgrade closes to a dedicated Slack
-- channel (YOUR_SLACK_CHANNEL_ID) that we haven't been parsing. The result:
-- CSMs show 0 upsells on /week even when they've closed
-- a bunch this week, because t06_deals_closed (sourced from
-- #new-clients) doesn't see these messages.
--
-- Mirror of the t06 / t22 pattern: one row per Slack message, upserted
-- on slack_ts so re-runs are idempotent. CSM widget on /week reads from
-- here alongside the t06 upsell rows.

CREATE TABLE IF NOT EXISTS t23_csm_renewals_upsells (
  id text PRIMARY KEY,                          -- slack_ts
  date date NOT NULL,                           -- when the deal was posted
  csm_name text NOT NULL,                       -- "Avery Sloane" / "Quinn Harper"
  client_name text,
  client_email text,
  deal_type text NOT NULL DEFAULT 'upsell'      -- 'renewal' | 'upsell' | 'upgrade'
    CHECK (deal_type IN ('renewal', 'upsell', 'upgrade')),
  program text,                                 -- "Pro Plan" / "AI Installation"
  cash_collected      numeric NOT NULL DEFAULT 0,
  contracted_revenue  numeric NOT NULL DEFAULT 0,
  payment_structure   text,
  notes text,

  -- External links
  recording_url   text,
  ghl_contact_url text,

  -- Bookkeeping
  raw_message text,
  slack_ts    text UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_t23_date      ON t23_csm_renewals_upsells (date DESC);
CREATE INDEX IF NOT EXISTS idx_t23_csm_name  ON t23_csm_renewals_upsells (csm_name);
CREATE INDEX IF NOT EXISTS idx_t23_deal_type ON t23_csm_renewals_upsells (deal_type);
