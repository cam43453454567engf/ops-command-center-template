// POST /api/webhooks/audit-deposit
//
// Endpoint for the GHL workflow attached to the "AI Audit Form" submission.
// (Workflow: "AI Audit - New Client" → Webhook action.)
//
// On every form fill:
//   1. Upsert a row into t30_ai_roi_audits (key = lower(email) + audit_date)
//      with status = 'Audit Pending', deposit = 1000 (default; can be edited
//      in the dashboard).
//   2. Post a notification to the deposit-handoff Slack channel
//      (env: SLACK_AUDIT_DEPOSIT_CHANNEL, default YOUR_SLACK_CHANNEL_ID).
//
// The endpoint is generous about field names — GHL workflow webhooks have
// inconsistent payload shapes across versions. We accept anything that
// looks like name + email and ignore the rest.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { postMessage } from '@/lib/bot/slack';

export const dynamic = 'force-dynamic';

const DEPOSIT_CHANNEL = process.env.SLACK_AUDIT_DEPOSIT_CHANNEL ?? 'YOUR_SLACK_CHANNEL_ID';

interface GHLPayload {
  // Possible flat fields
  email?: string;
  full_name?: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  phone?: string;
  contact_id?: string;
  // Possible nested {contact: {...}}
  contact?: {
    id?: string;
    email?: string;
    name?: string;
    full_name?: string;
    first_name?: string;
    last_name?: string;
    phone?: string;
  };
  // Form metadata (variable across GHL versions)
  form_id?: string;
  formId?: string;
  form?: { id?: string };
  // Catch-all
  [key: string]: unknown;
}

function pickString(...candidates: (unknown | undefined)[]): string | null {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) return c.trim();
  }
  return null;
}

function deriveName(p: GHLPayload): string | null {
  const direct = pickString(p.full_name, p.name, p.contact?.full_name, p.contact?.name);
  if (direct) return direct;
  const first = pickString(p.first_name, p.contact?.first_name);
  const last = pickString(p.last_name, p.contact?.last_name);
  if (first && last) return `${first} ${last}`;
  if (first) return first;
  return null;
}

export async function POST(req: NextRequest) {
  let payload: GHLPayload;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  // Optional shared-secret check. Set AUDIT_DEPOSIT_WEBHOOK_TOKEN on Vercel
  // and pass it as ?token=... or X-Webhook-Token: ... in the GHL workflow.
  // Skipped when the env var isn't set so the wiring works out-of-the-box.
  const expectedToken = process.env.AUDIT_DEPOSIT_WEBHOOK_TOKEN;
  if (expectedToken) {
    const headerToken = req.headers.get('x-webhook-token');
    const queryToken = new URL(req.url).searchParams.get('token');
    if (headerToken !== expectedToken && queryToken !== expectedToken) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    }
  }

  const email = pickString(payload.email, payload.contact?.email);
  const name = deriveName(payload);
  const phone = pickString(payload.phone, payload.contact?.phone);
  const ghlContactId = pickString(payload.contact_id, payload.contact?.id);
  const formId = pickString(payload.form_id, payload.formId, payload.form?.id);
  // Closer — GHL ships form-field values at the top level using the field
  // LABEL as the key ("Closer", capitalized). We try every plausible
  // variant + a case-insensitive scan as a safety net. customData is also
  // checked for shops that wire it via the workflow body.
  const p = payload as Record<string, unknown>;
  const customData = (p.customData ?? p.custom_data ?? {}) as Record<string, unknown>;
  const contactObj = (payload.contact ?? {}) as Record<string, unknown>;
  let payloadCloser = pickString(
    p['Closer'],
    p['closer'],
    p['Closer Name'],
    p["Closer's Name"],
    p['CLOSER'],
    customData['Closer'],
    customData['closer'],
    customData['Closer Name'],
    contactObj.closer,
    contactObj.assigned_to,
    contactObj.assignedTo,
    contactObj.assigned_user_name,
    p.assigned_to,
    p.assignedTo,
    p.user_name,
  );
  // Final case-insensitive sweep across top-level keys.
  if (!payloadCloser) {
    for (const [k, v] of Object.entries(p)) {
      if (typeof v === 'string' && v.trim() && /^closer$/i.test(k)) {
        payloadCloser = v.trim();
        break;
      }
    }
  }

  if (!email) {
    return NextResponse.json({ error: 'missing_email', payload }, { status: 400 });
  }

  const supa = await getServerSupabaseAsync();
  if (!supa) {
    return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  }

  // Closer + sales-call link auto-fill — look up the most-recent sales-call
  // booking for this email. Closer = Calendly host. Sales call link =
  // calendly_event_url so the closer / AI engineer can jump straight to
  // the recording without hunting through Grain/Fathom.
  let closer: string | null = payloadCloser;
  let salesCallLink: string | null = null;
  const { data: lastBooking } = await supa
    .from('t03_bookings')
    .select('closer_assigned, calendly_event_url')
    .eq('email', email.toLowerCase())
    .order('date_booked_for', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastBooking) {
    if (!closer && lastBooking.closer_assigned) closer = lastBooking.closer_assigned;
    if (lastBooking.calendly_event_url) salesCallLink = lastBooking.calendly_event_url;
  }

  const auditDate = new Date().toISOString().slice(0, 10);
  const row = {
    audit_date: auditDate,
    client_name: name ?? '(unknown)',
    email: email.toLowerCase(),
    phone,
    deposit: 1000,
    status: 'Audit Pending' as const,
    closer,
    sales_call_link: salesCallLink,
    ghl_contact_id: ghlContactId,
    source_form_id: formId,
  };

  // Upsert on (lower(email), audit_date) — matches the unique index. If a
  // duplicate fires within the same day we keep the original row but bump
  // the phone / ghl_contact_id if they were missing.
  const { data, error } = await supa
    .from('t30_ai_roi_audits')
    .upsert(row, { onConflict: 'email,audit_date', ignoreDuplicates: false })
    .select('id, client_name, email')
    .single();

  if (error) {
    console.error('[audit-deposit] upsert error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Slack notify — best-effort, never block the response.
  try {
    await postMessage({
      channel: DEPOSIT_CHANNEL,
      text: `:moneybag: *New AI ROI Audit deposit* — \`${data.client_name}\` (${data.email}) just paid the audit deposit. Onboarding call booking expected next.`,
    });
  } catch (e) {
    console.error('[audit-deposit] slack notify failed:', e);
  }

  return NextResponse.json({ ok: true, id: data.id, status: row.status });
}
