// GET /api/sync/event-attendees
//
// Polls Whop for paid purchases of the two event ticket plans and mirrors
// them onto the "Lead List (attendees) + revenue" tab of the event sheet.
//
// Logic:
//   - $97 plan paid    → if email new, append row at $97 with OTO=N
//                        if email exists, sum amounts
//   - $997 plan paid   → if email exists, bump amount + flip OTO=Y
//                        if email new, append at $997 with OTO=Y (rare)
//   - Refunded/failed payments are ignored
//   - Phone (D) and Notes (G) columns are never written by this job
//
// Schedule: every 5 min via Vercel Cron.

import { NextResponse } from 'next/server';
import {
  fetchWhopPayments,
  fetchWhopMembership,
  findPhoneInPaymentAndMembership,
  type WhopPayment,
} from '@/lib/mappers/whop';
import {
  fetchAttendeeRows,
  applyAttendeeWrites,
  type AttendeeWrite,
} from '@/lib/mappers/sheets-event-attendees';

export const maxDuration = 120;

const PLAN_97 = 'plan_XYlcyBWV5UMZJ';
const PLAN_997 = 'plan_RGVZbVSNLN8xc';
const EVENT_PLAN_IDS = new Set([PLAN_97, PLAN_997]);

interface BuyerSummary {
  email: string;
  name: string;
  phone: string;            // most recent non-empty phone from Whop checkout
  amountPaid: number;       // sum of gross (subtotal) across all event-plan paid txns
  boughtOTO: boolean;       // true if any paid $997 txn
  txnCount: number;
}

function aggregateBuyers(payments: WhopPayment[]): Map<string, BuyerSummary> {
  const map = new Map<string, BuyerSummary>();

  for (const p of payments) {
    if (!EVENT_PLAN_IDS.has(p.planId)) continue;
    if (p.status !== 'paid') continue;
    if (p.refundedAmount && p.refundedAmount >= p.gross) continue; // fully refunded
    const email = p.customerEmail;
    if (!email) continue;

    const existing = map.get(email) ?? {
      email,
      name: p.customerName || '',
      phone: '',
      amountPaid: 0,
      boughtOTO: false,
      txnCount: 0,
    };
    if (!existing.name && p.customerName) existing.name = p.customerName;
    if (!existing.phone && p.phone) existing.phone = p.phone;
    existing.amountPaid += p.gross;
    if (p.planId === PLAN_997) existing.boughtOTO = true;
    existing.txnCount += 1;
    map.set(email, existing);
  }

  return map;
}

async function runSync() {
  const token = process.env.WHOP_API_KEY;
  if (!token) throw new Error('WHOP_API_KEY not set');
  if (!process.env.EVENT_ATTENDEES_SHEET_ID) {
    throw new Error('EVENT_ATTENDEES_SHEET_ID not set');
  }

  // 1. Pull recent Whop payments. 5 pages × 50 = 250 most-recent txns is plenty
  //    for a 5-min poll. The cron is idempotent so missed pages catch up next tick.
  const payments = await fetchWhopPayments(token, 5);

  // 1a. Enrich event-plan payments with their membership record. The Whop
  //     payment object sometimes omits checkout-question answers (phone) —
  //     they can live on the membership instead. Fetch in parallel; on
  //     failure we just fall back to the payment's own fields.
  const eventPayments = payments.filter(
    (p) => EVENT_PLAN_IDS.has(p.planId) && p.status === 'paid' && p.membershipId
  );
  const membershipById = new Map<string, Record<string, unknown>>();
  await Promise.all(
    eventPayments.map(async (p) => {
      const mem = await fetchWhopMembership(token, p.membershipId);
      if (mem) membershipById.set(p.membershipId, mem);
    })
  );
  for (const p of payments) {
    if (!EVENT_PLAN_IDS.has(p.planId)) continue;
    const mem = membershipById.get(p.membershipId) ?? null;
    p.phone = findPhoneInPaymentAndMembership(p, mem);
  }

  const buyers = aggregateBuyers(payments);

  // 2. Read current sheet state
  const existingRows = await fetchAttendeeRows();
  const byEmail = new Map(existingRows.map((r) => [r.email, r]));

  const inserts: AttendeeWrite[] = [];
  const updates: AttendeeWrite[] = [];
  const noChange: string[] = [];

  // Track next available row + sequence number for inserts
  let nextRow =
    existingRows.length === 0
      ? 4
      : Math.max(...existingRows.map((r) => r.rowIndex)) + 1;
  let nextSeq = existingRows.length + 1;

  for (const [email, buyer] of buyers) {
    const otoStr: 'Y' | 'N' = buyer.boughtOTO ? 'Y' : 'N';
    const existing = byEmail.get(email);

    if (!existing) {
      inserts.push({
        rowIndex: nextRow,
        number: String(nextSeq),
        name: buyer.name,
        email,
        phone: buyer.phone,
        amountPaid: buyer.amountPaid,
        boughtOTO: otoStr,
      });
      nextRow += 1;
      nextSeq += 1;
      continue;
    }

    // Existing row — write only if something changed.
    // Phone is backfilled only when the cell is currently blank — never
    // overwrite a manually-typed phone number.
    const amountChanged =
      Math.abs(existing.amountPaid - buyer.amountPaid) > 0.01;
    const otoChanged = existing.boughtOTO !== otoStr;
    const canBackfillPhone = !existing.phone.trim() && !!buyer.phone;

    if (amountChanged || otoChanged || canBackfillPhone) {
      updates.push({
        rowIndex: existing.rowIndex,
        number: existing.number,
        name: existing.name,
        email,
        phone: buyer.phone,
        amountPaid: buyer.amountPaid,
        boughtOTO: otoStr,
        backfillPhone: canBackfillPhone,
      });
    } else {
      noChange.push(email);
    }
  }

  await applyAttendeeWrites(inserts, updates);

  return {
    ok: true,
    whopPaymentsScanned: payments.length,
    eventBuyers: buyers.size,
    existingSheetRows: existingRows.length,
    inserted: inserts.length,
    updated: updates.length,
    unchanged: noChange.length,
    insertEmails: inserts.map((i) => i.email),
    updateEmails: updates.map((u) => u.email),
  };
}

export async function GET() {
  try {
    const result = await runSync();
    return NextResponse.json(result);
  } catch (e) {
    console.error('[event-attendees] sync failed', e);
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 }
    );
  }
}

export async function POST() {
  return GET();
}
