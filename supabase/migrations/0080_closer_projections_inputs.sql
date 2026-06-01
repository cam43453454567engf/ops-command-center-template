-- Pat 2026-05-19: Projections tab redesign to match the per-closer
-- "Keys to High Performance" SOP. Inputs become:
--
--   scheduled_calls_target × expected_show_pct × expected_close_pct
--                                                = expected closes (Blood)
--   expected closes × unit_price × uf_cash_pct   = expected UF cash
--
-- Old direct targets (cash/shown/closed) stay for backward compatibility
-- with /api/sales/monday and /sales/monday — they get derived + stored on
-- every save from the new inputs.

ALTER TABLE IF EXISTS t61_closer_projections
  ADD COLUMN IF NOT EXISTS scheduled_calls_target integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS expected_show_pct numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS expected_close_pct numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS uf_cash_pct numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unit_price numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS performance_notes text;
