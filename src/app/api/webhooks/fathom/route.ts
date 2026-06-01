// Fathom webhook — real-time call recording ingestion.
//
// Fathom posts an event when a meeting completes (transcript ready). We
// verify the Svix-style signature, then upsert into t04_call_recordings
// using the same logic as /api/sync/fathom. The daily cron is the safety
// net — the webhook keeps the Calls tab fresh between cron ticks.
//
// Auth: Svix signature scheme. Headers:
//   svix-id          unique webhook delivery id
//   svix-timestamp   unix seconds
//   svix-signature   "v1,<base64-hmac-sha256>" (whitespace-separated list
//                    if multiple keys are active)
// Signing payload:    `${id}.${timestamp}.${rawBody}`
// Secret: FATHOM_WEBHOOK_SECRET — `whsec_…` prefix is stripped, remainder
//         base64-decoded, used as raw HMAC key.
//
// Pat 2026-05-08: webhook URL configured in Fathom dashboard:
//   https://your-dashboard.vercel.app/api/webhooks/fathom

import { NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  fetchFathomMeetingDetail,
  extractProspectNameFromFathom,
} from '@/lib/mappers/fathom';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const maxDuration = 60;

interface FathomWebhookPayload {
  // The shape varies; we look for these common shapes:
  recording_id?: number;
  recording?: { id?: number; recording_id?: number };
  data?: { recording_id?: number; recording?: { id?: number } };
  event?: string;
  event_type?: string;
  type?: string;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  try {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  } catch {
    return false;
  }
}

function verifySvixSignature(
  rawBody: string,
  headerId: string | null,
  headerTimestamp: string | null,
  headerSignature: string | null,
  secret: string,
): boolean {
  if (!headerId || !headerTimestamp || !headerSignature) return false;

  // Reject replays older than 5 minutes (or future-dated by > 5 minutes).
  const ts = Number(headerTimestamp);
  if (!Number.isFinite(ts)) return false;
  const drift = Math.abs(Date.now() / 1000 - ts);
  if (drift > 300) return false;

  // Strip whsec_ prefix and base64-decode the secret.
  const rawSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  let keyBuf: Buffer;
  try {
    keyBuf = Buffer.from(rawSecret, 'base64');
    if (keyBuf.length === 0) keyBuf = Buffer.from(rawSecret, 'utf8');
  } catch {
    keyBuf = Buffer.from(rawSecret, 'utf8');
  }

  const signed = `${headerId}.${headerTimestamp}.${rawBody}`;
  const expected = createHmac('sha256', keyBuf).update(signed).digest('base64');

  // Header may contain multiple sigs space-separated, each "v1,<base64>".
  for (const part of headerSignature.split(/\s+/)) {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) continue;
    if (timingSafeEqualStr(sig, expected)) return true;
  }
  return false;
}

function extractRecordingId(payload: FathomWebhookPayload): number | null {
  const candidate =
    payload.recording_id ??
    payload.recording?.id ??
    payload.recording?.recording_id ??
    payload.data?.recording_id ??
    payload.data?.recording?.id ??
    null;
  if (candidate == null) return null;
  const n = Number(candidate);
  return Number.isFinite(n) ? n : null;
}

export async function POST(req: Request) {
  const secret = process.env.FATHOM_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'FATHOM_WEBHOOK_SECRET not configured' }, { status: 500 });
  }
  const apiKey = process.env.FATHOM_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: 'FATHOM_API_KEY not configured' }, { status: 500 });
  }

  const rawBody = await req.text();
  const ok = verifySvixSignature(
    rawBody,
    req.headers.get('svix-id'),
    req.headers.get('svix-timestamp'),
    req.headers.get('svix-signature'),
    secret,
  );
  if (!ok) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  }

  let payload: FathomWebhookPayload = {};
  try {
    payload = JSON.parse(rawBody) as FathomWebhookPayload;
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  // We only act on completion-style events. Any unknown event type is acked.
  const eventType = payload.event ?? payload.event_type ?? payload.type ?? '';
  const isCompletion = /complet|ready|transcrib|recording/.test(eventType.toLowerCase());

  const recordingId = extractRecordingId(payload);
  if (!recordingId) {
    // No recording ID we can act on — ack anyway so Fathom doesn't retry forever.
    return NextResponse.json({ ok: true, acted: false, reason: 'no recording_id', eventType });
  }

  const supabase = await getServerSupabaseAsync();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase not configured' }, { status: 500 });
  }

  // Closer-only filter — must match what the cron does so the Calls tab
  // stays consistent across feeds.
  const { data: closers } = await supabase
    .from('t90_team_roster')
    .select('email')
    .eq('role', 'closer')
    .eq('active', true);
  const closerEmails = new Set(
    (closers ?? []).map((c: { email: string }) => c.email.toLowerCase()),
  );

  // Fetch meeting detail (fathom's webhook payload is intentionally thin —
  // we always pull the canonical record from the API).
  const detail = await fetchFathomMeetingDetail(apiKey, recordingId);
  const ownerLower = detail.ownerEmail?.toLowerCase() ?? '';
  if (!ownerLower || !closerEmails.has(ownerLower)) {
    return NextResponse.json({ ok: true, acted: false, reason: 'not a closer call', recordingId });
  }
  if (detail.callType === 'internal') {
    return NextResponse.json({ ok: true, acted: false, reason: 'internal meeting', recordingId });
  }

  const callDate = (detail.scheduledStart || detail.createdAt || '').slice(0, 10);
  const prospectName = extractProspectNameFromFathom(detail.title, detail.ownerEmail);

  // Best-effort lead match: by attendee email only. The cron does fuller
  // matching against t01_leads + t03_bookings; we keep the webhook minimal
  // and let the cron / scoring jobs enrich downstream.
  let ghlContactId: string | null = null;
  let leadEmail: string | null = null;
  for (const e of detail.attendeeEmails) {
    if (closerEmails.has(e)) continue;
    const { data: lead } = await supabase
      .from('t01_leads')
      .select('id, email')
      .eq('email', e)
      .maybeSingle();
    if (lead) {
      ghlContactId = (lead as { id: string }).id;
      leadEmail = (lead as { email: string }).email;
      break;
    }
  }

  let bookingId: string | null = null;
  if (leadEmail) {
    const { data: booking } = await supabase
      .from('t03_bookings')
      .select('id')
      .eq('email', leadEmail.toLowerCase())
      .order('date_booked_for', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (booking) bookingId = (booking as { id: string }).id;
  }

  // Match the Grain sync's column set (proven to work in prod) plus
  // the `source` column from migration 0033. call_type / summary /
  // intelligence_notes don't exist on the live t04 schema.
  const row = {
    id: `fathom-${recordingId}`,
    source: 'fathom' as const,
    call_date: callDate || null,
    call_title: detail.title,
    duration_min: detail.durationMin,
    closer_email: detail.ownerEmail,
    grain_url: detail.url,                  // legacy column name, holds any recording URL
    transcript_txt_url: detail.transcriptUrl,
    prospect_name: prospectName,
    ghl_contact_id: ghlContactId,
    booking_id: bookingId,
  };

  const { error } = await supabase
    .from('t04_call_recordings')
    .upsert(row, { onConflict: 'id' });
  if (error) {
    return NextResponse.json({ error: error.message, recordingId }, { status: 502 });
  }

  return NextResponse.json({
    ok: true,
    acted: true,
    recordingId,
    eventType,
    isCompletion,
    rowId: row.id,
  });
}
