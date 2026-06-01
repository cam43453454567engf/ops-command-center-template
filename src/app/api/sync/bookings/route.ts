// Sync worker: unified bookings table (t03_bookings)
// Source: Calendly API → ALL events (active + cancelled, every calendar)
// into t03_bookings. Sales filtering happens at READ time via the
// t03b_calendly_offer_map (data-quality Rule 2 enforcement, 2026-05-17).
// Schedule: every 3 hours via Vercel Cron
//
// 2026-05-17 force-rebuild bump v2 — Vercel had cached the prior bundle

import { NextResponse } from 'next/server';
import { runSync } from '@/lib/sync/runner';
import { buildLeadIndex, matchLead } from '@/lib/sync/lead-matcher';
import { tieredSearchGHLContact, mapGHLContactToLeadRow, isJunkPerson } from '@/lib/mappers/ghl';

export const maxDuration = 300;

const ORG_URI = 'https://api.calendly.com/organizations/YOUR_CALENDLY_ORG_ID';

// Pat 2026-05-17 (Rule 2 enforcement). The old SALES_CALENDARS literal
// was a hardcoded allowlist that silently dropped any Calendly event whose
// name wasn't in it — that's how 31 Intro Call bookings disappeared for 6
// weeks. The map now lives in t03b_calendly_offer_map (DB-editable), and
// every event the sync sees gets captured. Unknown event_names route to
// t03a_unmapped_calendly_events for review instead of being dropped.

// Hard floor: only sync bookings from April 1 2026 onward
const DATE_FLOOR = '2026-04-01T00:00:00Z';

// Pat 2026-05-17 (Rule 3): lifted from 30 days to 180 days. Customers
// book renewals + AI Installation kickoffs 60-120 days out. Previous cap
// silently dropped any booking scheduled further than 30 days ahead.
const FUTURE_WINDOW_DAYS = 180;

interface CalendlyEventMembership {
  user: string;       // user URI
  user_email?: string;
  user_name?: string;
}

interface CalendlyEvent {
  uri: string;
  name: string;
  start_time: string;
  end_time: string;
  status: string; // active | canceled
  created_at: string;
  event_type: string;
  // The Calendly v2 /scheduled_events list already returns this on every event —
  // no extra API call needed. First membership = the host / closer assigned.
  event_memberships?: CalendlyEventMembership[];
}

/** Extract the host/closer email from a Calendly event. First membership wins. */
function extractCloserFromEvent(event: CalendlyEvent): string | null {
  const host = event.event_memberships?.[0]?.user_email;
  return host ? host.toLowerCase().trim() : null;
}

interface CalendlyInvitee {
  uri: string;
  email: string;
  name: string;
  status: string; // active | canceled
  cancel_reason?: string;
  text_reminder_number?: string;
  questions_and_answers?: { question: string; answer: string }[];
  created_at: string;
}

async function fetchCalendlyEvents(token: string, status: 'active' | 'canceled'): Promise<CalendlyEvent[]> {
  const allEvents: CalendlyEvent[] = [];
  const finalMax = new Date(Date.now() + FUTURE_WINDOW_DAYS * 86400000); // Pat 2026-05-17: 180 days, was 30
  const floorDate = new Date(DATE_FLOOR);

  // Split into 5-day chunks to avoid pagination limits from non-sales events
  const chunkMs = 5 * 86400000;
  let chunkStart = floorDate;

  while (chunkStart < finalMax) {
    const chunkEnd = new Date(Math.min(chunkStart.getTime() + chunkMs, finalMax.getTime()));

    // Pat 2026-05-17: Calendly's `page_token` is an opaque cursor
    // that encodes internal query state we can't replicate by re-passing
    // the same filter params. The CORRECT approach (per v3 probe — 170
    // events vs 100 with our self-built URL) is to use Calendly's own
    // `pagination.next_page` URL from the response as-is. That URL
    // contains all the right state — token + internal binding we can't
    // see — and Calendly accepts it.
    //
    // The prior code constructed page-2+ URLs ourselves with just
    // organization+status+page_token+count. Calendly returned HTTP 400
    // "page_token is invalid". Pages 2+ never landed, so chunks with
    // >100 events silently lost everything past the first 100. That's
    // the deterministic loss of May 14-15 bookings the whole-day debug
    // session was hunting.
    let url: string | null =
      `https://api.calendly.com/scheduled_events` +
      `?organization=${encodeURIComponent(ORG_URI)}` +
      `&status=${status}` +
      `&min_start_time=${chunkStart.toISOString()}` +
      `&max_start_time=${chunkEnd.toISOString()}` +
      `&count=100&sort=start_time:asc`;

    for (let page = 0; page < 50 && url; page++) {
      const res = await fetchCalendlyWithBackoff(url, token);

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        console.error(`[sync/bookings] Calendly events HTTP ${res.status} (gave up after retries): ${body.slice(0, 200)}`);
        break;
      }

      const data = await res.json();
      const events = (data.collection ?? []) as CalendlyEvent[];
      allEvents.push(...events);

      // Use Calendly's own URL for the next page — DO NOT construct.
      url = data.pagination?.next_page ?? null;
      if (!url || events.length < 100) break;
    }

    chunkStart = chunkEnd;
  }

  return allEvents;
}

async function fetchInvitees(token: string, eventUri: string): Promise<CalendlyInvitee[]> {
  const res = await fetchCalendlyWithBackoff(`${eventUri}/invitees`, token);
  if (!res.ok) return [];
  const data = await res.json();
  return data.collection ?? [];
}

/** Pat 2026-05-17: Calendly rate-limits at ~1000 req/hour. The
 *  previous "fail silently on non-200" behaviour was dropping entire
 *  chunks (5 days of bookings each) whenever a 429 hit. This wrapper
 *  retries up to 4× with exponential backoff (1s, 2s, 4s, 8s) when
 *  Calendly returns 429 or 5xx. Non-retryable errors (401, 404 etc.)
 *  return the response immediately so the caller can decide. */
async function fetchCalendlyWithBackoff(url: string, token: string, maxRetries = 4): Promise<Response> {
  let lastRes: Response | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) return res;
    // Retry on rate-limit (429) or transient server errors (5xx)
    if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
      lastRes = res;
      if (attempt === maxRetries) break;
      const retryAfterHeader = res.headers.get('retry-after');
      const retryAfterMs = retryAfterHeader
        ? Math.min(Number(retryAfterHeader) * 1000, 30_000)
        : Math.min(1000 * 2 ** attempt, 8000);
      console.warn(`[sync/bookings] Calendly ${res.status} on ${url.slice(0, 80)}… retrying in ${retryAfterMs}ms (attempt ${attempt + 1}/${maxRetries})`);
      await new Promise((r) => setTimeout(r, retryAfterMs));
      continue;
    }
    return res; // 4xx other than 429 — caller handles
  }
  return lastRes ?? new Response(null, { status: 599 });
}

/** Extract phone number from Calendly's questions_and_answers. */
function extractPhone(qas: { question: string; answer: string }[] | undefined): string | null {
  if (!qas || qas.length === 0) return null;
  for (const qa of qas) {
    const q = qa.question.toLowerCase();
    if (q.includes('phone') || q.includes('number') || q.includes('cell') || q.includes('mobile')) {
      const cleaned = (qa.answer || '').trim();
      if (cleaned) return cleaned;
    }
  }
  return null;
}

/** Pat 2026-05-17: offer mapping now lives in t03b_calendly_offer_map.
 *  This function is no longer in use — kept as a stub to surface any caller
 *  that didn't get migrated. Delete in a future cleanup pass. */
function salesCalendarOffer(eventName: string): string | null {
  throw new Error(
    `salesCalendarOffer() removed — use t03b_calendly_offer_map and the offerByName map built in POST(). eventName=${eventName}`,
  );
}

export async function POST() {
  const result = await runSync('bookings', async (sb) => {
    const token = process.env.CALENDLY_TOKEN;
    if (!token) throw new Error('CALENDLY_TOKEN not set');

    // Pat 2026-05-17 (Rule 2 enforcement). Load the DB-resident offer
    // map. Replaces the old hardcoded SALES_CALENDARS literal.
    const { data: offerMapRows, error: offerMapErr } = await sb
      .from('t03b_calendly_offer_map')
      .select('event_name, offer, active')
      .eq('active', true);
    if (offerMapErr) {
      throw new Error(`failed to load t03b_calendly_offer_map: ${offerMapErr.message}`);
    }
    const offerByName = new Map<string, string>();
    for (const r of (offerMapRows ?? []) as Array<{ event_name: string; offer: string }>) {
      offerByName.set(r.event_name, r.offer);
    }
    console.log(`[sync/bookings] loaded ${offerByName.size} offer mappings from t03b_calendly_offer_map`);

    // Fetch active and canceled events in parallel
    const [activeEvents, canceledEvents] = await Promise.all([
      fetchCalendlyEvents(token, 'active'),
      fetchCalendlyEvents(token, 'canceled'),
    ]);

    // Capture EVERYTHING. Old code filtered to a sales allowlist on write
    // — that's how 31 Intro Call bookings vanished. Now every Calendly
    // event flows into t03_bookings; offer comes from the map (or NULL
    // if unmapped, which routes to the audit queue).
    console.log(`[sync/bookings] Fetched ${activeEvents.length} active + ${canceledEvents.length} canceled events from Calendly (capturing all)`);

    // Aggregate unmapped event_names so we can write them to the audit
    // table in one batch at the end. Each entry tracks first sample URI
    // for debugging.
    const unmappedAgg = new Map<string, { count: number; sampleUri: string }>();
    for (const e of [...activeEvents, ...canceledEvents]) {
      if (!offerByName.has(e.name)) {
        const cur = unmappedAgg.get(e.name);
        if (cur) cur.count += 1;
        else unmappedAgg.set(e.name, { count: 1, sampleUri: e.uri });
      }
    }

    const bookingRows: any[] = [];

    // Pat 2026-05-18: strict allowlist on writes. Only events whose
    // event_name is in t03b_calendly_offer_map get written to t03; any
    // unknown calendar lands in t03a_unmapped_calendly_events (the audit
    // queue) for review at /admin/unmapped-calendars but does NOT
    // pollute t03 itself.
    //
    // This is a deliberate reversion of the capture-all behaviour. Tradeoff:
    // future renames in Calendly silently drop new bookings UNTIL the
    // admin adds the new event_name to the map. The audit queue plus the
    // daily reconcile alert (attribution vs t03 drift) are the safety nets.
    const allEvents = [
      ...activeEvents
        .filter((e) => offerByName.has(e.name))
        .map((e) => ({ ...e, _calendlyStatus: 'active' as const })),
      ...canceledEvents
        .filter((e) => offerByName.has(e.name))
        .map((e) => ({ ...e, _calendlyStatus: 'canceled' as const })),
    ];

    const BATCH = 10;
    for (let i = 0; i < allEvents.length; i += BATCH) {
      const batch = allEvents.slice(i, i + BATCH);
      const inviteeResults = await Promise.allSettled(
        batch.map(e => fetchInvitees(token, e.uri))
      );

      for (let j = 0; j < batch.length; j++) {
        const event = batch[j];
        const result = inviteeResults[j];
        if (result.status !== 'fulfilled') continue;
        const invitees = result.value;
        // offer = null when event_name isn't in the map — read-time
        // filters in ai-funnel etc. will pick up the offer via the same
        // map table, so NULL here is a feature not a bug.
        const offer = offerByName.get(event.name) ?? null;

        for (const inv of invitees) {
          if (!inv.email) continue;
          const isJunk = isJunkPerson({ name: inv.name, email: inv.email, phone: extractPhone(inv.questions_and_answers) });

          // Skip junk/test bookings — use the shared isJunkPerson filter so
          // booking sync and the GHL mapper agree on what counts as junk.
          // Covers placeholder identities, disposable mail, "test" anywhere, etc.
          if (isJunk) continue;

          const invId = inv.uri.split('/').pop()!;

          // Future-dated bookings get a PENDING marker on all three columns so
          // the dashboard clearly shows the call hasn't happened yet (Pat
          // 2026-04-19). Past-dated bookings fall through to enrich as normal.
          const isFuture = new Date(event.start_time).getTime() > Date.now();
          const isCancelled = event._calendlyStatus === 'canceled';
          let initialStatus: string | null = null;
          let initialExplanation: string | null = null;
          let initialDetails: string | null = null;
          if (isCancelled) {
            initialStatus = 'Cancelled';
            initialExplanation = inv.cancel_reason || null;
          } else if (isFuture) {
            initialStatus = 'PENDING';
            initialExplanation = 'PENDING — CALL NOT TAKEN';
            initialDetails = 'PENDING — CALL NOT TAKEN';
          }

          // Pat 2026-05-17 force-rebuild v4 — Vercel was caching pre-P1
          // bundle. Restructured into an inline const assembly + explicit
          // event_name fallback so we can see in the data whether the
          // deployed code is writing this field at all.
          const eventNameValue: string = event.name || '__SYNC_V4_NULL_EVENT_NAME__';
          const newRow = {
            id: invId,
            date_created: inv.created_at,
            date_booked_for: event.start_time,
            name: inv.name || 'Unknown',
            email: inv.email.toLowerCase().trim(),
            phone: extractPhone(inv.questions_and_answers),
            calendar: event.name,
            event_name: eventNameValue,
            offer,
            status: initialStatus,
            call_outcome_explanation: initialExplanation,
            call_outcome_details: initialDetails,
            calendly_event_url: event.uri,
            // Closer assigned at booking time — extracted from Calendly event host.
            // Enrich later falls back to t04_call_recordings.closer_email for
            // historical rows that predate this field.
            closer_assigned: extractCloserFromEvent(event),
            updated_at: new Date().toISOString(),
          };
          bookingRows.push(newRow);
        }
      }
    }

    // Before upserting, check which bookings already exist so we don't overwrite
    // status/details set by the enrich/QA pipelines
    const existingEmails = new Map<string, { id: string; date_booked_for: string }>();
    const existingWithStatus = new Set<string>();
    const { data: existingBookings } = await sb
      .from('t03_bookings')
      .select('id, email, date_booked_for, status');
    for (const b of existingBookings ?? []) {
      if (b.email) existingEmails.set(b.email.toLowerCase(), { id: b.id, date_booked_for: b.date_booked_for });
      if (b.status) existingWithStatus.add(b.id);
    }

    // Strip status/explanation/details from rows that already have enriched
    // status — prevents overwriting 'Showed' back to 'Cancelled' on re-sync
    // AND prevents blanking call_outcome_details that the details route
    // generated. call_outcome_details is owned by the details pipeline, not
    // the Calendly sync.
    for (const row of bookingRows) {
      if (existingWithStatus.has(row.id)) {
        delete row.status;
        delete row.call_outcome_explanation;
        delete row.call_outcome_details;
      }
      // Never null out a previously-populated closer_assigned. Only overwrite
      // when Calendly returned a concrete host. If the event has no host in the
      // list response (rare), leave whatever's in the DB (Grain-backfilled etc).
      if (!row.closer_assigned) delete row.closer_assigned;
    }

    // Pat 2026-05-17 — heartbeat: write code-version + sample row keys
    // into t91_monitor_state so we can verify WHICH version of this route's
    // bundle Vercel is executing. The probe path that wrote PROBE-... earlier
    // proved that direct .update() can write event_name; if the heartbeat
    // shows has_event_name=true AND the upserts still NULL-out event_name,
    // the bug is in the upsert path (Postgres trigger, schema-cache for
    // writes, etc.) — not the code body.
    if (bookingRows.length > 0) {
      const sampleKeys = Object.keys(bookingRows[0]);
      const sampleEventName = (bookingRows[0] as { event_name?: string }).event_name ?? null;
      console.log(`[sync/bookings] sample-row keys: ${sampleKeys.join(', ')}  has_event_name=${sampleKeys.includes('event_name')}  sample_event_name=${JSON.stringify(sampleEventName)}`);
      try {
        await sb.from('t91_monitor_state').upsert(
          {
            table_name: 'sync:bookings:debug',
            last_status: 'OK',
            last_check: new Date().toISOString(),
            // Reusing last_age_min as a free integer slot; not its original
            // purpose but the row schema fits and we don't have a JSON field
            // there. Numeric encoding: 1=has_event_name, 0=missing.
            last_age_min: sampleKeys.includes('event_name') ? 1 : 0,
          },
          { onConflict: 'table_name' },
        );
      } catch { /* never block sync on debug write */ }
    }

    // Upsert all bookings into t03_bookings
    let upserted = 0;
    let upsertErrors = 0;
    for (let i = 0; i < bookingRows.length; i += 100) {
      const { error } = await sb
        .from('t03_bookings')
        .upsert(bookingRows.slice(i, i + 100), { onConflict: 'id' });
      if (error) {
        upsertErrors += 1;
        console.error(`[sync/bookings] upsert batch ${i / 100} failed: ${error.message}`);
        if (upsertErrors > 5) throw error;
        continue;
      }
      upserted += bookingRows.slice(i, i + 100).length;
    }
    if (upsertErrors > 0) {
      console.log(`[sync/bookings] WARNING: ${upsertErrors} batches errored (kept going up to 5)`);
    }

    // If a booking's date changed (rebook), clear status/details so they get regenerated
    let dateChanges = 0;
    for (const row of bookingRows) {
      const existing = existingEmails.get(row.email);
      if (existing && existing.id !== row.id && existing.date_booked_for !== row.date_booked_for) {
        // This is a new Calendly event for an existing email — date changed
        // The dedup step below will handle which one to keep
        dateChanges++;
      }
    }
    if (dateChanges > 0) {
      console.log(`[sync/bookings] Detected ${dateChanges} rebooks (date changed for existing emails)`);
    }

    // --- Link bookings to leads via tiered matching ---
    // If no lead exists, create a stub lead so every booking has a lead_id.
    // Also pull contact_link from the matched lead for easy GHL access.
    const leadIndex = await buildLeadIndex(sb);

    // Build a lead_id → contact_link lookup
    const { data: leadsWithLinks } = await sb
      .from('t01_leads')
      .select('id, contact_link')
      .not('contact_link', 'is', null);
    const contactLinkByLeadId = new Map<string, string>();
    for (const l of leadsWithLinks ?? []) {
      if (l.contact_link) contactLinkByLeadId.set(l.id, l.contact_link);
    }

    let linked = 0;
    // Pat 2026-05-18: stub creation removed. Counter retained at 0 for
    // the log line's compat; will always be zero going forward.
    const stubsCreated = 0;
    let liveResolved = 0;

    const ghlToken = process.env.GHL_API_KEY;
    const ghlLocationId = process.env.GHL_LOCATION_ID;
    const ghlAvailable = !!(ghlToken && ghlLocationId);

    for (const row of bookingRows) {
      let leadId = matchLead(leadIndex, row.email, row.phone, row.name);

      // Tier 2: local index missed — ask GHL directly by phone → email → name.
      // This catches contacts that aren't yet in t01_leads (fresh opt-ins, email
      // drift like jennifer@x vs ryanchute@x, or past the pagination horizon).
      if (!leadId && ghlAvailable) {
        const ghlContact = await tieredSearchGHLContact(ghlToken!, ghlLocationId!, {
          phone: row.phone,
          email: row.email,
          name: row.name,
        });
        if (ghlContact) {
          const leadRow = mapGHLContactToLeadRow(ghlContact, ghlLocationId!);
          if (leadRow) {
            const { error: upErr } = await sb
              .from('t01_leads')
              .upsert(leadRow, { onConflict: 'id' });
            if (!upErr) {
              leadId = leadRow.id;
              // Refresh local index so later rows in this batch see it
              if (leadRow.email) leadIndex.byEmail.set(leadRow.email, leadRow.id);
              if (leadRow.phone) {
                const d = leadRow.phone.replace(/[^\d]/g, '');
                if (d.length >= 7) leadIndex.byPhone.set(d, leadRow.id);
              }
              const nm = (leadRow.name ?? '').toLowerCase().trim();
              if (nm.length >= 3) leadIndex.byName.set(nm, leadRow.id);
              if (leadRow.contact_link) contactLinkByLeadId.set(leadRow.id, leadRow.contact_link);
              liveResolved++;
            }
          }
        }
      }

      // Pat 2026-05-18: stub-creation removed. Previous behavior
      // upserted a `cal-<email>` placeholder row into t01_leads whenever a
      // Calendly booking arrived for an email GHL didn't know about. That
      // polluted t01_leads with 191 phantom contacts (Internal/Onboarding
      // calendars, test bookings, etc.) that weren't in GHL.
      //
      // New policy: GHL is the SINGLE source of truth for t01_leads.
      // Bookings for emails not in GHL stay in t03_bookings with
      // lead_id=null — orphaned but visible. They get auto-linked the
      // moment the contact lands in GHL (next sync run after they're
      // added).

      if (leadId) {
        const contactLink = contactLinkByLeadId.get(leadId) ?? null;
        await sb.from('t03_bookings').update({ lead_id: leadId, contact_link: contactLink }).eq('id', row.id);
        linked++;
      }
    }

    console.log(`[sync/bookings] Upserted ${upserted} bookings. Linked ${linked}/${upserted}. Live-resolved ${liveResolved} from GHL. Created ${stubsCreated} stubs.`);

    // Pat 2026-05-17 (Rule 2): record every unknown event_name we saw
    // into the audit queue. /admin/unmapped-calendars displays this list
    // so new Calendly calendars can be mapped before any data drifts away.
    let unmappedRecorded = 0;
    if (unmappedAgg.size > 0) {
      const nowIso = new Date().toISOString();
      const rows = Array.from(unmappedAgg.entries()).map(([event_name, v]) => ({
        event_name,
        last_seen_at: nowIso,
        occurrences: v.count,
        sample_event_uri: v.sampleUri,
      }));
      // Upsert: on conflict, bump occurrences and refresh last_seen_at.
      // Use raw SQL because PostgREST upsert can't do arithmetic in DO UPDATE.
      for (const r of rows) {
        const { error } = await sb.rpc('upsert_unmapped_calendly_event', {
          p_event_name: r.event_name,
          p_last_seen_at: r.last_seen_at,
          p_occurrences: r.occurrences,
          p_sample_event_uri: r.sample_event_uri,
        });
        if (error) {
          // RPC may not exist yet — fall back to plain upsert (occurrences won't accumulate)
          const { error: upErr } = await sb
            .from('t03a_unmapped_calendly_events')
            .upsert(
              { event_name: r.event_name, last_seen_at: r.last_seen_at, occurrences: r.occurrences, sample_event_uri: r.sample_event_uri },
              { onConflict: 'event_name' },
            );
          if (!upErr) unmappedRecorded += 1;
        } else {
          unmappedRecorded += 1;
        }
      }
      console.log(`[sync/bookings] Recorded ${unmappedRecorded} unmapped event_names to t03a_unmapped_calendly_events: ${Array.from(unmappedAgg.keys()).join(' | ')}`);
    }

    // --- DISABLED: destructive dedup (rebook chains) ---
    // This previously DELETED older booking rows per email chain, preferring
    // NULL-status (future) bookings over classified past ones. It destroyed
    // ~75 enriched classifications between its cron runs on 2026-04-18.
    // Rebook chains are now handled non-destructively in enrich v2: the
    // earlier booking gets status='Rescheduled', both rows are preserved for
    // audit. No rows should be deleted here.
    const deduped = 0;

    return {
      rowsUpserted: upserted,
      rowsSkipped: 0,
      deduped,
      unmappedEventNamesRecorded: unmappedRecorded,
      unmappedEventNamesSeen: unmappedAgg.size,
    };
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export const GET = POST;
