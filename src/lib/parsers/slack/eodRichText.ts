// Shared parser for the NEW emoji / rich_text EOD format.
//
// Pat 2026-05-26: switched the EOD bot away from the Tally form
// (section.fields[] arrays, header "New <Kind> EOD submission") to a
// compact emoji-headed format posted as a single rich_text block. Every
// value now lives in msg.text as grouped, pipe-delimited "Label: *value*"
// pairs:
//
//   :bar_chart: *Closer EOD* :small_blue_diamond: *Riley Chen*
//   :calendar: 2026-05-26
//
//   :telephone_receiver: *Activity*
//   Booked: *0* | Showed: *0* | No Shows: *0* | Cancelled: *0*
//   Slots: *8* | Capacity: :red_circle: *0/8 (0.0%)*
//   Show Rate: :red_circle: *0%* (0 showed / 0 booked)
//
//   :arrows_counterclockwise: *Follow Ups*
//   Calls: *0* | Showed: *0*
//   Rescheduled: *2* | Resch. Showed: *0*
//
//   :moneybag: *Results*
//   Offers: *0* | Deposits: *0* | Deals Closed: *1*
//   Cash: *$1,667* | Revenue: *$0*
//   Offer Rate: :red_circle: *0%* | Close Rate: :red_circle: *0%*
//
//   :speech_balloon: *Notes*
//   <freeform>
//
// IMPORTANT: the Closer variant ships a BLANK :calendar: line (no date).
// We fall back to the America/New_York calendar date of the Slack message
// timestamp, rolling back one day for submissions before 6am ET (late-night
// "for yesterday" EODs). Phone/DM setter variants DO include the date.

import type { SlackMessage } from './closerEod';

export type EodKind = 'closer' | 'phone-setter' | 'dm-setter';

/** Decode the handful of HTML entities Slack escapes in text bodies. */
function decodeSlack(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** Pull the full message text. The new format puts everything in msg.text;
 *  fall back to flattening rich_text block elements if msg.text is empty. */
export function richEodText(msg: SlackMessage): string {
  if (msg.text && msg.text.trim()) return msg.text;
  const parts: string[] = [];
  for (const b of msg.blocks ?? []) {
    if ((b as { type?: string }).type !== 'rich_text') continue;
    walkRich((b as { elements?: unknown[] }).elements, parts);
  }
  return parts.join('');
}

function walkRich(elements: unknown[] | undefined, out: string[]): void {
  for (const raw of elements ?? []) {
    const el = raw as { type?: string; text?: string; name?: string; elements?: unknown[] };
    if (el.type === 'rich_text_section' || el.type === 'rich_text_list') out.push('\n');
    if (typeof el.text === 'string') out.push(el.text);
    if (el.type === 'emoji' && el.name) out.push(`:${el.name}:`);
    if (Array.isArray(el.elements)) walkRich(el.elements, out);
  }
}

/** Detect whether this is a new-format EOD and which kind. The
 *  `:small_blue_diamond:` separator in the title line is unique to the new
 *  format — neither the Tally form nor the legacy bot used it. */
export function detectRichEodKind(msg: SlackMessage): EodKind | null {
  const t = richEodText(msg);
  if (!/:small_blue_diamond:/.test(t)) return null;
  if (/\*\s*Closer EOD\s*\*/i.test(t)) return 'closer';
  if (/\*\s*Phone Setter EOD\s*\*/i.test(t)) return 'phone-setter';
  if (/\*\s*DM Setter EOD\s*\*/i.test(t)) return 'dm-setter';
  return null;
}

/** Name from the title: "*<Kind> EOD* :small_blue_diamond: *<Name>*". */
export function richEodName(msg: SlackMessage): string {
  const t = richEodText(msg);
  const m = t.match(/:small_blue_diamond:\s*\*([^*]+)\*/);
  return m ? m[1].trim() : '';
}

/** Date — explicit `:calendar: YYYY-MM-DD` line if present, else derived
 *  from the message timestamp in America/New_York (closer variant ships a
 *  blank calendar line). */
export function richEodDate(msg: SlackMessage): string {
  const t = richEodText(msg);
  const m = t.match(/:calendar:\s*(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  return dateFromTsET(msg.ts);
}

function dateFromTsET(ts?: string): string {
  if (!ts) return '';
  const d = new Date(Number(ts) * 1000);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
  });
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(d)) parts[p.type] = p.value;
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour);
  let dt = new Date(Date.UTC(year, month - 1, day));
  // Submitted between midnight and 6am ET → this is yesterday's EOD.
  if (hour < 6) dt = new Date(dt.getTime() - 86400000);
  return dt.toISOString().slice(0, 10);
}

/** Tokenize the message into section → { label: value } maps. Section
 *  headers are emoji-prefixed single-bold-label lines (e.g.
 *  ":moneybag: *Results*"). Within a section, each line holds one or more
 *  "Label: *value*" pairs separated by " | ". Labels are lowercased; a
 *  leading emoji on the value (":red_circle: *0/8*") is stripped. */
export function richEodSections(msg: SlackMessage): Record<string, Record<string, string>> {
  const t = richEodText(msg);
  const sections: Record<string, Record<string, string>> = {};
  let current = '';
  for (const line of t.split('\n')) {
    const hdr = line.match(/^\s*:[a-z0-9_+\-]+:\s*\*([^*]+)\*\s*$/i);
    if (hdr) {
      current = hdr[1].trim().toLowerCase();
      sections[current] = sections[current] || {};
      continue;
    }
    if (!current) continue;
    for (const tok of line.split('|')) {
      const idx = tok.indexOf(':');
      if (idx < 0) continue;
      const label = tok.slice(0, idx).replace(/[*_`~]/g, '').trim().toLowerCase();
      const value = tok
        .slice(idx + 1)
        .trim()
        .replace(/^:[a-z0-9_+\-]+:\s*/i, '')
        .replace(/[*_`~]/g, '')
        .trim();
      if (label && !(label in sections[current])) sections[current][label] = value;
    }
  }
  return sections;
}

/** Freeform Notes body (closer / setter "what was good today" field). */
export function richEodNotes(msg: SlackMessage): string {
  const t = richEodText(msg);
  const m = t.match(/:speech_balloon:\s*\*[^*]*\*\s*\n([\s\S]*)$/i);
  if (!m) return '';
  let notes = m[1].trim();
  // Tally placeholder dashes used when the rep leaves it blank.
  if (notes === '-' || notes === '.' || notes === '—') notes = '';
  return decodeSlack(notes);
}

/** Lookup helper: first non-empty value across candidate labels in a
 *  section. Returns '' when nothing matches. */
export function pick(
  section: Record<string, string> | undefined,
  ...labels: string[]
): string {
  if (!section) return '';
  for (const l of labels) {
    const v = section[l.toLowerCase()];
    if (v != null && v !== '') return v;
  }
  return '';
}
