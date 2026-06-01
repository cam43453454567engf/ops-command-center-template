// POST /api/webhooks/whop
//
// Receives Whop webhook events. The cron at /api/sync/event-attendees
// covers Name/Email/Amount/OTO via Whop's REST API, but Whop's REST API
// does NOT expose checkout-question answers (we confirmed this — both
// payment and membership records return empty membership_metadata /
// acquisition_data even when a required Phone Number field has been
// answered). The webhook payload, however, includes custom_field_responses
// inline — so this endpoint is the source of truth for phone numbers on
// new event-ticket purchases.
//
// On payment.succeeded for either event plan, we extract phone + name +
// amount + email and upsert the corresponding row in the attendee sheet.
// The cron remains as a backstop in case a webhook is dropped — both
// writers are idempotent (cron skips no-op rows; webhook only backfills
// blank phone cells).
//
// Setup (one-time, in Whop dashboard):
//   1. Developer → Webhooks → Add webhook
//   2. URL: https://your-dashboard.vercel.app/api/webhooks/whop
//   3. Events: payment.succeeded (membership.went_valid optional)
//   4. Copy the signing secret → set WHOP_WEBHOOK_SECRET in Vercel env vars

import { NextResponse, type NextRequest } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  fetchAttendeeRows,
  applyAttendeeWrites,
  type AttendeeWrite,
} from '@/lib/mappers/sheets-event-attendees';
import { findPhone } from '@/lib/mappers/whop';

export const maxDuration = 30;

const PLAN_97 = 'plan_XYlcyBWV5UMZJ';
const PLAN_997 = 'plan_RGVZbVSNLN8xc';
const EVENT_PLAN_IDS = new Set([PLAN_97, PLAN_997]);

// Whop sends the signature as base64-encoded HMAC-SHA256(body, secret).
// Header name varies — we accept both common forms. If the secret env
// var isn't set, signature verification is skipped (used during initial
// setup before Pat has the secret in hand).
function verifySignature(rawBody: string, headers: Headers): boolean {
  const secret = process.env.WHOP_WEBHOOK_SECRET;
  if (!secret) {
    console.warn('[webhook/whop] WHOP_WEBHOOK_SECRET not set — skipping verification');
    return true;
  }
  const sig =
    headers.get('whop-signature') ??
    headers.get('x-whop-signature') ??
    headers.get('whop-webhook-signature') ??
    '';
  if (!sig) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  // Try both base64 and hex decodings of the supplied signature
  for (const encoding of ['base64', 'hex'] as const) {
    try {
      const supplied = Buffer.from(sig, encoding);
      if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) {
        return true;
      }
    } catch {
      // bad encoding, try next
    }
  }
  return false;
}

interface WhopCustomFieldResponse {
  id?: string;
  field_id?: string;
  field_name?: string;
  name?: string;
  question?: string;
  label?: string;
  value?: string;
  answer?: string;
  response?: string;
}

interface WhopWebhookPaymentData {
  id: string;
  status?: string;
  user_id?: string;
  user_email?: string;
  membership_id?: string;
  plan_id?: string;
  subtotal?: number;
  final_amount?: number;
  refunded_amount?: number;
  billing_address?: { name?: string | null };
  user_username?: string;
  custom_field_responses?: WhopCustomFieldResponse[];
  membership_metadata?: Record<string, unknown> | null;
  acquisition_data?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}

interface WhopWebhookEvent {
  type?: string;
  action?: string;        // some Whop events use action instead of type
  data?: WhopWebhookPaymentData;
}

function extractPhoneFromWebhook(data: WhopWebhookPaymentData): string {
  // Webhook payloads typically include custom_field_responses[] — scan that first.
  if (Array.isArray(data.custom_field_responses)) {
    for (const r of data.custom_field_responses) {
      const labelHits = [r.field_name, r.name, r.question, r.label].filter(Boolean) as string[];
      const isPhone = labelHits.some((s) => /phone/i.test(s));
      if (isPhone) {
        const v = r.value ?? r.answer ?? r.response;
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
    }
  }
  // Fall back to the recursive sweep across other metadata bags.
  return findPhone({
    custom_field_responses: data.custom_field_responses,
    membership_metadata: data.membership_metadata,
    acquisition_data: data.acquisition_data,
    metadata: data.metadata,
    billing_address: data.billing_address,
  });
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();

  if (!verifySignature(rawBody, req.headers)) {
    return NextResponse.json({ ok: false, error: 'invalid signature' }, { status: 401 });
  }

  let event: WhopWebhookEvent;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid json' }, { status: 400 });
  }

  const type = event.type ?? event.action ?? '';
  const data = event.data;

  // Only act on successful payment events. Other event types (refunded,
  // open, failed) are ignored — refunds + status flips are handled by the
  // cron's full-state reconciliation.
  const isPaymentSuccess =
    /payment.*(succe|success|complete|paid)/i.test(type) ||
    (type === 'membership.went_valid' && data?.status === 'paid');

  if (!isPaymentSuccess || !data) {
    return NextResponse.json({ ok: true, ignored: type });
  }

  const planId = data.plan_id ?? '';
  if (!EVENT_PLAN_IDS.has(planId)) {
    return NextResponse.json({ ok: true, ignored: 'non-event plan', planId });
  }

  const email = (data.user_email ?? '').toLowerCase().trim();
  if (!email) {
    return NextResponse.json({ ok: false, error: 'no email' }, { status: 400 });
  }

  const phone = extractPhoneFromWebhook(data);
  const name = data.billing_address?.name ?? data.user_username ?? '';
  const gross = typeof data.subtotal === 'number' ? data.subtotal : 0;
  const refunded = data.refunded_amount ?? 0;
  if (refunded >= gross && gross > 0) {
    return NextResponse.json({ ok: true, ignored: 'fully refunded' });
  }
  const isOTO = planId === PLAN_997;

  // Upsert. The webhook's job is real-time row creation + phone capture +
  // OTO flip. We deliberately do NOT recompute amount on existing rows
  // here — Whop retries webhooks on transient failures, and adding gross
  // would double-count. The cron at /api/sync/event-attendees runs every
  // 5 min and authoritatively recomputes amount as the sum of all paid
  // Whop txns, so any drift self-corrects within one tick.
  const existing = await fetchAttendeeRows();
  const existingRow = existing.find((r) => r.email === email);

  const inserts: AttendeeWrite[] = [];
  const updates: AttendeeWrite[] = [];

  if (!existingRow) {
    const nextRow = existing.length === 0 ? 4 : Math.max(...existing.map((r) => r.rowIndex)) + 1;
    const nextSeq = existing.length + 1;
    inserts.push({
      rowIndex: nextRow,
      number: String(nextSeq),
      name,
      email,
      phone,
      amountPaid: gross,
      boughtOTO: isOTO ? 'Y' : 'N',
    });
  } else {
    const newOTO: 'Y' | 'N' = isOTO || existingRow.boughtOTO === 'Y' ? 'Y' : 'N';
    const otoChanged = newOTO !== existingRow.boughtOTO;
    const phoneIsBlank = !existingRow.phone.trim();
    const canBackfillPhone = phoneIsBlank && !!phone;

    // If neither phone nor OTO needs to change, skip the write entirely.
    if (!otoChanged && !canBackfillPhone) {
      return NextResponse.json({
        ok: true,
        type,
        email,
        phoneCaptured: !!phone,
        ignored: 'no-op',
      });
    }

    updates.push({
      rowIndex: existingRow.rowIndex,
      number: existingRow.number,
      name: existingRow.name || name,
      email,
      phone,
      amountPaid: existingRow.amountPaid, // preserved — cron handles totals
      boughtOTO: newOTO,
      backfillPhone: canBackfillPhone,
    });
  }

  await applyAttendeeWrites(inserts, updates);

  return NextResponse.json({
    ok: true,
    type,
    email,
    phoneCaptured: !!phone,
    inserted: inserts.length,
    updated: updates.length,
  });
}

// Some Whop tooling sends a GET ping when validating the URL; respond
// 200 so they consider the endpoint reachable.
export async function GET() {
  return NextResponse.json({ ok: true, endpoint: 'whop-webhook' });
}
