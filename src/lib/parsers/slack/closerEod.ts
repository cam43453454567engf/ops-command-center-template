// Slack → Closer / Sales Rep EOD message parser (Pillar 6)
//
// Pat 2026-05-21: handles TWO formats now —
//
//   1. LEGACY "New Closer EOD!" — single section block w/ mrkdwn body,
//      each field on its own line as "Label: *value*"
//   2. TALLY "New Sales Rep EOD submission" — Tally form posts a
//      multi-block message where the payload lives in `fields[]` arrays
//      inside section blocks. Each field is "*Label*\nValue" mrkdwn.
//
// Both flow into the same CloserEodData shape so downstream sync code
// doesn't have to know which format produced the row.
//
// Pat 2026-05-26: added a THIRD format — the compact emoji/rich_text
// "Closer EOD" bot post (see eodRichText.ts). Handled first, before the
// Tally/legacy paths.

import {
  detectRichEodKind,
  richEodName,
  richEodDate,
  richEodSections,
  richEodNotes,
  richEodText,
  pick,
} from './eodRichText';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface CloserEodData {
  date: string;               // YYYY-MM-DD
  closerName: string;
  callsBooked: number;
  callsShown: number;
  noShows: number;
  callsCancelled: number;
  offersGiven: number;
  deposits: number;
  dealsClosed: number;
  cashCollected: number;
  revenueGenerated: number;
  feedback: string;
  newCalls: number;
  followUpCalls: number;
  rawMessage: string;
  slackTs: string;
}

export interface SlackBlock {
  type: string;
  text?: { type: string; text: string };
  elements?: Array<{ type: string; text?: string; elements?: unknown[] }>;
  /** Tally section blocks put each KV pair into a fields[] array
   *  (rather than a single text body). Each item is mrkdwn shaped
   *  as "*Label*\nValue". Pat 2026-05-21. */
  fields?: Array<{ type: string; text: string }>;
}

export interface SlackMessage {
  text?: string;
  ts?: string;
  blocks?: SlackBlock[];
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const SKIP_PATTERNS = [
  'DM Setter EOD',
  'Phone Setter EOD',
  'Daily Performance Summary',
  'Reminder',
];

/** Format detection. The closer/sales-rep parser handles two flavors:
 *  legacy "New Closer EOD!" and Tally "New Sales Rep EOD submission".
 *  Setter formats (Phone / DM) are handled in their own parser files
 *  so we exclude them here. */
function isSalesRepOrCloserEodFlavor(msg: SlackMessage): boolean {
  const text = msg.text ?? '';
  // Check both the top-level text AND the first section block — Tally
  // sometimes puts the identifying line in the section, not the text.
  const headerText = msg.blocks?.find(b => b.type === 'section' && b.text?.text)?.text?.text ?? '';
  const combined = `${text}\n${headerText}`;
  // Must say "Closer EOD" or "Sales Rep EOD"…
  if (!/closer eod|sales rep eod/i.test(combined)) return false;
  // …but NOT phone-setter or DM-setter (those have their own parsers).
  if (/phone setter eod|dm setter eod/i.test(combined)) return false;
  return true;
}

/** Pull a labeled value out of a Tally fields[] array. Each field is
 *  mrkdwn shaped as "*Label*\nValue" — we match the label after the
 *  leading `*` so trailing punctuation in the label (e.g. " ($)" on
 *  "Cash Collected ($)") doesn't break the match. */
function extractFromFields(fields: Array<{ text: string }> | undefined, label: string): string | undefined {
  if (!fields) return undefined;
  const target = label.toLowerCase();
  for (const f of fields) {
    const raw = (f.text ?? '').trim();
    // Strip leading "*" / "**" and split on the first newline.
    const m = raw.match(/^\*+([^*\n]+)\*+\s*\n([\s\S]*)$/);
    if (!m) continue;
    const lbl = m[1].trim().toLowerCase();
    // Match if the field label STARTS WITH the requested label — lets
    // "Cash Collected" match "Cash Collected ($)" and
    // "Calls Booked" match "Calls Booked (For Today)".
    if (lbl === target || lbl.startsWith(target + ' ') || lbl.startsWith(target + '(')) {
      return m[2].trim();
    }
  }
  return undefined;
}

/** Probe ALL the standard Sales-Rep/Closer field labels Tally + legacy
 *  formats use. Tries the new Tally name first, falls back to the
 *  legacy name so old messages still parse. */
function fieldFromBlocks(
  fields: Array<{ text: string }> | undefined,
  text: string,
  candidates: string[],
): string | undefined {
  if (fields) {
    for (const label of candidates) {
      const v = extractFromFields(fields, label);
      if (v != null && v !== '') return v;
    }
  }
  // Fall back to old "Label: *value*" extraction from concatenated body.
  for (const label of candidates) {
    const v = extractField(text, label);
    if (v != null && v !== '') return v;
  }
  return undefined;
}

/** Parse "Apr 9, 2026" → "2026-04-09" */
function parseDate(raw: string): string {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/** Strip bold markers, dollar signs, commas → number. Returns 0 on failure. */
function parseNum(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[*$,]/g, '').trim();
  const n = Number(cleaned);
  return isNaN(n) ? 0 : n;
}

/**
 * Extract value from a "Label: *value*" line.
 * Handles both bold-wrapped values (*value*) and plain values.
 */
function extractField(text: string, label: string): string | undefined {
  // Escape special regex characters in label
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${escaped}:\\s*\\*?([^*\\n]+?)\\*?\\s*$`, 'm');
  const m = text.match(re);
  return m?.[1]?.trim();
}

/** Extract the full feedback field which may span multiple lines. */
function extractFeedback(text: string): string {
  const label =
    'What do you guys need feedback on or need help with? Give a summary of what went well today/and what we need to work on';
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${escaped}:\\s*\\*?([^*]+?)\\*?\\s*(?:\\n|$)`, 'm');
  const m = text.match(re);
  return m?.[1]?.trim() ?? '';
}

// ─── Parser ──────────────────────────────────────────────────────────────────

/**
 * Parse a Slack message into structured Closer/Sales-Rep EOD data.
 * Returns null if the message isn't an EOD or can't be parsed.
 *
 * Supports two formats:
 *   • Legacy "New Closer EOD!" — single section body, "Label: *value*"
 *   • Tally "New Sales Rep EOD submission" — fields[] arrays of "*Label*\nValue"
 */
export function parseCloserEod(msg: SlackMessage): CloserEodData | null {
  // ── New emoji/rich_text "Closer EOD" format (Pat 2026-05-26) ──────
  if (detectRichEodKind(msg) === 'closer') {
    const closerName = richEodName(msg);
    const date = richEodDate(msg);
    if (!closerName || !date) return null;
    const s = richEodSections(msg);
    const activity = s['activity'];
    const followUps = s['follow ups'];
    const results = s['results'];
    return {
      date,
      closerName,
      callsBooked: parseNum(pick(activity, 'Booked')),
      callsShown: parseNum(pick(activity, 'Showed')),
      noShows: parseNum(pick(activity, 'No Shows')),
      callsCancelled: parseNum(pick(activity, 'Cancelled', 'Cancels')),
      offersGiven: parseNum(pick(results, 'Offers')),
      deposits: parseNum(pick(results, 'Deposits')),
      dealsClosed: parseNum(pick(results, 'Deals Closed')),
      cashCollected: parseNum(pick(results, 'Cash')),
      revenueGenerated: parseNum(pick(results, 'Revenue')),
      feedback: richEodNotes(msg),
      // New format has no separate "New Calls" field; Follow Ups → Calls.
      newCalls: 0,
      followUpCalls: parseNum(pick(followUps, 'Calls')),
      rawMessage: richEodText(msg),
      slackTs: msg.ts ?? '',
    };
  }

  if (!isSalesRepOrCloserEodFlavor(msg)) return null;

  // Apply hard-skip patterns against any text we have on the message —
  // belt-and-suspenders since the flavor check already filters phone/DM.
  const fullText = msg.text ?? '';
  for (const pattern of SKIP_PATTERNS) {
    if (fullText.includes(pattern)) return null;
  }

  // Concatenate all section-block text bodies (legacy format puts the
  // payload here).
  let blockText = '';
  // Also collect all Tally fields[] arrays in one merged list.
  const allFields: Array<{ type: string; text: string }> = [];
  if (msg.blocks?.length) {
    for (const block of msg.blocks) {
      if (block.type === 'section') {
        if (block.text?.text) blockText += block.text.text + '\n';
        if (block.fields?.length) {
          for (const f of block.fields) allFields.push(f);
        }
      }
    }
  }
  const text = blockText || msg.text || '';

  // Date: Tally label is "Date filling out for"; legacy is "Date".
  const rawDate = fieldFromBlocks(allFields, text, ['Date filling out for', 'Date']);
  const closerName = fieldFromBlocks(allFields, text, ['Sales Rep', 'Closer']);
  if (!rawDate || !closerName) return null;

  const date = parseDate(rawDate);

  return {
    date,
    closerName,
    // "Calls Booked (For Today)" → "Calls Booked"
    callsBooked: parseNum(fieldFromBlocks(allFields, text, ['Calls Booked (For Today)', 'New Calls Booked', 'Calls Booked'])),
    // Tally renamed "Calls Shown" → "Shows"
    callsShown: parseNum(fieldFromBlocks(allFields, text, ['Shows', 'New Calls Shown', 'Calls Shown'])),
    noShows: parseNum(fieldFromBlocks(allFields, text, ['No Shows'])),
    // Tally renamed "Calls Cancelled" → "Cancels"
    callsCancelled: parseNum(fieldFromBlocks(allFields, text, ['Cancels', 'Calls Cancelled'])),
    offersGiven: parseNum(fieldFromBlocks(allFields, text, ['Offers Given'])),
    deposits: parseNum(fieldFromBlocks(allFields, text, ['Deposits'])),
    dealsClosed: parseNum(fieldFromBlocks(allFields, text, ['Deals Closed'])),
    // Tally tagged the symbol on: "Cash Collected ($)" → still matches "Cash Collected"
    cashCollected: parseNum(fieldFromBlocks(allFields, text, ['Cash Collected'])),
    // Tally renamed "Revenue Generated" → "CONTRACTED Revenue Generated ($)"
    revenueGenerated: parseNum(fieldFromBlocks(allFields, text, ['CONTRACTED Revenue Generated', 'Revenue Generated'])),
    // Tally form doesn't ship a freeform feedback field anymore. Legacy
    // messages still have it; new ones return ''.
    feedback: extractFeedback(text),
    newCalls: parseNum(fieldFromBlocks(allFields, text, ['New Calls'])),
    followUpCalls: parseNum(fieldFromBlocks(allFields, text, ['Follow Up Calls'])),
    // Preserve the actual sent body so we can re-parse later if labels change.
    rawMessage: text || (allFields.length > 0 ? allFields.map(f => f.text).join('\n\n') : ''),
    slackTs: msg.ts ?? '',
  };
}
