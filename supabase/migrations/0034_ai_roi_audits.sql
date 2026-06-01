-- 0034_ai_roi_audits.sql
--
-- AI ROI Audit pipeline tracker. One row per closed deposit ($1-2k) on the
-- first sales call. The row gets enriched as the prospect moves through:
--   1. Form fill on https://link.clinicpromos.com/widget/form/...
--      → GHL workflow webhook → /api/webhooks/audit-deposit → row INSERT
--      → Slack notify #YOUR_SLACK_CHANNEL_ID
--   2. Calendly book on the agent-build-onboarding-call event
--      → bookings sync → row UPDATE (kickoff_booked, kickoff_date)
--      → Slack notify
--   3. AI engineer 24h-prep alert: cron checks rows with kickoff in
--      [now+23h, now+25h] AND roi_report_url IS NULL → Slack notify
--   4. AI engineer pastes roi_report_url + pricing_tier_url in the dashboard
--      → Slack notify with the doc links
--   5. Closer fills tier / build_value / status / objection / contract /
--      kickoff fields interactively in the /audits table.

create table if not exists t30_ai_roi_audits (
  id                          uuid        primary key default gen_random_uuid(),

  -- Identity
  audit_date                  date        not null,
  client_name                 text        not null,
  email                       text        not null,
  phone                       text,

  -- Deal shape
  closer                      text,                -- "Jordan Avery" / "Riley Chen" / "Casey Morgan"
  tier                        text,                -- free text — "Lite" / "Pro" / "Scale" / custom
  build_value                 numeric(12,2),       -- final price quoted on the audit doc
  deposit                     numeric(12,2)        not null default 1000,

  -- Pipeline state
  status                      text not null default 'Audit Pending'
    check (status in (
      'Audit Pending',   -- form filled, audit not yet done
      'In Progress',     -- audit booked / kickoff approaching
      'Pending Partner', -- waiting on partner sign-off
      'Delayed',         -- pushed to a future date
      'Closed',          -- paid the remaining build amount
      'Lost'             -- explicitly lost
    )),
  objection                   text,                -- free text
  objection_category          text                 -- 'Partner Sign-off' / 'Timing' / 'Contract/Trust' / 'In-House/DIY' / 'Social Proof' / 'Price/ROI'
    check (objection_category is null or objection_category in (
      'Partner Sign-off', 'Timing', 'Contract/Trust', 'In-House/DIY', 'Social Proof', 'Price/ROI'
    )),

  -- Yes/No checkboxes — nullable boolean so "not yet answered" stays distinct from "no"
  decision_maker_present      boolean,
  contract_sent               boolean,
  contract_signed             boolean,
  onboarding_done             boolean,
  kickoff_booked              boolean,

  -- Dates
  kickoff_date                date,                -- the agent-build-onboarding-call date
  follow_up_date              date,

  -- Call recording / asset links
  sales_call_link             text,                -- first sales call (deposit collected)
  audit_call_link             text,                -- the ROI audit / kickoff call recording
  onboarding_call_link        text,                -- after-close onboarding call

  -- AI engineer prep docs (pasted in the dashboard, then auto-posted to Slack)
  roi_report_url              text,                -- ROI Report & Pricing Tool (e.g. honestbrands-roi.vercel.app)
  pricing_tier_url            text,                -- Agent Breakdown / pricing-tier doc

  -- Free text
  context_notes               text,

  -- Source metadata
  ghl_contact_id              text,                -- GHL contact ID if available from the form payload
  source_form_id              text,                -- which GHL form fired this row (audit trail)

  -- Lifecycle alerts (set when the cron has fired so we don't double-notify)
  prep_alert_sent_at          timestamptz,

  -- Timestamps
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);

create unique index if not exists t30_ai_roi_audits_email_audit_date_uq
  on t30_ai_roi_audits(lower(email), audit_date);

create index if not exists t30_ai_roi_audits_status_idx        on t30_ai_roi_audits(status);
create index if not exists t30_ai_roi_audits_audit_date_idx    on t30_ai_roi_audits(audit_date desc);
create index if not exists t30_ai_roi_audits_kickoff_date_idx  on t30_ai_roi_audits(kickoff_date);
create index if not exists t30_ai_roi_audits_email_idx         on t30_ai_roi_audits(lower(email));

-- Auto-touch updated_at on every row write.
create or replace function t30_ai_roi_audits_touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end;
$$;

drop trigger if exists t30_ai_roi_audits_updated_at on t30_ai_roi_audits;
create trigger t30_ai_roi_audits_updated_at
  before update on t30_ai_roi_audits
  for each row execute function t30_ai_roi_audits_touch_updated_at();
