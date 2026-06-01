import { NextResponse, type NextRequest } from 'next/server';
import { isCookieValid, AUTH_COOKIE_NAME } from '@/lib/auth';

/**
 * Dashboard auth middleware — gates the entire app behind a single
 * password. Pat 2026-04-30: switched from HTTP Basic Auth (which
 * forces a username field) to a custom /login page (password only).
 *
 * Flow:
 *   1. Public paths (assets, /login, webhooks, sync crons) → pass through
 *   2. Cookie present + valid → pass through
 *   3. Otherwise: page request → redirect to /login?redirect=<path>
 *                 API request → return 401 JSON (so fetches don't redirect)
 *
 * Credentials:
 *   DASHBOARD_AUTH_PASS    — the shared password (REQUIRED in production)
 *   DASHBOARD_AUTH_SECRET  — HMAC signing secret (REQUIRED in production)
 *
 * If either env is missing we fail open with a 503 banner so a forgotten
 * env doesn't lock the team out without warning.
 */

const PUBLIC_PATHS = [
  // Slack + GoHighLevel webhooks — third-party callers can't send our
  // cookies, so these MUST stay open. They're authenticated via their
  // own signing-secret checks.
  '/api/webhooks',
  // Vercel cron / sync routes — Vercel cron pings these without our
  // cookies. Routes are idempotent + alert-wrapped.
  '/api/sync',
  // Cron-only routes — coaching-overdue check needs to run without
  // a dashboard cookie. Each handler is idempotent.
  '/api/cron',
  // Pat 2026-05-08: these were ALSO scheduled in vercel.json but
  // sat outside /api/sync — every cron tick hit the middleware first
  // and got 401'd, so the handler never ran. Result: t19/t20 stuck
  // at last-write May 7, scoring lagged, etc. Now publicly reachable
  // like the rest of the cron crowd.
  '/api/slack/sync',
  '/api/slack/debug-channel',
  '/api/scoring',
  '/api/backfill',
  '/api/monitor/staleness',
  // Fathom transcript proxy — scoring/calls fetches /api/fathom/transcript/<id>
  // server-side and the request has no auth cookie. Endpoint is read-only and
  // doesn't expose anything outside what the Fathom API itself returns.
  '/api/fathom/transcript',
  // Calendly webhook — third-party POST, no cookie. Stores invitee bookings
  // keyed by email so the public /typ thank-you page can personalise.
  '/api/calendly/webhook',
  // Typ thank-you page booking lookup — called cross-origin from
  // acme.com/typ-page; data keyed by email, no auth needed.
  '/api/typ',
  // The login flow itself
  '/login',
  '/api/auth/login',
  '/api/auth/logout',
  // Per-closer hot list share — Pat 2026-05-12. Each closer gets
  // a random token at /h/<token> which renders only their list. The
  // public API /api/hotlist/public validates the token server-side
  // before doing anything; the page itself reads the token from the
  // URL. Both paths bypass the dashboard cookie.
  '/h',
  '/api/hotlist/public',
  '/api/sales/closer-stats/public',
  '/api/sales/closes/public',
  '/api/sales/projections/public',
  '/api/sales/coaching/public',
  '/api/sales/closer-profiles/public',
  // Per-closer needs-review queue. Pat 2026-05-18 — closers click
  // SHOWED/NO SHOWED/CANCELLED/RESCHEDULED on past calls without logging
  // into the main dashboard. Token validated server-side in the handler.
  '/api/needs-review/public',
  // Manager-share unknown-source attribution queue. Pat 2026-05-18 —
  // sales team fixes May+ unknown-source leads from a shareable URL.
  // Token validated server-side; manager scope required.
  '/api/unknown-source/public',
  // Sales-team admin APIs reached from the manager share link
  // (/h/<token>). Each handler enforces cookie-or-manager-token auth
  // via requireManagerOrCookie() so opening these paths doesn't
  // expose them to anyone hitting the URL without credentials.
  // Pat 2026-05-18: previously gated, but the manager link is now
  // a full-functionality surface so the page's API calls need to get
  // past the dashboard cookie wall.
  '/api/sales/team-overview',
  '/api/sales/closer-profiles',
  '/api/hotlist/share',
  '/api/hotlist',
  // Avatar upload — the route handler enforces auth itself (either a
  // hot-list share token OR a valid dashboard cookie). It MUST be in
  // PUBLIC_PATHS so closers on /h/<token> can upload, but the handler
  // refuses requests with no token AND no cookie.
  '/api/avatars',
  // ROI pitch calculator — closers screen-share this with prospects
  // during the Quantitative Pain section of the discovery script.
  // Pure client-side math, no backend, safe to leave open.
  '/pitch-calculator',
];

function isPublicPath(pathname: string): boolean {
  if (pathname.startsWith('/_next')) return true;
  if (pathname.startsWith('/static')) return true;
  if (pathname === '/favicon.ico') return true;
  for (const p of PUBLIC_PATHS) {
    if (pathname === p || pathname.startsWith(p + '/')) return true;
  }
  return false;
}

// Paths that team-share tokens can unlock. Each token is scoped so a leaked
// token only opens its own section — the audits token can't read marketing,
// the marketing token can't read audits, and neither unlocks the rest of
// the dashboard.
const AUDITS_TOKEN_PATHS = [
  '/audits',
  '/api/data/audits',
];
const MARKETING_TOKEN_PATHS = [
  '/marketing',
  '/api/marketing',
];

function pathMatches(pathname: string, allowed: readonly string[]): boolean {
  return allowed.some(
    (p) => pathname === p || pathname.startsWith(p + '/') || pathname.startsWith(p + '?'),
  );
}

export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  if (isPublicPath(pathname)) return NextResponse.next();

  // Team-share token bypass — each section has its own token so a leak
  // only exposes that section. The page reads ?team_token= from
  // window.location and forwards it to its API calls.
  const provided = req.nextUrl.searchParams.get('team_token');
  if (provided) {
    const auditsToken = (process.env.AUDITS_PUBLIC_TOKEN ?? '').trim();
    if (auditsToken && provided === auditsToken && pathMatches(pathname, AUDITS_TOKEN_PATHS)) {
      return NextResponse.next();
    }
    const marketingToken = (process.env.MARKETING_PUBLIC_TOKEN ?? '').trim();
    if (marketingToken && provided === marketingToken && pathMatches(pathname, MARKETING_TOKEN_PATHS)) {
      return NextResponse.next();
    }
  }

  // Trim — same fix as /api/auth/login. A trailing newline in the Vercel
  // env-var would otherwise break the comparison silently.
  const password = (process.env.DASHBOARD_AUTH_PASS ?? '').trim();
  const secret = ((process.env.DASHBOARD_AUTH_SECRET ?? '').trim()) || password; // fall back so legacy deploys without the secret env still work
  if (!password || !secret) {
    return new NextResponse(
      'Dashboard auth not configured. Set DASHBOARD_AUTH_PASS + DASHBOARD_AUTH_SECRET in Vercel env vars.',
      { status: 503 }
    );
  }

  const cookieValue = req.cookies.get(AUTH_COOKIE_NAME)?.value;
  const ok = await isCookieValid(cookieValue, password, secret);
  if (ok) return NextResponse.next();

  // For API routes return JSON 401 so fetches see a clean error rather
  // than getting an HTML redirect. Page routes get bounced to /login.
  if (pathname.startsWith('/api/')) {
    return new NextResponse(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const loginUrl = new URL('/login', req.url);
  loginUrl.searchParams.set('redirect', pathname + req.nextUrl.search);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
