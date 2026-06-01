// GET /api/ghl/contact-redirect?email=foo@example.com
//
// Pat 2026-05-07: when a lead in our system has a known email but
// no ghl_contact_id (e.g. a Calendly/Whop-only lead, or one that came
// through a webhook before we'd mapped them to GHL), the dashboard's
// "open in GHL" button used to fall through to a broken URL like
// /v2/location//contacts/detail/undefined. This endpoint replaces that
// fallback: search GHL by EMAIL DOMAIN and 302-redirect to whichever
// contact is the most-attributed match.
//
// Logic:
//   1. Try exact email match first (covers the happy path)
//   2. If no hit, search by domain — find every contact at that domain
//   3. Pick the "richest" one (most custom fields filled in, has campaign
//      attribution, most recent dateAdded as the tiebreaker)
//   4. Redirect to GHL's contact-detail URL for that match
//
// This is what Pat does manually in his daily review queue: searches
// by domain when the exact email doesn't hit. Now the dashboard does it
// automatically.

import { NextRequest, NextResponse } from 'next/server';

const V2_BASE = 'https://services.leadconnectorhq.com';
const VERSION = '2021-07-28';

interface GhlContact {
  id: string;
  email?: string | null;
  source?: string | null;
  customFields?: Array<{ id?: string; value?: string | number | null }>;
  dateAdded?: string;
}

export async function GET(req: NextRequest) {
  const email = req.nextUrl.searchParams.get('email')?.trim().toLowerCase() ?? '';
  if (!email || !email.includes('@')) {
    return NextResponse.json({ error: 'email_required' }, { status: 400 });
  }

  const apiKey     = process.env.GHL_API_KEY;
  const locationId = process.env.GHL_LOCATION_ID;
  if (!apiKey || !locationId) {
    return NextResponse.json({ error: 'ghl_not_configured' }, { status: 500 });
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Version: VERSION,
    Accept: 'application/json',
  };

  // 1. Try exact email match first
  const exact = await fetch(
    `${V2_BASE}/contacts/?locationId=${locationId}&query=${encodeURIComponent(email)}&limit=5`,
    { headers, cache: 'no-store' },
  );
  if (exact.ok) {
    const data = await exact.json().catch(() => null) as { contacts?: GhlContact[] } | null;
    const hit = (data?.contacts ?? []).find((c) =>
      (c.email ?? '').trim().toLowerCase() === email,
    );
    if (hit?.id) return redirectToContact(locationId, hit.id);
  }

  // 2. No exact hit → domain search
  const domain = email.slice(email.indexOf('@') + 1);
  if (!domain) return notFoundFallback(email);

  const domainSearch = await fetch(
    `${V2_BASE}/contacts/?locationId=${locationId}&query=${encodeURIComponent(domain)}&limit=25`,
    { headers, cache: 'no-store' },
  );
  if (!domainSearch.ok) return notFoundFallback(email);

  const data = await domainSearch.json().catch(() => null) as { contacts?: GhlContact[] } | null;
  const matches = (data?.contacts ?? []).filter((c) =>
    (c.email ?? '').trim().toLowerCase().endsWith('@' + domain),
  );
  if (matches.length === 0) return notFoundFallback(email);

  // 3. Pick the richest match — most filled custom fields, then most-recent
  matches.sort((a, b) => {
    const ra = (a.customFields ?? []).filter((f) => f.value != null && f.value !== '').length;
    const rb = (b.customFields ?? []).filter((f) => f.value != null && f.value !== '').length;
    if (ra !== rb) return rb - ra;
    return (b.dateAdded ?? '').localeCompare(a.dateAdded ?? '');
  });
  return redirectToContact(locationId, matches[0].id);
}

function redirectToContact(locationId: string, contactId: string): NextResponse {
  return NextResponse.redirect(
    `https://app.gohighlevel.com/v2/location/${locationId}/contacts/detail/${contactId}`,
    302,
  );
}

/** Last resort — if even the domain search fails, drop the user on
    GHL's smart-list with the email pre-filled so they at least land
    somewhere useful instead of a 404 detail page. */
function notFoundFallback(email: string): NextResponse {
  const locationId = process.env.GHL_LOCATION_ID ?? '';
  return NextResponse.redirect(
    `https://app.gohighlevel.com/v2/location/${locationId}/contacts/smart_list/All?search=${encodeURIComponent(email)}`,
    302,
  );
}
