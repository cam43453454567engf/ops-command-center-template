// Fathom → t04_call_recordings sync worker
//
// Pat 2026-05-08: Fathom is now the PRIMARY call-recording source.
// Grain is decommissioned (cron removed from vercel.json, route kept as
// dead code until we're sure the Fathom feed is healthy). The dedup
// against existing Grain rows is gone — Fathom rows now win freely.
//
// Fetches meetings from Fathom, pulls per-meeting transcript + summary,
// filters to closer sales calls only (controlled by t90_team_roster),
// extracts prospect names, cross-references against t01_leads +
// t03_bookings, and upserts into t04_call_recordings with `source =
// 'fathom'`.
//
// Filtering: only owners with role='closer' in t90_team_roster, and
// call_type !== 'internal'.
//
// Schedule: 0 21 * * * (9 PM UTC daily). Real-time updates handled by
// the Fathom webhook at /api/webhooks/fathom (signed via
// FATHOM_WEBHOOK_SECRET).

import { NextResponse } from 'next/server';
import {
  fetchFathomMeetings,
  extractProspectNameFromFathom,
} from '@/lib/mappers/fathom';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { withSyncAlerts } from '@/lib/sync/runner';

export const maxDuration = 300;

export const POST = withSyncAlerts('fathom', handlePost);
// (GET is exported further down — `export const GET = POST` — and
// inherits the wrapper because POST is already wrapped here.)

async function handlePost(request: Request) {
  const token = process.env.FATHOM_API_KEY;
  if (!token) {
    return NextResponse.json({ error: 'FATHOM_API_KEY not configured' }, { status: 500 });
  }

  const supabase = await getServerSupabaseAsync();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase not configured' }, { status: 500 });
  }

  // Knobs:
  //   ?lookback_days=N  — how far back to pull (default 14 — daily delta)
  //   ?max_pages=N      — list-endpoint pagination cap (default 20 ≈ 400 meetings)
  const { searchParams } = new URL(request.url);
  const lookbackDays = Math.max(1, parseInt(searchParams.get('lookback_days') ?? '14', 10) || 14);
  const maxPagesParam = Number(searchParams.get('max_pages'));
  const maxPages = Number.isFinite(maxPagesParam) && maxPagesParam > 0 ? Math.min(maxPagesParam, 200) : 20;

  // Closer roster — only their meetings get synced as sales calls.
  const { data: closers } = await supabase
    .from('t90_team_roster')
    .select('email')
    .eq('role', 'closer')
    .eq('active', true);

  const closerEmails = new Set(
    (closers ?? []).map((c: { email: string }) => c.email.toLowerCase()),
  );

  if (closerEmails.size === 0) {
    return NextResponse.json({ error: 'No active closers in t90_team_roster' }, { status: 500 });
  }

  console.log(`[fathom-sync] active closers: ${[...closerEmails].join(', ')}`);

  // Fetch meetings from Fathom list endpoint
  const meetings = await fetchFathomMeetings(token, lookbackDays, maxPages);
  console.log(`[fathom-sync] fetched ${meetings.length} meetings (lookback=${lookbackDays}d, maxPages=${maxPages})`);

  // Closer-only filter: keep meetings whose ownerEmail is a known closer.
  // If ownerEmail is null (some Fathom payloads don't include host), fall
  // back to attendee-email matching — still safer than syncing everyone.
  const closerMeetings = meetings.filter(m => {
    if (m.ownerEmail && closerEmails.has(m.ownerEmail)) return true;
    // Fallback: any attendee is a closer
    return m.attendeeEmails.some(e => closerEmails.has(e));
  });
  const salesMeetings = closerMeetings.filter(m => m.callType !== 'internal');
  const internalSkipped = closerMeetings.length - salesMeetings.length;
  const nonCloserSkipped = meetings.length - closerMeetings.length;

  console.log(
    `[fathom-sync] ${salesMeetings.length} sales meetings, ` +
    `${internalSkipped} internal skipped, ${nonCloserSkipped} non-closer skipped`,
  );

  // Lookups: leads, bookings, lead.offer (same shape as Grain sync).
  const { data: leads } = await supabase
    .from('t01_leads')
    .select('id, name, email');
  const leadByNameLower = new Map<string, { id: string; email: string }>();
  const leadByEmail = new Map<string, { id: string; name: string }>();
  const leadByFirstName = new Map<string, { id: string; email: string } | null>();
  for (const l of leads ?? []) {
    if (l.email) leadByEmail.set(l.email.toLowerCase().trim(), { id: l.id, name: l.name });
    if (l.name) {
      leadByNameLower.set(l.name.toLowerCase().trim(), { id: l.id, email: l.email });
      const first = l.name.toLowerCase().trim().split(/\s+/)[0];
      if (first && first.length >= 3) {
        if (leadByFirstName.has(first)) {
          leadByFirstName.set(first, null); // ambiguous
        } else {
          leadByFirstName.set(first, { id: l.id, email: l.email });
        }
      }
    }
  }

  const { data: bookings } = await supabase
    .from('t03_bookings')
    .select('id, email, lead_id, date_booked_for, offer');
  const bookingByEmail = new Map<string, string>();
  const bookingByLeadId = new Map<string, string>();
  const bookingDateByEmail = new Map<string, string>();
  const bookingOfferById = new Map<string, string>();
  for (const b of bookings ?? []) {
    if (b.email) {
      bookingByEmail.set(b.email.toLowerCase(), b.id);
      if (b.date_booked_for) {
        bookingDateByEmail.set(b.email.toLowerCase(), b.date_booked_for.slice(0, 10));
      }
    }
    if (b.lead_id) bookingByLeadId.set(b.lead_id, b.id);
    if (b.offer) bookingOfferById.set(b.id, b.offer);
  }

  const { data: leadsWithOffer } = await supabase
    .from('t01_leads')
    .select('id, offer')
    .not('offer', 'is', null);
  const leadOfferById = new Map<string, string>();
  for (const l of leadsWithOffer ?? []) {
    if (l.offer) leadOfferById.set(l.id, l.offer);
  }

  function offerFromTitle(title: string | null | undefined): string | null {
    if (!title) return null;
    const t = title.toLowerCase();
    if (/(ai[-\s]?roi|ai installation|ai implementation|dfybot|ai agent|ai.*audit|ai integration|ai assessment)/.test(t)) return 'AI Installation';
    if (/(agency systems|agency scaling|agency launch|agency strategy|live workshop|license.*scale|\bl&s\b)/.test(t)) return 'Pro Plan';
    if (/(launch.*land|\bl&l\b)/.test(t)) return 'Starter Plan';
    return null;
  }

  let upserted = 0;
  let errors = 0;
  let detailFailed = 0;
  const errorDetails: Array<{ id: string; message: string }> = [];

  for (const m of salesMeetings) {
    try {
      const callDate = (m.scheduledStart || m.createdAt || '').slice(0, 10);
      const prospectName = extractProspectNameFromFathom(m.title, m.ownerEmail);

      // Pat 2026-05-08: fetchFathomMeetings now pulls transcript/summary/
      // action_items inline (via include_* flags), so `m` IS the full detail.
      // No per-recording re-fetch needed.
      const detail = m;
      if (!detail.summary && !detail.durationMin) {
        detailFailed++;
        // Don't skip — still upsert the metadata so the recording shows up
        // on the Calls tab. Scoring just won't run until transcript exists.
      }

      // Lead/booking matching (same logic as Grain sync)
      let ghlContactId: string | null = null;
      let leadEmail: string | null = null;
      if (prospectName) {
        const nameKey = prospectName.toLowerCase().trim();
        let match = leadByNameLower.get(nameKey);
        if (!match) {
          const firstName = nameKey.split(/\s+/)[0];
          if (firstName && firstName.length >= 3) {
            const firstMatch = leadByFirstName.get(firstName);
            if (firstMatch) match = firstMatch;
          }
        }
        if (match) {
          ghlContactId = match.id;
          leadEmail = match.email;
        }
      }

      // Attendee-email fallback if name didn't resolve
      if (!leadEmail) {
        for (const e of m.attendeeEmails) {
          const lead = leadByEmail.get(e);
          if (lead) {
            ghlContactId = lead.id;
            leadEmail = e;
            break;
          }
        }
      }

      // Booking match
      let bookingId: string | null = null;
      if (leadEmail) {
        bookingId = bookingByEmail.get(leadEmail.toLowerCase()) ?? null;
      }
      if (!bookingId && ghlContactId) {
        bookingId = bookingByLeadId.get(ghlContactId) ?? null;
      }
      if (!bookingId && leadEmail && callDate) {
        const bookingDate = bookingDateByEmail.get(leadEmail.toLowerCase());
        if (bookingDate) {
          const callD = new Date(callDate).getTime();
          const bookD = new Date(bookingDate).getTime();
          if (Math.abs(callD - bookD) <= 86400000) {
            bookingId = bookingByEmail.get(leadEmail.toLowerCase()) ?? null;
          }
        }
      }

      const offer =
        (bookingId && bookingOfferById.get(bookingId)) ||
        (ghlContactId && leadOfferById.get(ghlContactId)) ||
        offerFromTitle(m.title) ||
        null;

      // Prefix the row id so a Grain recording with the same numeric id
      // (extremely unlikely but possible across systems) can't collide.
      const rowId = `fathom-${m.recordingId}`;

      // Build the transcript proxy URL on the STABLE production alias.
      //
      // Fix: previously used `new URL(path, request.url)` which baked the
      // *ephemeral preview-deploy* URL into the DB. Those preview URLs roll
      // off and start returning 502, leaving Fathom rows un-scoreable because
      // the scorer's fetch silently failed.
      //
      // The scoring pipeline now bypasses this URL for Fathom (calls the
      // Fathom API directly by recording_id), so the URL is mostly
      // decorative — but we still write a stable one so any downstream
      // consumer or human click works.
      const baseUrl =
        process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
          : 'https://your-dashboard.vercel.app';
      const transcriptProxyUrl = `${baseUrl}/api/fathom/transcript/${m.recordingId}`;

      // Match the Grain sync's column set exactly (proven to work in prod)
      // plus the `source` column from migration 0033. Pat 2026-05-08:
      // earlier shape included call_type / summary / intelligence_notes
      // which the live t04 schema doesn't have, causing every upsert to
      // fail with "Could not find the 'call_type' column".
      const row = {
        id: rowId,
        source: 'fathom' as const,
        call_date: callDate || null,
        call_title: m.title,
        duration_min: detail.durationMin,
        closer_email: m.ownerEmail,
        grain_url: m.url,                    // reused as generic recording URL
        transcript_txt_url: transcriptProxyUrl,
        prospect_name: prospectName,
        ghl_contact_id: ghlContactId,
        booking_id: bookingId,
        offer,
      };

      const { error } = await supabase
        .from('t04_call_recordings')
        .upsert(row, { onConflict: 'id' });

      if (error) {
        console.error(`[fathom-sync] upsert error for ${rowId}: ${error.message}`);
        errors++;
        if (errorDetails.length < 5) {
          errorDetails.push({ id: rowId, message: error.message });
        }
      } else {
        upserted++;
      }
    } catch (err) {
      console.error(`[fathom-sync] error processing ${m.id}:`, err);
      errors++;
    }
  }

  console.log(
    `[fathom-sync] done. upserted=${upserted} errors=${errors} detailFailed=${detailFailed}`,
  );

  return NextResponse.json({
    total: meetings.length,
    salesMeetings: salesMeetings.length,
    nonCloserSkipped,
    internalSkipped,
    detailFailed,
    upserted,
    errors,
    errorDetails,
  });
}

// Vercel Cron sends GET requests
export const GET = POST;
