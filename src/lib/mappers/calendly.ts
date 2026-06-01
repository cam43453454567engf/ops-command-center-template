// Calendly → Lead enrichment mapper (Pillar 3)
//
// Fetches org-wide scheduled events from Calendly and returns a
// Map<email, CalendlyEnrichment> that getLeads() merges onto GHL leads.
// Match key is invitee email → GHL lead email.

import 'server-only';

export interface CalendlyEnrichment {
  eventName: string;
  eventUrl: string;
  startTime: string;
  status: 'active' | 'canceled';
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
}

const ORG_URI = 'https://api.calendly.com/organizations/YOUR_CALENDLY_ORG_ID';

interface CalendlyEvent {
  uri: string;
  name: string;
  start_time: string;
  end_time: string;
  status: string;
  location?: { join_url?: string };
}

interface CalendlyInvitee {
  email: string;
  name: string;
  status: string;
  tracking?: {
    utm_source?: string | null;
    utm_medium?: string | null;
    utm_campaign?: string | null;
    utm_content?: string | null;
    utm_term?: string | null;
    salesforce_uuid?: string | null;
  };
}

/**
 * Fetch all org-wide Calendly events for the last N days.
 * Returns Map<email, CalendlyEnrichment> keyed by invitee email (lowercased).
 */
export async function fetchCalendlyEnrichment(
  token: string,
  lookbackDays = 90
): Promise<Map<string, CalendlyEnrichment>> {
  const map = new Map<string, CalendlyEnrichment>();

  const now = new Date();
  const min = new Date(now.getTime() - lookbackDays * 86400000);

  // Fetch events (paginated, up to 500)
  const events: CalendlyEvent[] = [];
  let nextPage: string | null = null;
  const maxPages = 5; // 5 × 100 = 500 events

  for (let page = 0; page < maxPages; page++) {
    const url = nextPage || (
      `https://api.calendly.com/scheduled_events?organization=${encodeURIComponent(ORG_URI)}` +
      `&min_start_time=${min.toISOString()}` +
      `&max_start_time=${now.toISOString()}` +
      `&count=100&sort=start_time:desc`
    );

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      next: { revalidate: 300 }, // 5 min cache
    });

    if (!res.ok) {
      console.error(`[calendly] events HTTP ${res.status}: ${res.statusText}`);
      break;
    }

    const data = await res.json();
    const items: CalendlyEvent[] = data.collection ?? [];
    events.push(...items);

    nextPage = data.pagination?.next_page_token
      ? `https://api.calendly.com/scheduled_events?organization=${encodeURIComponent(ORG_URI)}&page_token=${data.pagination.next_page_token}&count=100&sort=start_time:desc`
      : null;
    if (!nextPage || items.length < 100) break;
  }

  if (events.length === 0) return map;

  // For each event, fetch invitees in parallel (batched to avoid rate limits)
  const BATCH_SIZE = 10;
  for (let i = 0; i < events.length; i += BATCH_SIZE) {
    const batch = events.slice(i, i + BATCH_SIZE);
    const inviteeResults = await Promise.allSettled(
      batch.map(async (event) => {
        const invRes = await fetch(`${event.uri}/invitees`, {
          headers: { Authorization: `Bearer ${token}` },
          next: { revalidate: 300 },
        });
        if (!invRes.ok) return [];
        const invData = await invRes.json();
        return (invData.collection ?? []) as CalendlyInvitee[];
      })
    );

    for (let j = 0; j < batch.length; j++) {
      const event = batch[j];
      const result = inviteeResults[j];
      if (result.status !== 'fulfilled') continue;

      for (const inv of result.value) {
        const email = inv.email?.toLowerCase().trim();
        if (!email) continue;

        // Keep the most recent event per email
        if (map.has(email)) {
          const existing = map.get(email)!;
          if (event.start_time < existing.startTime) continue;
        }

        map.set(email, {
          eventName: event.name,
          eventUrl: event.location?.join_url || event.uri,
          startTime: event.start_time,
          status: event.status === 'canceled' ? 'canceled' : 'active',
          utmSource: inv.tracking?.utm_source ?? null,
          utmMedium: inv.tracking?.utm_medium ?? null,
          utmCampaign: inv.tracking?.utm_campaign ?? null,
        });
      }
    }
  }

  return map;
}

// ─── AI Build Onboarding bookings (Pat 2026-05-12) ─────────────────
// Specifically pulls scheduled events for the "Pro Plan - AI Build Onboarding
// Call" Calendly event type — that's the Calendly link in the prospect
// onboarding flow once they've paid the audit deposit. URI hardcoded
// because it's a stable Calendly resource ID.
//
// We post-filter by event_type URI because the Calendly API's
// ?event_type= query param has been unreliable in practice — passing it
// in the URL returns all org events regardless. Org-wide pagination is
// fine for v1 because volume is small.
const AI_BUILD_ONBOARDING_EVENT_TYPE_URI =
  'https://api.calendly.com/event_types/0a34465a-d50f-45f0-a901-6afc42105084';

export interface OnboardingBooking {
  eventUri: string;
  inviteeName: string;
  inviteeEmail: string;
  startTime: string;
  // 'active' = not cancelled. Calendly tracks event status (the meeting
  // was cancelled outright) and invitee status (the invitee cancelled
  // their own attendance). We surface both — UI can decide what to
  // count as "booked" (typically inviteeStatus='active').
  eventStatus: 'active' | 'canceled';
  inviteeStatus: 'active' | 'canceled';
}

export async function fetchAiOnboardingBookings(
  token: string,
  fromIso: string,  // YYYY-MM-DD (UTC interpreted)
  toIso: string,    // YYYY-MM-DD (UTC interpreted)
): Promise<OnboardingBooking[]> {
  const out: OnboardingBooking[] = [];

  const minStart = `${fromIso}T00:00:00Z`;
  const maxStart = `${toIso}T23:59:59Z`;

  // Pull org events, paginate. Pat 2026-05-12 — the original 500-cap
  // was missing Justin/Luke/Danny onboarding bookings, and constructing
  // page-2 URLs by hand (with original filters + page_token) returns 400.
  // Calendly gives us pagination.next_page as a fully-built URL with the
  // exact params it wants; we just follow that. 20-page safety cap.
  const events: CalendlyEvent[] = [];
  let nextPageUrl: string | null = null;
  for (let page = 0; page < 20; page++) {
    const url: string = nextPageUrl
      ?? `https://api.calendly.com/scheduled_events?organization=${encodeURIComponent(ORG_URI)}&min_start_time=${minStart}&max_start_time=${maxStart}&count=100&sort=start_time:desc`;
    const res: Response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        // Cloudflare-block workaround: Calendly's WAF rejects bare requests
        // from default User-Agents. Explicit UA gets through.
        'User-Agent': 'Mozilla/5.0 (LSCommandCenter)',
      },
      next: { revalidate: 300 },
    });
    if (!res.ok) {
      console.error(`[calendly onboarding] events HTTP ${res.status}`);
      break;
    }
    const data: { collection?: unknown[]; pagination?: { next_page?: string | null; next_page_token?: string | null } } = await res.json();
    const items: any[] = (data.collection ?? []) as any[];  // eslint-disable-line @typescript-eslint/no-explicit-any
    events.push(...items);
    nextPageUrl = data.pagination?.next_page ?? null;
    if (!nextPageUrl || items.length < 100) break;
  }

  // Filter to onboarding event type
  const onboarding = events.filter((e: any) => e.event_type === AI_BUILD_ONBOARDING_EVENT_TYPE_URI);  // eslint-disable-line @typescript-eslint/no-explicit-any
  if (onboarding.length === 0) return out;

  // Fetch invitees in parallel (batched)
  const BATCH = 10;
  for (let i = 0; i < onboarding.length; i += BATCH) {
    const batch = onboarding.slice(i, i + BATCH);
    const results = await Promise.allSettled(
      batch.map(async (event: any) => {  // eslint-disable-line @typescript-eslint/no-explicit-any
        const invRes = await fetch(`${event.uri}/invitees`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'User-Agent': 'Mozilla/5.0 (LSCommandCenter)',
          },
          next: { revalidate: 300 },
        });
        if (!invRes.ok) return { event, invitees: [] };
        const invData = await invRes.json();
        return { event, invitees: (invData.collection ?? []) as CalendlyInvitee[] };
      }),
    );
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      const { event, invitees } = r.value;
      for (const inv of invitees) {
        out.push({
          eventUri: event.uri,
          inviteeName: inv.name ?? '',
          inviteeEmail: (inv.email ?? '').toLowerCase().trim(),
          startTime: event.start_time,
          eventStatus: event.status === 'canceled' ? 'canceled' : 'active',
          inviteeStatus: inv.status === 'canceled' ? 'canceled' : 'active',
        });
      }
    }
  }

  return out;
}
