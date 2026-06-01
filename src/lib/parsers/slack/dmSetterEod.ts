// Slack → DM Setter EOD message parser (Pillar 6 extension)
//
// Parses structured "New DM Setter EOD!" messages posted to #sales-rep-eods
// by the EOD bot. Pat 2026-05-01: Jesse Park's IG DM activity
// uses this distinct format — the existing closerEod parser SKIPS these
// rows, so before this parser they didn't make it into t05_eod_reports
// and the DM setter was always showing 0/0/0 in the leaderboard.
//
// Example message body:
//   New DM Setter EOD!
//   Date: May 1, 2026
//   Sales Rep: Jesse Park
//   DMs Sent: 10
//   Appointments Set: 0
//   Follow Ups: 23
//   Conversations: 10
//   Quality Conversations: 10
//   Feedback: ...

import type { SlackMessage } from './closerEod';
import {
  detectRichEodKind,
  richEodName,
  richEodDate,
  richEodSections,
  richEodNotes,
  richEodText,
} from './eodRichText';

export interface DmSetterEodData {
  date: string;                  // YYYY-MM-DD
  setterName: string;
  dmsSent: number;
  appointmentsSet: number;       // → calls_booked in t05
  followUps: number;
  conversations: number;
  qualityConversations: number;
  feedback: string;
  rawMessage: string;
  slackTs: string;
}

/** Parse "May 1, 2026" → "2026-05-01" */
function parseDate(raw: string): string {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function parseNum(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[*$,]/g, '').trim();
  const n = Number(cleaned);
  return isNaN(n) ? 0 : n;
}

function extractField(text: string, label: string): string | undefined {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${escaped}:\\s*\\*?([^*\\n]+?)\\*?\\s*$`, 'm');
  const m = text.match(re);
  return m?.[1]?.trim();
}

/** Tally-aware field lookup. Pat 2026-05-21 — Tally forms post
 *  fields in `section.fields[]` arrays shaped as "*Label*\nValue".
 *  Walks every field across every block, normalises the label, and
 *  returns the first match. */
function extractTallyField(msg: SlackMessage, label: string): string | undefined {
  const target = label.toLowerCase();
  for (const block of msg.blocks ?? []) {
    if (block.type !== 'section' || !block.fields) continue;
    for (const f of block.fields) {
      const raw = (f.text ?? '').trim();
      const m = raw.match(/^\*+([^*\n]+)\*+\s*\n([\s\S]*)$/);
      if (!m) continue;
      const lbl = m[1].trim().toLowerCase();
      // Allow trailing parenthetical / symbol like "Cash Collected $".
      if (lbl === target || lbl.startsWith(target + ' ') || lbl.startsWith(target + '(')) {
        return m[2].trim();
      }
    }
  }
  return undefined;
}

/** Try the Tally fields[] shape first, then fall back to the legacy
 *  "Label: value" text extraction. */
function fieldFromMsg(msg: SlackMessage, text: string, labels: string[]): string | undefined {
  for (const label of labels) {
    const v = extractTallyField(msg, label);
    if (v != null && v !== '') return v;
  }
  for (const label of labels) {
    const v = extractField(text, label);
    if (v != null && v !== '') return v;
  }
  return undefined;
}

function extractFeedback(text: string): string {
  // Feedback may span multiple lines until end of message.
  const m = text.match(/Feedback:\s*([\s\S]*?)$/);
  return m?.[1]?.trim() ?? '';
}

/**
 * Pull plain text from a Slack message, preferring `blocks[].text.text`
 * over `msg.text` because the latter is just the truncated preview
 * (e.g. "New DM Setter EOD! — Jesse Park") and doesn't contain the
 * field labels we need to parse.
 */
function getMessageText(msg: SlackMessage): string {
  let blockText = '';
  if (msg.blocks) {
    for (const block of msg.blocks) {
      if (block.type === 'section' && block.text?.text) {
        blockText += block.text.text + '\n';
      }
    }
  }
  if (blockText.trim()) return blockText;
  return msg.text ?? '';
}

/**
 * Parse a Slack message and return a DmSetterEodData object — or null if
 * the message isn't a DM Setter EOD report.
 */
export function parseDmSetterEod(msg: SlackMessage): DmSetterEodData | null {
  // ── New emoji/rich_text "DM Setter EOD" format (Pat 2026-05-26) ────
  // Jesse Park hadn't posted in the new format as of the rollout, so the
  // exact section layout is unconfirmed. We merge all sections and probe by
  // label across the whole message to stay layout-agnostic.
  if (detectRichEodKind(msg) === 'dm-setter') {
    const setterName = richEodName(msg);
    const date = richEodDate(msg);
    if (!setterName || !date) return null;
    const sections = richEodSections(msg);
    const flat: Record<string, string> = {};
    for (const sec of Object.values(sections)) {
      for (const [k, v] of Object.entries(sec)) {
        if (!(k in flat)) flat[k] = v;
      }
    }
    const grab = (...labels: string[]): string => {
      for (const l of labels) {
        const v = flat[l.toLowerCase()];
        if (v != null && v !== '') return v;
      }
      return '';
    };
    return {
      date,
      setterName,
      dmsSent: parseNum(grab('DMs Sent')),
      appointmentsSet: parseNum(grab('Bookings', 'Appointments Set', 'Set', 'Bookings (Appointments Set)')),
      followUps: parseNum(grab('Follow Ups')),
      conversations: parseNum(grab('Conversations')),
      qualityConversations: parseNum(grab('Quality Convos', 'Quality Conversations')),
      feedback: richEodNotes(msg),
      rawMessage: richEodText(msg),
      slackTs: msg.ts ?? '',
    };
  }

  const text = getMessageText(msg);

  // Header detection — distinguishes from closer EOD + other bot posts.
  // Tally header is in the first section as
  // ":speech_balloon: *New DM Setter EOD*"; legacy header is in msg.text.
  // Check both surfaces.
  const headerSurface = `${msg.text ?? ''}\n${text}`;
  if (!/dm setter eod/i.test(headerSurface)) return null;

  const dateRaw = fieldFromMsg(msg, text, ['Date filling out for', 'Date']);
  const setterName = fieldFromMsg(msg, text, ['Sales Rep', 'Setter Name']);
  if (!dateRaw || !setterName) return null;

  return {
    date: parseDate(dateRaw),
    setterName,
    // Tally adds "Bookings (Appointments Set)" — match via the "Appointments Set"
    // root or the Tally alias.
    dmsSent: parseNum(fieldFromMsg(msg, text, ['DMs Sent'])),
    appointmentsSet: parseNum(fieldFromMsg(msg, text, ['Bookings (Appointments Set)', 'Appointments Set', 'Bookings'])),
    followUps: parseNum(fieldFromMsg(msg, text, ['Follow Ups'])),
    conversations: parseNum(fieldFromMsg(msg, text, ['Conversations'])),
    qualityConversations: parseNum(fieldFromMsg(msg, text, ['Quality Conversations'])),
    feedback: extractFeedback(text),
    rawMessage: text,
    slackTs: msg.ts ?? '',
  };
}
