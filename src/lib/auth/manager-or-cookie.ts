/**
 * Auth helper for endpoints that need to be reachable from BOTH the
 * internal cookie-gated dashboard AND the public /h/<token> manager
 * share link.
 *
 * Pat 2026-05-18: the sales manager share link was added in
 * b8b4f97/c0b4fd8 with full functionality, but the APIs it calls
 * (/api/sales/team-overview, /api/sales/closer-profiles, /api/hotlist,
 * /api/hotlist/share) sit behind the dashboard password gate in
 * middleware.ts — the manager has no cookie, so every API call from
 * /h/<token> returned 401 "unauthorized" and the page showed that as
 * an error banner.
 *
 * Pattern:
 *   1. Add the endpoint path to PUBLIC_PATHS in middleware.ts (so the
 *      cookie gate doesn't reject the request before the handler runs).
 *   2. Call requireManagerOrCookie(req) at the top of the handler.
 *      Returns true if either a valid dashboard cookie OR a valid
 *      manager-scope share token (?t=<token>) is present.
 *   3. If false, return 401 from the handler.
 *
 * This keeps the endpoint locked down — anyone hitting the URL without
 * either credential gets blocked. Manager-scope tokens are revocable
 * via t41_hotlist_share_tokens.
 */

import type { NextRequest } from 'next/server';
import { AUTH_COOKIE_NAME, isCookieValid } from '@/lib/auth';
import { resolveShareTokenFull } from '@/lib/hotlist/validate-share-token';

export async function requireManagerOrCookie(req: NextRequest): Promise<boolean> {
  // Cookie check — internal dashboard users hit this path.
  const cookieValue = req.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (cookieValue) {
    const password = (process.env.DASHBOARD_AUTH_PASS ?? '').trim();
    const secret = ((process.env.DASHBOARD_AUTH_SECRET ?? '').trim()) || password;
    if (password && secret) {
      const ok = await isCookieValid(cookieValue, password, secret);
      if (ok) return true;
    }
  }
  // Manager-scope share token check — sales manager hits this path
  // from /h/<token>. Closer-scope tokens are NOT accepted (those grant
  // access only to a single closer's hot list, not the team-overview
  // admin surface). The page is responsible for appending ?t=<token>
  // to the fetch URL.
  const token = new URL(req.url).searchParams.get('t');
  if (!token) return false;
  const resolved = await resolveShareTokenFull(token);
  return resolved?.scope === 'manager';
}
