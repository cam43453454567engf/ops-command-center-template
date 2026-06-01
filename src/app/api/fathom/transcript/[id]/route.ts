// Plain-text transcript proxy for a single Fathom recording.
//
// /api/sync/fathom writes this URL into t04_call_recordings.transcript_txt_url
// so the existing scoring pipeline (/api/scoring/calls) can fetch it the same
// way it fetches Grain transcripts. Returns text/plain.
//
// Why we need this: Fathom's external API returns transcripts as a structured
// array of { speaker, text, timestamp } objects, only when `include_transcript=true`
// is set on the list endpoint — and only for recordings whose transcript has
// finished generating. Scoring expects a URL it can fetch + read as text, so we
// flatten the array into "Speaker: line\n" plain text on demand here.
//
// Auth: routed under /api/fathom which is added to PUBLIC_PATHS in middleware
// (cron + scoring fetch this with no cookie). The endpoint itself doesn't
// expose anything not already in t04 — recording IDs aren't sensitive.

import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface TranscriptLine {
  speaker?: { display_name?: string; matched_calendar_invitee_email?: string | null };
  text?: string;
  timestamp?: string;
}

interface FathomMeetingResponse {
  recording_id?: number;
  title?: string;
  transcript?: TranscriptLine[] | null;
  default_summary?: { markdown_formatted?: string } | string | null;
}

const BASE = 'https://api.fathom.ai/external/v1';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const apiKey = process.env.FATHOM_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: 'FATHOM_API_KEY not configured' }, { status: 500 });
  }
  const recordingId = Number(id);
  if (!Number.isFinite(recordingId)) {
    return NextResponse.json({ error: 'invalid recording id' }, { status: 400 });
  }

  // The list endpoint is the canonical Fathom fetch. We page until we find
  // the matching recording_id. Most recordings will be on the first page so
  // this is fast — older ones may need a few pages.
  let cursor: string | null = null;
  for (let page = 0; page < 20; page++) {
    let url = `${BASE}/meetings?limit=50&include_transcript=true`;
    if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;
    const res = await fetch(url, { headers: { 'X-Api-Key': apiKey }, cache: 'no-store' });
    if (!res.ok) {
      return new NextResponse(`Fathom API HTTP ${res.status}`, { status: 502 });
    }
    const data = await res.json();
    const items: FathomMeetingResponse[] = data.items ?? [];
    const m = items.find(it => Number(it.recording_id) === recordingId);
    if (m) {
      const transcript = Array.isArray(m.transcript) ? m.transcript : [];
      if (transcript.length === 0) {
        // Transcript not yet generated. Return 404 so scoring skips this row
        // gracefully — it'll be picked up on the next scoring run.
        return new NextResponse('Transcript not yet ready', { status: 404 });
      }
      const text = transcript
        .map(line => {
          const name = line.speaker?.display_name?.trim() || 'Speaker';
          const ts = line.timestamp ? `(${line.timestamp})` : '';
          return `${name} ${ts}: ${(line.text ?? '').trim()}`;
        })
        .join('\n');
      return new NextResponse(text, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'private, max-age=300',
        },
      });
    }
    cursor = data.next_cursor ?? null;
    if (!cursor || items.length === 0) break;
  }

  return new NextResponse('Recording not found', { status: 404 });
}
