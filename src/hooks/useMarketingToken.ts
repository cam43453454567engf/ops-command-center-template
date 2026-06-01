'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';

/**
 * Reads ?team_token= off the current URL (SSR-safe via useSearchParams)
 * and returns helpers for forwarding it on internal nav + fetch calls.
 *
 * The marketing public-review-link flow lets the marketing team open
 * the Ad Factory section without dashboard auth. Every Link / router.push
 * / fetch from inside /marketing must propagate the token, otherwise the
 * middleware will bounce the next request to /login. Mirrors the same
 * pattern AuditPipelineTable uses for the audits team-share link.
 *
 * Note on SSR: `useSearchParams` is suspense-aware so the token is
 * available during the initial server render — no hydration mismatch
 * vs reading window.location.search after mount.
 *
 * Usage:
 *   const t = useMarketingToken();
 *   fetch(t.apiUrl('/api/marketing/generations'))
 *   <Link href={t.pageHref('/marketing/history')} />
 */
export function useMarketingToken() {
  const params = useSearchParams();
  const token = params?.get('team_token') ?? '';

  const suffix = token ? `?team_token=${encodeURIComponent(token)}` : '';

  const apiUrl = useCallback(
    (path: string) => {
      if (!token) return path;
      return path + (path.includes('?') ? `&team_token=${encodeURIComponent(token)}` : suffix);
    },
    [token, suffix],
  );

  const pageHref = useCallback(
    (path: string) => {
      if (!token) return path;
      return path + (path.includes('?') ? `&team_token=${encodeURIComponent(token)}` : suffix);
    },
    [token, suffix],
  );

  return useMemo(
    () => ({ token, isTeamMode: !!token, apiUrl, pageHref }),
    [token, apiUrl, pageHref],
  );
}
