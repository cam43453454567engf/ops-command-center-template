// Slack → Phone Setter EOD message parser
//
// Parses "New Phone Setter EOD!" messages from #sales-rep-eods. Drops
// into t22_phone_setter_eod_reports (NOT t05 — the closer-EOD shape
// can't hold dials / connections / triage splits / low-ticket numbers).
//
// Example message body:
//   New Phone Setter EOD!
//   Date: May 13, 2026
//   Sales Rep: Jay Gicquel
//   Dials: 187
//   Connections: 15
//   Appointments Set: 2
//   Sets Showed: 1
//   Conversations: 7
//   Quality Conversations: 5
//   Appointments Triaged: 0
//   Offers Given On Low Ticket: 0
//   Triaged Showed: 0
//   Deals Closed (High Ticket): 0
//   Deals Closed (Low Ticket): 0
//   Talk Time: 48m
//   Cash Collected Sets: 0
//   Revenue Generated Sets: 0
//   Cash Collected Triages: 0
//   Revenue Generated Triages: 0
//   Low Ticket Cash Collected: 0
//   Low Ticket Revenue Generated: 0
//   Feedback: ...
//   Triages Booked: 0
//   Triages DQ'd: 0

import type { SlackMessage } from './closerEod';
import {
  detectRichEodKind,
  richEodName,
  richEodDate,
  richEodSections,
  richEodNotes,
  richEodText,
  pick,
} from './eodRichText';

export interface PhoneSetterEodData {
  date: string;                          // YYYY-MM-DD
  setterName: string;

  dials: number;
  connections: number;
  conversations: number;
  qualityConversations: number;
  talkTimeMinutes: number;

  appointmentsSet: number;
  setsShowed: number;

  appointmentsTriaged: number;
  triagedShowed: number;
  triagesBooked: number;
  triagesDqd: number;
  offersGivenLowTicket: number;

  dealsClosedHt: number;
  dealsClosedLt: number;

  cashCollectedSets: number;
  revenueGeneratedSets: number;
  cashCollectedTriages: number;
  revenueGeneratedTriages: number;
  lowTicketCashCollected: number;
  lowTicketRevenueGenerated: number;

  feedback: string;
  rawMessage: string;
  slackTs: string;
}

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
  // Strip $ and , then parse
  const n = Number(raw.replace(/[$,\s]/g, ''));
  return isNaN(n) ? 0 : n;
}

/** "48m" / "1h 12m" / "1h 39min" / "1hr 30 min" / "72" → minutes.
 *  Pat 2026-05-26: the new bot emits "1h 39min" and bare "24", so we
 *  scan for hour + minute tokens independently rather than anchoring. */
function parseTalkTime(raw: string | undefined): number {
  if (!raw) return 0;
  const v = raw.trim().toLowerCase();
  let total = 0;
  let matched = false;
  const h = v.match(/(\d+)\s*(?:h|hr|hour)/);
  if (h) {
    total += Number(h[1]) * 60;
    matched = true;
  }
  const m = v.match(/(\d+)\s*(?:m|min)/);
  if (m) {
    total += Number(m[1]);
    matched = true;
  }
  if (matched) return total;
  // bare number → assume minutes
  const n = Number(v.replace(/[^0-9.]/g, ''));
  return isNaN(n) ? 0 : n;
}

/** Pull "Label: value" or "*Label*\nValue" pairs from a Slack EOD.
 *  Handles both shapes:
 *    1. Legacy bot text:   "Label: *value*" per line in a section body
 *    2. Tally form:        section.fields[] with "*Label*\nValue" mrkdwn
 *
 *  Pat 2026-05-21: Tally form replaced the legacy bot; field names
 *  changed too (e.g. "Cash Collected (Sets) $" instead of "Cash
 *  Collected Sets"). The lookup keys are stripped + lowercased so
 *  callers can match against the simplified label. */
function fieldsFrom(
  text: string,
  blocks: SlackMessage['blocks'] = [],
): Record<string, string> {
  const out: Record<string, string> = {};

  // Normalise a Tally field label: lowercase, strip bold/symbols,
  // collapse whitespace. Also strip suffixes like "($)", "(For Today)"
  // and "(Sets) $" so the caller can use simple keys.
  function norm(label: string): string {
    return label
      .replace(/[*_`~]/g, '')
      .replace(/\(.*?\)/g, ' ') // strip "(...)" suffixes/segments
      .replace(/\$/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  // 1. Legacy "Label: value" lines.
  for (const line of text.split('\n')) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const label = norm(line.slice(0, idx));
    const value = line.slice(idx + 1).replace(/[*_`~]/g, '').trim();
    if (label && !(label in out)) out[label] = value;
  }

  // 2. Tally fields[] arrays. Each is "*Label*\nValue".
  for (const block of blocks ?? []) {
    if (block.type !== 'section' || !block.fields) continue;
    for (const f of block.fields) {
      const raw = (f.text ?? '').trim();
      const m = raw.match(/^\*+([^*\n]+)\*+\s*\n([\s\S]*)$/);
      if (!m) continue;
      const label = norm(m[1]);
      const value = m[2].replace(/[*_`~]/g, '').trim();
      if (label && !(label in out)) out[label] = value;
    }
  }

  return out;
}

export function parsePhoneSetterEod(msg: SlackMessage): PhoneSetterEodData | null {
  // ── New emoji/rich_text "Phone Setter EOD" format (Pat 2026-05-26) ──
  if (detectRichEodKind(msg) === 'phone-setter') {
    const setterName = richEodName(msg);
    const date = richEodDate(msg);
    if (!setterName || !date) return null;
    const s = richEodSections(msg);
    const activity = s['activity'];
    const appts = s['appointments'];
    const results = s['results'];
    return {
      date,
      setterName,
      dials: parseNum(pick(activity, 'Dials')),
      connections: parseNum(pick(activity, 'Connects', 'Connections')),
      conversations: parseNum(pick(activity, 'Conversations')),
      qualityConversations: parseNum(pick(activity, 'Quality Convos', 'Quality Conversations')),
      talkTimeMinutes: parseTalkTime(pick(activity, 'Talk Time')),

      appointmentsSet: parseNum(pick(appts, 'Set', 'Appointments Set')),
      setsShowed: parseNum(pick(appts, 'Showed', 'Sets Showed')),
      appointmentsTriaged: parseNum(pick(appts, 'Triaged', 'Appointments Triaged')),
      triagedShowed: parseNum(pick(appts, 'Tri. Showed', 'Triaged Showed')),
      triagesBooked: parseNum(pick(appts, 'Triages Booked')),
      triagesDqd: parseNum(pick(appts, "DQ'd", "Triages DQ'd", 'DQd')),
      offersGivenLowTicket: parseNum(pick(results, 'Offers (LT)', 'Offers Given On Low Ticket')),

      dealsClosedHt: parseNum(pick(results, 'Deals (HT)', 'Deals Closed High Ticket')),
      dealsClosedLt: parseNum(pick(results, 'Deals (LT)', 'Deals Closed Low Ticket')),

      cashCollectedSets: parseNum(pick(results, 'Cash (Sets)')),
      revenueGeneratedSets: parseNum(pick(results, 'Rev (Sets)')),
      cashCollectedTriages: parseNum(pick(results, 'Cash (Triages)')),
      revenueGeneratedTriages: parseNum(pick(results, 'Rev (Triages)')),
      lowTicketCashCollected: parseNum(pick(results, 'Cash (LT)')),
      lowTicketRevenueGenerated: parseNum(pick(results, 'Rev (LT)')),

      feedback: richEodNotes(msg),
      rawMessage: richEodText(msg),
      slackTs: msg.ts || '',
    };
  }

  // Pull text from either top-level text or section block mrkdwn
  const blockText =
    (msg.blocks ?? [])
      .map(b => (b?.type === 'section' && b.text?.text) || '')
      .filter(Boolean)
      .join('\n') || msg.text || '';
  // Gate: header line says "New Phone Setter EOD" — both legacy
  // ("New Phone Setter EOD! — Marco") and Tally ("New Phone Setter EOD
  // submission" + section ":telephone_receiver: *New Phone Setter EOD*…")
  // include this substring.
  if (!/new phone setter eod/i.test(`${msg.text ?? ''}\n${blockText}`)) return null;

  // Pass both the merged section text AND the original blocks so the
  // helper can scrape fields[] arrays from Tally messages.
  const f = fieldsFrom(blockText, msg.blocks);
  if (!f['sales rep'] && !f['date']) return null;

  // Label keys are normalised (lowercased, parens stripped, $/symbols
  // removed). So "Cash Collected (Sets) $" becomes "cash collected sets".
  return {
    date: parseDate(f['date'] ?? ''),
    setterName: f['sales rep'] ?? '',

    dials:                parseNum(f['dials']),
    connections:          parseNum(f['connections']),
    conversations:        parseNum(f['conversations']),
    qualityConversations: parseNum(f['quality conversations']),
    talkTimeMinutes:      parseTalkTime(f['talk time']),

    appointmentsSet: parseNum(f['appointments set']),
    // Tally posts "Sets Showed" but legacy bot used "Sets Showed" too —
    // keep as-is. "Triaged Showed" (legacy "Triages Showed") handled below.
    setsShowed:      parseNum(f['sets showed']),

    appointmentsTriaged:    parseNum(f['appointments triaged']),
    triagedShowed:          parseNum(f['triaged showed'] ?? f['triages showed']),
    triagesBooked:          parseNum(f['triages booked']),
    triagesDqd:             parseNum(f["triages dq'd"] ?? f['triages dqd']),
    offersGivenLowTicket:   parseNum(f['offers given on low ticket']),

    // After parens are stripped these collapse to "deals closed high
    // ticket" / "deals closed low ticket".
    dealsClosedHt: parseNum(f['deals closed high ticket']),
    dealsClosedLt: parseNum(f['deals closed low ticket']),

    // After "($)" and "(Sets)" suffixes strip → "cash collected sets" etc.
    cashCollectedSets:        parseNum(f['cash collected sets']),
    revenueGeneratedSets:     parseNum(f['revenue generated sets']),
    cashCollectedTriages:     parseNum(f['cash collected triages']),
    revenueGeneratedTriages:  parseNum(f['revenue generated triages']),
    lowTicketCashCollected:   parseNum(f['low ticket cash collected']),
    lowTicketRevenueGenerated: parseNum(f['low ticket revenue generated']),

    feedback: f['feedback'] ?? '',
    rawMessage: blockText,
    slackTs: msg.ts || '',
  };
}
