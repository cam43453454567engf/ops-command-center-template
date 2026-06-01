-- 0037_audit_backlog_seed.sql
--
-- Sample backlog seed for the ROI Audit pipeline. These rows are fictional
-- and exist only so the Audits view renders with content out of the box.
-- Delete them (or replace with your own) once real data starts syncing.
--
-- ON CONFLICT DO NOTHING — won't overwrite if a row already exists.

INSERT INTO t30_ai_roi_audits
  (audit_date, client_name, email, closer, status, objection, objection_category,
   context_notes, audit_call_link, kickoff_date, kickoff_booked)
VALUES
  ('2026-04-20', 'Sample Client One', 'client1@example.com', 'Riley Chen',
   'Audit Call Taken - Follow Up', 'Ghosting follow-ups after audit call', 'Partner Sign-off',
   'Sample row. Partner was not on the call. Following up.',
   NULL, NULL, NULL),

  ('2026-04-22', 'Sample Client Two', 'client2@example.com', 'Casey Morgan',
   'Audit Call Taken - Follow Up', 'Had contract concerns', 'Contract/Trust',
   'Sample row. Cancelled then re-signed after addressing contract concerns.',
   NULL, NULL, NULL),

  ('2026-04-22', 'Sample Client Three', 'client3@example.com', 'Riley Chen',
   'ROI Audit Call Booked', NULL, 'Timing',
   'Sample row. Call scheduled in the future.',
   NULL, NULL, NULL),

  ('2026-05-04', 'Sample Client Four', 'client4@example.com', 'Casey Morgan',
   'Audit Pending', '"Big investment for the company"', 'Price/ROI',
   'Sample row. Audit call pending. Adding people to the next call.',
   NULL, NULL, NULL),

  ('2026-05-06', 'Sample Client Five', 'client5@example.com', NULL,
   'Audit Pending', NULL, NULL,
   'Sample row imported from backlog. No closer assigned yet.',
   NULL, NULL, NULL)

ON CONFLICT (email, audit_date) DO NOTHING;
