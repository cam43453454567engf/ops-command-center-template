// Fathom → call recording + transcript mapper (Pillar 5)
//
// Fathom is the primary call recording source as of 2026-05 — Pat is
// migrating the team from Grain to Fathom. During the transition both feeds
// flow into t04_call_recordings, distinguished by the `source` column.
//
// API base: https://api.fathom.ai/external/v1
// Auth:     X-Api-Key header (workspace token). Owner of the token must have
//           access to the meetings (workspace-shared meetings or own).

import 'server-only';

export interface FathomMeeting {
  id: string;            // recording_id stringified
  title: string;
  url: string;           // fathom.video/calls/XXX
  createdAt: string;
  scheduledStart: string;
  scheduledEnd: string;
  recordingId: number;
  /** Owner / host email. Used to filter to closer-only calls. */
  ownerEmail: string | null;
  /** Attendee emails (may be empty if Fathom doesn't expose them) */
  attendeeEmails: string[];
  /** Meeting type inferred from title/attendees */
  callType: 'sales' | 'setter' | 'internal' | 'unknown';
}

export interface FathomMeetingDetail extends FathomMeeting {
  /** Direct URL to plaintext transcript (fetched with X-Api-Key auth) */
  transcriptUrl: string | null;
  /** AI-generated meeting summary text */
  summary: string | null;
  /** Action items array (joined to a single bullet list for storage) */
  actionItems: string | null;
  /** Total duration in minutes (rounded). */
  durationMin: number | null;
}

export interface FathomEnrichment {
  recordingUrl: string;
  recordingId: string;
  callTitle: string;
  callDate: string;
  callType: 'sales' | 'setter' | 'internal' | 'unknown';
  ownerEmail: string | null;
  durationMin: number | null;
  summary: string | null;
  transcriptUrl: string | null;
}

const BASE = 'https://api.fathom.ai/external/v1';

// Keywords that indicate internal/team meetings (not sales calls)
const INTERNAL_KEYWORDS = [
  'team meeting', 'weekly sync', 'all team', 'standup', 'stand-up',
  'coaching', '1-1', 'q&a', 'mastermind', 'content synch', 'content sync',
  'strategy', 'team all team', 'entire team', 'onboarding call with',
  'call center',
];

// Keywords indicating a sales/closer call
const SALES_KEYWORDS = [
  'agency gameplan', 'agency scaling', 'agency systems', 'agency launch',
  'ai marketing', 'ai-roi audit', 'ai integration',
  'demo', 'discovery', 'strategy call', 'intro call',
];

// Keywords indicating a setter call
const SETTER_KEYWORDS = [
  'setter', 'qualification', 'pre-qual', 'screen',
];

function inferCallType(title: string): FathomMeeting['callType'] {
  const lower = title.toLowerCase();
  if (INTERNAL_KEYWORDS.some(k => lower.includes(k))) return 'internal';
  if (SETTER_KEYWORDS.some(k => lower.includes(k))) return 'setter';
  if (SALES_KEYWORDS.some(k => lower.includes(k))) return 'sales';
  return 'unknown';
}

interface FathomAPIItem {
  title: string;
  meeting_title?: string;
  url: string;
  created_at: string;
  scheduled_start_time?: string;
  scheduled_end_time?: string;
  recording_id: number;
  /** Field name in current Fathom API (verified 2026-05-08 against live response). */
  calendar_invitees?: Array<{ name?: string; email?: string; is_external?: boolean }>;
  /** Legacy / alternate name — kept for older payloads. */
  attendees?: Array<{ name?: string; email?: string; is_external?: boolean }>;
  /** Workspace owner / host who recorded the meeting. */
  recorded_by?: { name?: string; email?: string; team?: string };
  /** Some payloads use `host` instead of `recorded_by`. */
  host?: { name?: string; email?: string };
  /** Total recording duration. Field name varies across Fathom API versions. */
  duration_seconds?: number;
  recording_start_time?: string;
  recording_end_time?: string;
  /** Optional summary returned on the list endpoint. */
  summary?: string;
  default_summary?: string;
  /** Transcript download URL — sometimes returned on list, sometimes only detail. */
  transcript_url?: string;
  /** Some endpoints embed the transcript inline as plain text. */
  transcript?: string;
  action_items?: string[] | string | null;
  share_url?: string;
}

/**
 * Fetch all Fathom meetings (paginated via cursor). Returns FathomMeeting[].
 *
 * Pat 2026-05-08: defaults to include_transcript / include_summary /
 * include_action_items so the sync gets transcripts inline without a
 * second round-trip per recording. Without these flags, every recent
 * recording came back with transcript/default_summary/action_items=null
 * and scoring/calls had nothing to score.
 */
export async function fetchFathomMeetings(
  token: string,
  lookbackDays = 90,
  maxPages = 10
): Promise<FathomMeetingDetail[]> {
  const all: FathomMeetingDetail[] = [];
  const since = new Date(Date.now() - lookbackDays * 86400000).toISOString();
  let cursor: string | null = null;

  for (let page = 0; page < maxPages; page++) {
    let url = `${BASE}/meetings?created_after=${encodeURIComponent(since)}` +
      `&include_transcript=true&include_summary=true&include_action_items=true`;
    if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;

    const res = await fetch(url, {
      headers: { 'X-Api-Key': token },
      cache: 'no-store',
    });

    if (!res.ok) {
      console.error(`[fathom] meetings HTTP ${res.status}`);
      break;
    }

    const data = await res.json();
    const items: FathomAPIItem[] = data.items ?? [];

    for (const m of items) {
      all.push(itemToDetail(m));
    }

    cursor = data.next_cursor ?? null;
    if (!cursor || items.length === 0) break;
  }

  return all;
}

/**
 * Map a single Fathom API list-item into FathomMeetingDetail. Used by both
 * the bulk list and the per-recording detail fetch so the field-extraction
 * logic stays in one place.
 */
function itemToDetail(m: FathomAPIItem): FathomMeetingDetail {
  const owner = (m.recorded_by ?? m.host)?.email?.toLowerCase().trim() ?? null;
  const invitees = m.calendar_invitees ?? m.attendees ?? [];

  // Duration: prefer explicit duration_seconds; fall back to (end - start).
  const start = m.recording_start_time ?? m.scheduled_start_time;
  const end = m.recording_end_time ?? m.scheduled_end_time;
  let durationMin: number | null = null;
  if (m.duration_seconds != null) {
    durationMin = Math.round(m.duration_seconds / 60);
  } else if (start && end) {
    durationMin = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000);
  }

  // Summary: include_summary=true returns { template_name, markdown_formatted }.
  // Older payloads may return a plain string. Coerce to plain markdown.
  let summary: string | null = null;
  const ds = m.default_summary as unknown;
  if (typeof ds === 'string') summary = ds;
  else if (ds && typeof ds === 'object' && 'markdown_formatted' in ds) {
    summary = (ds as { markdown_formatted?: string }).markdown_formatted ?? null;
  } else if (m.summary) {
    summary = typeof m.summary === 'string' ? m.summary : null;
  }

  // Action items: include_action_items=true returns array of {description, …}.
  // Coerce to bullet-list plain text.
  let actionItems: string | null = null;
  if (Array.isArray(m.action_items) && m.action_items.length > 0) {
    actionItems = m.action_items
      .map(a => typeof a === 'string' ? a : (a as { text?: string; description?: string }).text ?? (a as { text?: string; description?: string }).description ?? '')
      .filter(Boolean)
      .map(line => `- ${line}`)
      .join('\n');
  } else if (typeof m.action_items === 'string' && m.action_items.length > 0) {
    actionItems = m.action_items;
  }

  return {
    id: String(m.recording_id),
    title: m.title || m.meeting_title || '',
    url: m.url,
    createdAt: m.created_at,
    scheduledStart: m.scheduled_start_time ?? m.recording_start_time ?? '',
    scheduledEnd: m.scheduled_end_time ?? m.recording_end_time ?? '',
    recordingId: m.recording_id,
    ownerEmail: owner,
    attendeeEmails: invitees
      .map(a => a.email?.toLowerCase().trim())
      .filter((e): e is string => !!e),
    callType: inferCallType(m.title || m.meeting_title || ''),
    transcriptUrl: null, // proxy URL is constructed by the sync route from recordingId
    summary,
    actionItems,
    durationMin,
  };
}

/**
 * Fetch transcript + summary + duration for a single meeting. The list
 * endpoint sometimes returns these inline and sometimes doesn't (varies by
 * Fathom API version) — when missing we hit the per-meeting detail endpoint.
 *
 * Defensive against field-shape drift: tries multiple plausible response
 * shapes and falls back to nulls when something's missing rather than throwing.
 */
export async function fetchFathomMeetingDetail(
  token: string,
  recordingId: string | number,
): Promise<FathomMeetingDetail> {
  const empty: FathomMeetingDetail = {
    id: String(recordingId),
    title: '',
    url: '',
    createdAt: '',
    scheduledStart: '',
    scheduledEnd: '',
    recordingId: Number(recordingId),
    ownerEmail: null,
    attendeeEmails: [],
    callType: 'unknown',
    transcriptUrl: null,
    summary: null,
    actionItems: null,
    durationMin: null,
  };

  // Fathom's per-meeting GET endpoint isn't documented; the list endpoint
  // is the canonical fetch. Hit list with the same include flags as
  // fetchFathomMeetings so the same field-extraction logic applies.
  let cursor: string | null = null;
  for (let page = 0; page < 8; page++) {
    let url = `${BASE}/meetings?limit=50` +
      `&include_transcript=true&include_summary=true&include_action_items=true`;
    if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;
    const res = await fetch(url, {
      headers: { 'X-Api-Key': token },
      cache: 'no-store',
    });
    if (!res.ok) {
      console.error(`[fathom] meeting detail list HTTP ${res.status} for ${recordingId}`);
      return empty;
    }
    const data = await res.json();
    const items: FathomAPIItem[] = data.items ?? [];
    const m = items.find(it => Number(it.recording_id) === Number(recordingId));
    if (m) return itemToDetail(m);
    cursor = data.next_cursor ?? null;
    if (!cursor || items.length === 0) break;
  }

  return empty;
}

/**
 * Build a per-email enrichment map from Fathom meetings.
 * Matches attendee emails to GHL lead emails.
 * Only includes sales + setter + unknown calls (excludes internal meetings).
 */
export function buildFathomEnrichmentByEmail(
  meetings: FathomMeetingDetail[]
): Map<string, FathomEnrichment> {
  const map = new Map<string, FathomEnrichment>();

  // Filter out internal meetings — we only care about sales/setter calls
  const relevant = meetings.filter(m => m.callType !== 'internal');

  for (const m of relevant) {
    for (const email of m.attendeeEmails) {
      // Keep the most recent call per email
      const existing = map.get(email);
      if (existing && m.createdAt < existing.callDate) continue;

      map.set(email, {
        recordingUrl: m.url,
        recordingId: String(m.recordingId),
        callTitle: m.title,
        callDate: m.createdAt.slice(0, 10),
        callType: m.callType,
        ownerEmail: m.ownerEmail,
        durationMin: m.durationMin,
        summary: m.summary,
        transcriptUrl: m.transcriptUrl,
      });
    }
  }

  return map;
}

/**
 * Fetch the plain-text transcript for a single Fathom recording by ID.
 *
 * Mirrors what /api/fathom/transcript/[id]/route.ts does, but server-side
 * so scoring jobs can call it directly without an HTTP round-trip. Returns
 * null when the transcript isn't ready (Fathom processes async) or the
 * recording isn't accessible to the token's workspace.
 *
 * Pat 2026-05-18: needed for the why-bought scorer to handle Fathom
 * deals — used to be Grain-only.
 */
export async function fetchFathomTranscriptByRecordingId(
  token: string,
  recordingId: string | number,
): Promise<string | null> {
  const targetId = Number(recordingId);
  if (!Number.isFinite(targetId)) return null;

  let cursor: string | null = null;
  for (let page = 0; page < 20; page++) {
    let url = `${BASE}/meetings?limit=50&include_transcript=true`;
    if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;
    const res = await fetch(url, {
      headers: { 'X-Api-Key': token },
      cache: 'no-store',
    });
    if (!res.ok) {
      console.error(`[fathom] transcript fetch HTTP ${res.status} for ${recordingId}`);
      return null;
    }
    const data = await res.json();
    const items: Array<{
      recording_id?: number;
      transcript?: Array<{
        speaker?: { display_name?: string };
        text?: string;
        timestamp?: string;
      }> | null;
    }> = data.items ?? [];
    const m = items.find(it => Number(it.recording_id) === targetId);
    if (m) {
      const lines = Array.isArray(m.transcript) ? m.transcript : [];
      if (lines.length === 0) return null;
      return lines
        .map(line => {
          const name = line.speaker?.display_name?.trim() || 'Speaker';
          const ts = line.timestamp ? `(${line.timestamp})` : '';
          return `${name} ${ts}: ${(line.text ?? '').trim()}`;
        })
        .join('\n');
    }
    cursor = data.next_cursor ?? null;
    if (!cursor || items.length === 0) break;
  }
  return null;
}

/**
 * Extract the prospect name from a Fathom title. Mirrors the same logic the
 * Grain mapper uses — common patterns:
 *   "[Prospect] - AI ROI Audit w/ Closer"
 *   "[Prospect] x [Closer]"
 *   "[Prospect] & [Closer]"
 *   "Strategy Call: [Prospect]"
 */
export function extractProspectNameFromFathom(
  title: string,
  ownerEmail: string | null,
): string | null {
  if (!title) return null;
  let t = title.trim();

  // Strip product/program prefix so "AI Integration™ - Eleonora & Casey Morgan"
  // doesn't lose Eleonora to the prefix-takes-everything dashMatch path below.
  // Pat 2026-05-08: this was returning "AI Integration™" for many recordings.
  // Drop the \b after the prefix — it doesn't fire after non-word chars like
  // "™", which left "™ - Eleonora & Casey Morgan" unstripped and the splitter
  // returning "™" as the prospect. Replace with a permissive trailing match.
  const PREFIX_RE = /^(ai integration™?|ai\s*integration|ai-?roi\s*audit|roi\s*audit\s*call(?:\s*fix)?|strategy\s*call|discovery|intro\s*call|demo|sales\s*call|agency\s*systems?|license\s*and\s*scale|license\s*&\s*scale|launch\s*and\s*land|launch\s*&\s*land|setter\s*call)\s*[™:\-–—]+\s*/i;
  t = t.replace(PREFIX_RE, '').trim();

  // Closer name parts from the owner email's local part:
  //   riley.chen@…  →  ['riley', 'chen']
  //   casey@…          →  ['casey']
  const ownerParts = (ownerEmail?.split('@')[0]?.toLowerCase() ?? '')
    .split(/[._-]+/)
    .filter(p => p.length >= 3);

  function isCloserSide(s: string): boolean {
    const lower = s.toLowerCase();
    return ownerParts.some(p => lower.includes(p));
  }

  // Split on "&", "x", "and", "|" — accept any of them. Capture left/right.
  // ` x ` requires spaces so it doesn't match Latin x in mid-word.
  const SPLIT_RE = /^(.+?)\s+(?:&|and|x|\|)\s+(.+)$/i;
  const split = t.match(SPLIT_RE);
  if (split) {
    const left = split[1].trim().replace(/\s*-\s*.+$/, '').trim();
    const right = split[2].trim().replace(/\s*-\s*.+$/, '').trim();
    // If left looks like the closer, prospect is on the right.
    if (isCloserSide(left) && !isCloserSide(right)) return right;
    // If right looks like the closer (most common: "Prospect and Closer"),
    // prospect is on the left.
    if (isCloserSide(right) && !isCloserSide(left)) return left;
    // Both/neither identifiable — default to the side that doesn't look
    // like the closer; if both look alike, prefer the left (heuristic
    // for "Prospect and Closer" being the dominant Fathom convention).
    if (!isCloserSide(left)) return left;
    if (!isCloserSide(right)) return right;
    return left;
  }

  // "[Prospect] - call type" — only after the prefix-strip + split fall
  // through, so we don't eat a product-prefix as the prospect name.
  const dashMatch = t.match(/^([^-]+?)\s*-\s*.+$/);
  if (dashMatch) {
    const candidate = dashMatch[1].trim();
    if (candidate && !isCloserSide(candidate)) return candidate;
  }

  // Last resort: the entire (prefix-stripped) title.
  return t || null;
}
