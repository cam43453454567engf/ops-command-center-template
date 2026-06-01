'use client';

/**
 * useTeamLinkBase — returns the path prefix that closer-detail links
 * should target, depending on whether the current page is the internal
 * /sales/team view or a public share link at /h/<token>.
 *
 * Pat 2026-05-18: the sales-team components are shared between
 * /sales/team (Pat's internal view, full admin) and /h/<token>
 * (the sales manager share link, full admin via token). Without this
 * helper, every <Link href="/sales/team/..."> inside those components
 * would bounce the public viewer off the token-scoped URL onto the
 * internal-only route — leaking them out of the sales-team sandbox.
 *
 * Returns:
 *   - '/h/<token>'   when the current URL starts with /h/<token>/...
 *   - '/sales/team'  otherwise
 */
import { usePathname } from 'next/navigation';

export function useTeamLinkBase(): string {
  const pathname = usePathname() ?? '';
  // Match /h/<token>(/...) where <token> is the URL-safe slug minted
  // by /api/hotlist/share. We only need the first two segments.
  const m = pathname.match(/^\/h\/([^/]+)(?:\/|$)/);
  if (m) return `/h/${m[1]}`;
  return '/sales/team';
}

/**
 * Returns the manager-scope share token from the current /h/<token>
 * URL, or null if we're not on a public share link. Used by the
 * sales-team admin UI to authenticate API calls when the page is
 * accessed by a sales manager who has no dashboard cookie.
 */
export function useManagerToken(): string | null {
  const pathname = usePathname() ?? '';
  const m = pathname.match(/^\/h\/([^/]+)(?:\/|$)/);
  return m ? m[1] : null;
}

/**
 * Convenience: returns the query-string fragment to append to an API
 * URL so it carries the manager token. Returns '' when there's no
 * token (internal users authenticate via cookie). Pass
 * hasExistingParams=true if the URL already has a `?…` segment.
 */
export function useAuthQuery() {
  const token = useManagerToken();
  return (hasExistingParams = false): string =>
    token ? `${hasExistingParams ? '&' : '?'}t=${encodeURIComponent(token)}` : '';
}
