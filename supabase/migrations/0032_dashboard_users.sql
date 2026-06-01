-- 0032_dashboard_users.sql
-- 2026-05-02: foundation for multi-user dashboard auth.
-- Pat wants to add team members (sales reps, CMO, sales manager,
-- marketing, etc.) and gate views by role. This migration sets up the
-- user table; the actual login flow + role-gated routing lands in a
-- follow-up sprint (the current shared-password auth keeps working
-- while the new system is built).

CREATE TABLE IF NOT EXISTS t92_dashboard_users (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT        NOT NULL UNIQUE,
  full_name       TEXT        NOT NULL,
  -- Role determines which views the user can access. Stored as a
  -- string so we can add new roles without migrations. Common values:
  --   'admin'          → full access (Pat + co-founders)
  --   'sales_manager'  → full sales team views
  --   'closer'         → only their own sales calls + leaderboard row
  --   'setter'         → only their own setter activity
  --   'csm'            → only their own clients + upsell tracking
  --   'cmo' / 'marketing' → marketing data + qualitative reports
  role            TEXT        NOT NULL DEFAULT 'admin',
  -- bcrypt hash; populated by /api/users/create. Nullable so we can
  -- pre-create users and email them an invite later.
  password_hash   TEXT,
  -- Optional link to t90_team_roster (which uses name as natural key —
  -- no `id` column there). Stored as plain text; matched on read time.
  -- Lets us gate views to "rows where roster_name = me" for closers /
  -- setters / CSMs whose names appear in EOD reports + deals.
  roster_name     TEXT,
  active          BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS t92_users_email_idx  ON t92_dashboard_users (email);
CREATE INDEX IF NOT EXISTS t92_users_role_idx   ON t92_dashboard_users (role);
CREATE INDEX IF NOT EXISTS t92_users_active_idx ON t92_dashboard_users (active);
