-- t27_speed_to_lead — per-lead first-outbound-call timing cache.
--
-- Pat 2026-05-19: phone setters (Devin, Marco) need a "speed to lead"
-- KPI — minutes from lead_created → first outbound phone call from us,
-- within working hours (Mon-Fri 9am-5pm EST). Target: < 10 min.
--
-- Computed by a sync cron (/api/sync/speed-to-lead) instead of live to
-- avoid hammering the GHL Conversations API on every page load. Per-
-- lead lookup costs 1 GHL API call, so 100 leads = 100 calls — fine
-- nightly, terrible per-render.
--
-- Each row is a t01_leads.id with the lead's created-at timestamp, the
-- first outbound CALL event from t01_leads.ghl_contact_id, the GHL
-- user_id that placed it (used to attribute to a specific setter), and
-- a precomputed working-hours flag so the dashboard filter is cheap.
--
-- A NULL first_outbound_call_at means we looked but found no outbound
-- call yet. computed_at lets the sync know which rows to refresh
-- (recently-created leads still have a moving target until the setter
-- actually calls them).

CREATE TABLE IF NOT EXISTS t27_speed_to_lead (
  lead_id                  text PRIMARY KEY,
  ghl_contact_id           text,
  lead_created_at          timestamptz NOT NULL,
  first_outbound_call_at   timestamptz,
  minutes_to_call          numeric,
  setter_ghl_user_id       text,
  setter_name              text,
  in_working_hours         boolean NOT NULL DEFAULT false,
  lead_source              text,
  offer                    text,
  -- Channel the first outbound contact went out on. Pat 2026-05-19:
  -- GHL conversations API doesn't expose phone calls to the PIT scopes
  -- in use, so we widened the signal from "first phone call" → "first
  -- outbound contact (call / sms / email)". Knowing the channel lets
  -- the UI show whether the team actually phoned vs just texted.
  first_outbound_channel   text,
  computed_at              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS t27_speed_to_lead_created_idx
  ON t27_speed_to_lead (lead_created_at DESC);

CREATE INDEX IF NOT EXISTS t27_speed_to_lead_setter_idx
  ON t27_speed_to_lead (setter_ghl_user_id, lead_created_at DESC);

CREATE INDEX IF NOT EXISTS t27_speed_to_lead_in_wh_idx
  ON t27_speed_to_lead (in_working_hours, lead_created_at DESC);

-- Companion: GHL user-id → setter profile mapping. Lets the dashboard
-- attribute calls to the right setter name without round-tripping to
-- GHL. Populated by the same sync route — every GHL user we see, we
-- upsert their { user_id, name, email } here.
CREATE TABLE IF NOT EXISTS t27_ghl_users (
  ghl_user_id   text PRIMARY KEY,
  full_name     text,
  email         text,
  role          text,
  is_setter     boolean DEFAULT false,
  last_seen_at  timestamptz NOT NULL DEFAULT now()
);
