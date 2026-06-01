-- Migration 0072 — pipeline_stages (data-quality Rule 5)
--
-- Pat 2026-05-17: the May 17 incident exposed that "the funnel"
-- lived in Pat's head, not in the database. Setter call exists,
-- but the code only modeled strategy + close. When upstream changed
-- (new calendar), the divergence was inevitable because we weren't
-- measuring the same thing.
--
-- This table encodes the funnel as data. New stages can be added
-- without code changes. Downstream queries (/ai-funnel, /sales-funnel,
-- /commissions, etc.) read from this to know what stages exist for
-- each program.

CREATE TABLE IF NOT EXISTS t25_pipeline_stages (
  id text PRIMARY KEY,                          -- e.g. 'ai_install_setter_call'
  program text NOT NULL,                        -- 'AI Installation' | 'Pro Plan' | 'Starter Plan'
  stage_order integer NOT NULL,                 -- position in the funnel (1 = top)
  label text NOT NULL,                          -- 'Setter Call' | 'Strategy Call' | 'Close'
  stage_type text NOT NULL                      -- 'lead' | 'call' | 'sale' | 'fulfillment'
    CHECK (stage_type IN ('lead', 'call', 'sale', 'fulfillment')),

  -- Which Calendly event_names land in this stage. Pulled from t03b_calendly_offer_map
  -- at query time — denormalized here would create sync drift, so we keep it as a view.
  -- (Note: subqueries that need this join read t03b directly.)

  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (program, stage_order),
  UNIQUE (program, label)
);

CREATE INDEX IF NOT EXISTS idx_t25_program_order
  ON t25_pipeline_stages (program, stage_order)
  WHERE active = true;

-- Seed with the currently-modeled funnels. Stage orders leave gaps so
-- new intermediate stages can slot in (10, 20, 30 not 1, 2, 3).
INSERT INTO t25_pipeline_stages (id, program, stage_order, label, stage_type) VALUES
  -- AI Installation
  ('ai_install_lead',          'AI Installation', 10, 'Lead (paid Meta)',        'lead'),
  ('ai_install_setter_call',   'AI Installation', 20, 'Setter Call (intro)',     'call'),
  ('ai_install_strategy_call', 'AI Installation', 30, 'Strategy Call (audit)',   'call'),
  ('ai_install_close',         'AI Installation', 40, 'Close',                   'sale'),
  ('ai_install_onboard',       'AI Installation', 50, 'Onboarding',              'fulfillment'),

  -- Pro Plan
  ('ls_lead',                  'Pro Plan',             10, 'Lead',                    'lead'),
  ('ls_strategy_call',         'Pro Plan',             20, 'Strategy Call',           'call'),
  ('ls_close',                 'Pro Plan',             30, 'Close',                   'sale'),
  ('ls_onboard',               'Pro Plan',             40, 'Onboarding',              'fulfillment'),

  -- Starter Plan
  ('ll_lead',                  'Starter Plan',   10, 'Lead',                    'lead'),
  ('ll_close',                 'Starter Plan',   20, 'Close',                   'sale'),
  ('ll_onboard',               'Starter Plan',   30, 'Onboarding',              'fulfillment')
ON CONFLICT (id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
