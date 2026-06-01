-- 0034_ai_funnel_projections.sql
-- 2026-05-11: storage for monthly projections on the AI Offer — Ad Financial
-- Model page (/ai-funnel). Pat sets target numbers per month → the page
-- shows projection vs actual vs variance for every funnel metric.
--
-- One row per month_year. The 12 inputs match the yellow "fill" cells in the
-- "AI Agent Build - Actuals vs Projection" template; every other cell on the
-- page is computed from these.

CREATE TABLE IF NOT EXISTS t31_ai_funnel_projections (
  month_year                 text       PRIMARY KEY,           -- YYYY-MM
  ad_spend                   numeric    DEFAULT 0,
  total_leads                integer    DEFAULT 0,
  booked_calls               integer    DEFAULT 0,
  showed_calls               integer    DEFAULT 0,
  leads_dqd                  integer    DEFAULT 0,
  audit_deposits_sold        integer    DEFAULT 0,
  onboarding_calls_attended  integer    DEFAULT 0,
  full_builds_closed         integer    DEFAULT 0,
  avg_deposit_price          numeric    DEFAULT 1000,
  avg_full_build_price       numeric    DEFAULT 20000,
  upfront_cash_pct           numeric    DEFAULT 60,
  sales_team_comp_pct        numeric    DEFAULT 10,
  updated_at                 timestamptz DEFAULT now(),
  updated_by                 text
);
