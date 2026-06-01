// Parser for renewal / upsell / upgrade close messages posted to the
// CSM Slack channel (default YOUR_SLACK_CHANNEL_ID). Same EOD-bot-style block
// format as #new-clients — sections + labelled fields.
//
// Header detection is intentionally lenient: any of "Renewal", "Upsell",
// "Upgrade", "New Renewal", "Pew Pew", "MRR" matches. Pat 2026-05-17
// hasn't pasted a sample yet, so we cast a wide net and store the raw
// message body. When the first real message lands we tighten the gate.

import { extractTextFromBlocks, extractUrlsFromBlocks, fieldValue } from './newClient';

export interface CsmRenewalData {
  csmName: string;
  clientName: string;
  clientEmail: string;
  dealType: 'renewal' | 'upsell' | 'upgrade';
  program: string;
  cashCollected: number;
  contractedRevenue: number;
  paymentStructure: string;
  notes: string;
  recordingUrl: string | null;
  ghlContactUrl: string | null;
  rawMessage: string;
  slackTs: string;
  date: string;                                 // YYYY-MM-DD
}

function tsToDate(ts: string): string {
  const epoch = parseFloat(ts) * 1000;
  const d = new Date(epoch);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
function stripProtocol(value: string): string {
  return value.replace(/^mailto:/i, '').replace(/^tel:/i, '').trim();
}
function inferDealType(text: string): 'renewal' | 'upsell' | 'upgrade' {
  const t = text.toLowerCase();
  if (/\brenewal\b|\brenewed?\b/.test(t)) return 'renewal';
  if (/\bupgrade(d)?\b/.test(t)) return 'upgrade';
  return 'upsell';
}

/** Returns a CsmRenewalData object if the message looks like a renewal/
 *  upsell/upgrade post, null otherwise. Cast a wide net intentionally
 *  while we don't have a known message template — store the raw body so
 *  Pat can refine the gate after the first real one lands. */
export function parseCsmRenewal(msg: {
  ts: string;
  text?: string;
  blocks?: any[];
}): CsmRenewalData | null {
  const rawText = msg.text ?? '';
  const blockText = msg.blocks?.length ? extractTextFromBlocks(msg.blocks) : rawText;
  const combined = (blockText || rawText).replace(/\*/g, '');

  // Lenient header gate — any of these triggers a parse attempt
  const headerRe = /\b(renewal|renewed|upsell|upgrade|pew pew|mrr expansion)\b/i;
  if (!headerRe.test(combined) && !headerRe.test(rawText)) return null;

  const urls = msg.blocks?.length ? extractUrlsFromBlocks(msg.blocks) : [];
  const urlRe = /https?:\/\/[^\s>]+/g;
  let um: RegExpExecArray | null;
  while ((um = urlRe.exec(combined)) !== null) {
    if (!urls.includes(um[0])) urls.push(um[0]);
  }

  const stripEmoji = (s: string) => s.replace(/:[a-z_]+:/g, '').trim();
  // Field aliases — try CSM-specific labels first, fall back to closer-style
  const csmName     = stripEmoji(fieldValue(combined, 'CSM') || fieldValue(combined, 'Account Manager') || fieldValue(combined, 'CLOSER'));
  const clientName  = fieldValue(combined, 'Client') || fieldValue(combined, 'Name');
  const clientEmail = stripProtocol(fieldValue(combined, 'Email'));
  const program     = fieldValue(combined, 'Program') || fieldValue(combined, 'Offer');
  const cashStr     = fieldValue(combined, 'Cash Collected') || fieldValue(combined, 'New Cash') || fieldValue(combined, 'Amount');
  const contractStr = fieldValue(combined, 'Contracted Revenue') || fieldValue(combined, 'Contract Value') || fieldValue(combined, 'Total');
  const paymentStructure = fieldValue(combined, 'Payment Structure') || fieldValue(combined, 'Payment Plan');
  const notes       = fieldValue(combined, 'Notes') || fieldValue(combined, 'Reason') || '';

  const cashCollected     = parseFloat((cashStr || '').replace(/[$,\s]/g, '')) || 0;
  const contractedRevenue = parseFloat((contractStr || '').replace(/[$,\s]/g, '')) || 0;

  // Must have at LEAST a CSM name OR a recognisable money figure, or we
  // don't have anything useful. Bail to avoid polluting t23 with stray
  // chatter.
  if (!csmName && cashCollected === 0 && contractedRevenue === 0) return null;

  const ghlContactUrl = urls.find((u) => u.includes('gohighlevel.com')) ?? null;
  const isLikelyRecording = (u: string) =>
    /grain\.com|fathom\.video|fathom\.ai|zoom\.us\/rec|drive\.google\.com|loom\.com|vimeo\.com|otter\.ai|riverside\.fm|tldv\.io|read\.ai/i.test(u);
  const recordingUrl =
    urls.find(isLikelyRecording) ??
    urls.find((u) => /^https?:\/\//i.test(u) && !u.includes('gohighlevel.com') && !/^mailto:|^tel:/i.test(u)) ??
    null;

  return {
    csmName,
    clientName,
    clientEmail,
    dealType: inferDealType(combined),
    program,
    cashCollected,
    contractedRevenue,
    paymentStructure,
    notes,
    recordingUrl,
    ghlContactUrl,
    rawMessage: combined,
    slackTs: msg.ts,
    date: tsToDate(msg.ts),
  };
}
