-- 0069b — RPC for atomic upsert with occurrence accumulation
-- Pat 2026-05-17. Plain PostgREST upsert can't do `occurrences = occurrences + N`
-- in the DO UPDATE clause. This RPC handles it server-side so the audit count
-- accumulates correctly across sync runs.

CREATE OR REPLACE FUNCTION upsert_unmapped_calendly_event(
  p_event_name text,
  p_last_seen_at timestamptz,
  p_occurrences integer,
  p_sample_event_uri text
) RETURNS void AS $$
BEGIN
  INSERT INTO t03a_unmapped_calendly_events (event_name, first_seen_at, last_seen_at, occurrences, sample_event_uri)
  VALUES (p_event_name, p_last_seen_at, p_last_seen_at, p_occurrences, p_sample_event_uri)
  ON CONFLICT (event_name) DO UPDATE
    SET last_seen_at  = EXCLUDED.last_seen_at,
        occurrences   = t03a_unmapped_calendly_events.occurrences + EXCLUDED.occurrences,
        sample_event_uri = COALESCE(t03a_unmapped_calendly_events.sample_event_uri, EXCLUDED.sample_event_uri);
END;
$$ LANGUAGE plpgsql;

NOTIFY pgrst, 'reload schema';
