// Google Sheets → Event ticket buyers (read + write).
//
// Tab "Lead List (attendees) + revenue" layout:
//   row 1: title
//   row 2: summary formulas (TOTAL REVENUE / TICKETS / AOV)
//   row 3: headers — # | Name | Email | Phone | Amount Paid ($) | Bought OTO? | Notes
//   row 4+: data
//
// Phone (col D) and Notes (col G) are filled manually — this writer never
// touches them. # (col A) auto-numbers in append order.

import 'server-only';

import { createSign } from 'crypto';

const SHEET_ID = process.env.EVENT_ATTENDEES_SHEET_ID ?? '';
const TAB_NAME = 'Lead List (attendees) + revenue';
const HEADER_ROW = 3;
const FIRST_DATA_ROW = HEADER_ROW + 1;

// ---------------------------------------------------------------------------
// Auth (write scope)
// ---------------------------------------------------------------------------

function base64url(data: Buffer | string): string {
  const buf = typeof data === 'string' ? Buffer.from(data) : data;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

let tokenCache: { token: string; exp: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.exp - 60_000) return tokenCache.token;

  let email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  let privateKey = '';
  const jsonCreds = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (jsonCreds) {
    try {
      const creds = JSON.parse(jsonCreds);
      email = creds.client_email;
      privateKey = creds.private_key;
    } catch (_e) {
      console.error('[event-attendees] Bad GOOGLE_SERVICE_ACCOUNT_JSON');
    }
  }
  if (!privateKey) {
    const key = process.env.GOOGLE_PRIVATE_KEY;
    if (!key) throw new Error('[event-attendees] Missing Google credentials');
    privateKey = key.includes('\\n') ? key.replace(/\\n/g, '\n') : key;
  }
  if (!email) throw new Error('[event-attendees] Missing service account email');

  const now = Math.floor(Date.now() / 1000);
  const exp = now + 3600;
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({
    iss: email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp,
  }));
  const sign = createSign('RSA-SHA256');
  sign.update(`${header}.${payload}`);
  const jwt = `${header}.${payload}.${base64url(sign.sign(privateKey))}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`[event-attendees] Token exchange ${res.status}: ${text}`);
  }
  const data = await res.json();
  tokenCache = { token: data.access_token, exp: exp * 1000 };
  return data.access_token;
}

// ---------------------------------------------------------------------------
// Read existing rows
// ---------------------------------------------------------------------------

export interface ExistingAttendeeRow {
  rowIndex: number;        // absolute sheet row (4, 5, 6, ...)
  number: string;          // col A
  name: string;            // col B
  email: string;           // col C  — lowercased
  phone: string;           // col D  — preserved on write
  amountPaid: number;      // col E  — parsed from $ string
  boughtOTO: string;       // col F  — "Y" / "N" / ""
  notes: string;           // col G  — preserved on write
}

export async function fetchAttendeeRows(): Promise<ExistingAttendeeRow[]> {
  if (!SHEET_ID) throw new Error('[event-attendees] EVENT_ATTENDEES_SHEET_ID not set');

  const token = await getAccessToken();
  const range = `${TAB_NAME}!A${FIRST_DATA_ROW}:G`;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(range)}?majorDimension=ROWS`,
    { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`[event-attendees] Read failed ${res.status}: ${text}`);
  }
  const json = await res.json();
  const values: string[][] = json.values ?? [];

  const out: ExistingAttendeeRow[] = [];
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const email = (row[2] ?? '').trim().toLowerCase();
    if (!email) continue; // skip blank rows
    out.push({
      rowIndex: FIRST_DATA_ROW + i,
      number: row[0] ?? '',
      name: row[1] ?? '',
      email,
      phone: row[3] ?? '',
      amountPaid: parseCurrency(row[4]),
      boughtOTO: (row[5] ?? '').trim().toUpperCase(),
      notes: row[6] ?? '',
    });
  }
  return out;
}

function parseCurrency(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[$,\s]/g, '').trim();
  if (!cleaned) return 0;
  const v = parseFloat(cleaned);
  return isNaN(v) ? 0 : v;
}

// ---------------------------------------------------------------------------
// Write — append + update
// ---------------------------------------------------------------------------

export interface AttendeeWrite {
  rowIndex: number;        // absolute row to write (existing or new)
  number: string;          // col A — sequence number
  name: string;            // col B
  email: string;           // col C
  phone: string;           // col D — '' if Whop didn't collect one
  amountPaid: number;      // col E
  boughtOTO: 'Y' | 'N';    // col F
  /**
   * For updates only: when true, writes phone into D as well (used to
   * backfill empty phone cells when a later purchase brings a number for
   * an existing buyer). When false, D is preserved (manual edits stick).
   */
  backfillPhone?: boolean;
}

/**
 * Apply a list of writes via batchUpdate.
 *   Inserts: write A..F (Notes/G untouched)
 *   Updates: write E..F always; D too only if backfillPhone is set
 */
export async function applyAttendeeWrites(
  inserts: AttendeeWrite[],
  updates: AttendeeWrite[]
): Promise<void> {
  if (!SHEET_ID) throw new Error('[event-attendees] EVENT_ATTENDEES_SHEET_ID not set');
  if (inserts.length === 0 && updates.length === 0) return;

  const token = await getAccessToken();
  const data: Array<{ range: string; values: (string | number)[][] }> = [];

  // Inserts: A..F (skip G=Notes). Phone may be '' if not collected.
  for (const w of inserts) {
    data.push({
      range: `${TAB_NAME}!A${w.rowIndex}:F${w.rowIndex}`,
      values: [[w.number, w.name, w.email, w.phone, w.amountPaid, w.boughtOTO]],
    });
  }

  // Updates: D..F if backfilling phone, else E..F
  for (const w of updates) {
    if (w.backfillPhone) {
      data.push({
        range: `${TAB_NAME}!D${w.rowIndex}:F${w.rowIndex}`,
        values: [[w.phone, w.amountPaid, w.boughtOTO]],
      });
    } else {
      data.push({
        range: `${TAB_NAME}!E${w.rowIndex}:F${w.rowIndex}`,
        values: [[w.amountPaid, w.boughtOTO]],
      });
    }
  }

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data,
      }),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`[event-attendees] batchUpdate ${res.status}: ${text}`);
  }
}
