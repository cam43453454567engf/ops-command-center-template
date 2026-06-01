// GET /api/sync/audit-kickoffs
//
// Polls Calendly for bookings on the agent-build-onboarding-call event type
// (the second-call kickoff where the AI engineer joins and we collect the
// remainder of the build cost). For every booking that matches an existing
// t30_ai_roi_audits row by email, sets:
//   kickoff_booked = true
//   kickoff_date   = booking.start_time::date
//   audit_call_link = booking.location.join_url (Zoom link)
// And posts a Slack notification once per row (idempotent — we only notify
// when kickoff_booked transitions from null/false → true).
//
// Schedule: every 30 min via Vercel Cron — same cadence as bookings/enrich.

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { postMessage } from '@/lib/bot/slack';
import { withSyncAlerts } from '@/lib/sync/runner';

export const maxDuration = 120;

const DEPOSIT_CHANNEL = process.env.SLACK_AUDIT_DEPOSIT_CHANNEL ?? 'YOUR_SLACK_CHANNEL_ID';

// The event-type slug(s) for your kickoff/onboarding call. Matches the URL
// fragment in your Calendly booking link, e.g.
//   https://calendly.com/your-team/agent-build-onboarding-call
const KICKOFF_EVENT_SLUGS = [
  'agent-build-onboarding-call',
];

const ORG_URI = process.env.CALENDLY_ORG_URI
  ?? `https://api.calendly.com/organizations/YOUR_CALENDLY_ORG_ID`;

interface CalendlyEvent {
  uri: string;
  name: string;
  start_time: string;
  end_time: string;
  status: string;
  event_type: string;          // URI to the event_type resource
  location?: { type?: string; join_url?: string; location?: string };
}

interface CalendlyInvitee {
  uri: string;
  email: string;
  name: string;
  status: string;
  text_reminder_number?: string | null;
  questions_and_answers?: Array<{ question?: string; answer?: string }>;
}

/** Last 10 digits of a phone — comparable across country-code variants. */
function phoneDigits(raw: string | null | undefined): string {
  if (!raw) return '';
  const d = String(raw).replace(/\D+/g, '');
  return d.slice(-10);
}

/** Pull a phone-shaped answer out of the Calendly invitee questions array. */
function extractInviteePhone(inv: CalendlyInvitee): string {
  if (inv.text_reminder_number) return inv.text_reminder_number;
  for (const qa of inv.questions_and_answers ?? []) {
    const a = (qa.answer ?? '').trim();
    if (!a) continue;
    if (/phone|mobile|number/i.test(qa.question ?? '') || /^\+?\d[\d\s().-]{6,}$/.test(a)) {
      return a;
    }
  }
  return '';
}

/** Normalised name key: lowercase, collapse whitespace, strip punctuation. */
function nameKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw).toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
}

// Pat 2026-05-07: wrapped via withSyncAlerts so a throw posts to
// SLACK_OPS_CHANNEL within seconds + clears state on next success.
export const POST = withSyncAlerts('audit-kickoffs', handlePost);

async function handlePost(req: Request) {
  const token = process.env.CALENDLY_TOKEN;
  if (!token) return NextResponse.json({ error: 'CALENDLY_TOKEN not set' }, { status: 500 });

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { searchParams } = new URL(req.url);
  const lookbackDays = Math.max(1, parseInt(searchParams.get('lookback_days') ?? '14', 10) || 14);
  const lookaheadDays = Math.max(1, parseInt(searchParams.get('lookahead_days') ?? '60', 10) || 60);

  const minStart = new Date(Date.now() - lookbackDays * 86400000).toISOString();
  const maxStart = new Date(Date.now() + lookaheadDays * 86400000).toISOString();

  // Pull org-wide scheduled events in window. Filter client-side by event slug.
  const events: CalendlyEvent[] = [];
  let nextPage: string | null = null;
  for (let page = 0; page < 5; page++) {
    const url = nextPage || (
      `https://api.calendly.com/scheduled_events?organization=${encodeURIComponent(ORG_URI)}` +
      `&min_start_time=${minStart}` +
      `&max_start_time=${maxStart}` +
      `&count=100&sort=start_time:asc`
    );
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) {
      console.error(`[audit-kickoffs] events HTTP ${res.status}`);
      break;
    }
    const data = await res.json();
    const items: CalendlyEvent[] = data.collection ?? [];
    events.push(...items);
    nextPage = data.pagination?.next_page_token
      ? `https://api.calendly.com/scheduled_events?organization=${encodeURIComponent(ORG_URI)}&page_token=${data.pagination.next_page_token}&count=100&sort=start_time:asc`
      : null;
    if (!nextPage || items.length < 100) break;
  }

  // Filter to only the kickoff event slug. event_type is a URI ending in
  // /event_types/<uuid> — we don't have the slug there, so match by event NAME.
  // Calendly event.name carries the human-readable event title, which for
  // your-team/agent-build-onboarding-call is something like
  // "Agent Build Onboarding Call". We match case-insensitively, on either
  // a substring of the slug or the human title.
  const slugs = KICKOFF_EVENT_SLUGS.map(s => s.toLowerCase());
  const kickoffEvents = events.filter(e => {
    const name = (e.name ?? '').toLowerCase();
    return slugs.some(s => name.includes(s.replace(/-/g, ' ')) || name.includes(s));
  });

  console.log(`[audit-kickoffs] ${events.length} events fetched, ${kickoffEvents.length} match kickoff slug`);

  // Pull invitees per event in parallel (small batches)
  const BATCH = 10;
  let updatedRows = 0;
  let notifiedRows = 0;
  let unmatchedInvitees = 0;

  for (let i = 0; i < kickoffEvents.length; i += BATCH) {
    const batch = kickoffEvents.slice(i, i + BATCH);
    const invitees = await Promise.allSettled(
      batch.map(async (event) => {
        const r = await fetch(`${event.uri}/invitees`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!r.ok) return { event, invs: [] as CalendlyInvitee[] };
        const j = await r.json();
        return { event, invs: (j.collection ?? []) as CalendlyInvitee[] };
      })
    );

    for (const result of invitees) {
      if (result.status !== 'fulfilled') continue;
      const { event, invs } = result.value;
      const isCancelled = event.status === 'canceled';

      for (const inv of invs) {
        const email = inv.email?.toLowerCase().trim();
        if (!email) continue;
        const inviteePhone = phoneDigits(extractInviteePhone(inv));
        const inviteeNameKey = nameKey(inv.name);

        // 3-strategy match: exact email → phone (last 10 digits) → name key.
        // The Calendly invitee form often differs slightly from the deposit
        // form (different email used, different country-code formatting,
        // first-name-only). We prefer email, fall back to phone, then name.
        // Phone + name lookups skip Closed/Lost rows so we don't reopen
        // already-resolved deals on a coincidental match.
        type Match = { id: string; kickoff_booked: boolean | null; kickoff_date: string | null; client_name: string };
        let row: Match | null = null;
        let matchedBy: 'email' | 'phone' | 'name' | null = null;

        const byEmail = await supa
          .from('t30_ai_roi_audits')
          .select('id, kickoff_booked, kickoff_date, client_name')
          .eq('email', email)
          .order('audit_date', { ascending: false })
          .limit(1);
        if (byEmail.data && byEmail.data.length > 0) {
          row = byEmail.data[0] as Match;
          matchedBy = 'email';
        }

        if (!row && inviteePhone.length === 10) {
          const byPhone = await supa
            .from('t30_ai_roi_audits')
            .select('id, kickoff_booked, kickoff_date, client_name, phone')
            .not('phone', 'is', null)
            .neq('status', 'Closed')
            .neq('status', "Didn't Close - Lost Deal")
            .order('audit_date', { ascending: false })
            .limit(200);
          const candidate = (byPhone.data ?? []).find(
            (r: { phone: string | null }) => phoneDigits(r.phone) === inviteePhone,
          );
          if (candidate) {
            row = candidate as Match;
            matchedBy = 'phone';
            console.log(`[audit-kickoffs] phone-match for ${email}: ${candidate.client_name}`);
          }
        }

        if (!row && inviteeNameKey) {
          const byName = await supa
            .from('t30_ai_roi_audits')
            .select('id, kickoff_booked, kickoff_date, client_name')
            .neq('status', 'Closed')
            .neq('status', "Didn't Close - Lost Deal")
            .order('audit_date', { ascending: false })
            .limit(200);
          const candidate = (byName.data ?? []).find(
            (r: { client_name: string }) => nameKey(r.client_name) === inviteeNameKey,
          );
          if (candidate) {
            row = candidate as Match;
            matchedBy = 'name';
            console.log(`[audit-kickoffs] name-match for ${email}: ${candidate.client_name}`);
          }
        }

        if (!row) {
          unmatchedInvitees++;
          continue;
        }
        void matchedBy;
        const startDate = event.start_time.slice(0, 10);
        const wasNotBooked = !row.kickoff_booked;

        const update: Record<string, unknown> = {
          kickoff_booked: !isCancelled,
          kickoff_date: isCancelled ? row.kickoff_date : startDate,
          kickoff_at:   isCancelled ? null : event.start_time,
          audit_call_link: event.location?.join_url ?? undefined,
        };
        // Promote status if we just booked the kickoff and it's still
        // sitting on Audit Pending.
        if (!isCancelled && wasNotBooked) {
          update.status = 'ROI Audit Call Booked';
        }

        const { error: upErr } = await supa
          .from('t30_ai_roi_audits')
          .update(update)
          .eq('id', row.id);

        if (upErr) {
          console.error(`[audit-kickoffs] update error ${row.id}:`, upErr.message);
          continue;
        }
        updatedRows++;

        // Notify once when a row transitions into "kickoff booked".
        if (!isCancelled && wasNotBooked) {
          try {
            const when = new Date(event.start_time).toLocaleString('en-US', {
              month: 'short', day: 'numeric', year: '2-digit',
              hour: 'numeric', minute: '2-digit', hour12: true,
              timeZone: 'America/New_York',
            });
            await postMessage({
              channel: DEPOSIT_CHANNEL,
              text:
                `:calendar: *Onboarding call booked* — \`${row.client_name}\` (${email}) ` +
                `booked the kickoff for *${when} ET*. ` +
                `<https://your-dashboard.vercel.app/audits|View in dashboard>`,
            });
            notifiedRows++;
          } catch (e) {
            console.error('[audit-kickoffs] slack notify failed:', e);
          }
        }
      }
    }
  }

  return NextResponse.json({
    eventsFetched: events.length,
    kickoffEvents: kickoffEvents.length,
    updatedRows,
    notifiedRows,
    unmatchedInvitees,
  });
}

export const GET = POST;
