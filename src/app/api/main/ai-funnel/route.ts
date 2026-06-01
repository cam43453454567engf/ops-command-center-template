// AI Installation funnel report — end-to-end metrics from ad spend to full build close.
//
// Pat 2026-05-11: mirrors the "AI Agent Build - Call Funnel Financial Model"
// PDF template. Pulls everything we already track + uses t30_ai_roi_audits as
// the source of truth for deposits (closers fill out a form on every audit
// they book → row gets added with deposit amount paid + status as it advances).
//
// Data sources:
//   ad spend / leads / CPL    → t02_ads filtered to AI Installation campaigns
//   leads                     → t01_leads where offer='AI Installation'
//   bookings + show/no-show   → t03_bookings where offer='AI Installation'
//   deposits + builds closed  → t30_ai_roi_audits (status pipeline)
//   build cash (incl deposit) → t06_deals_closed matched by email when t30
//                                cash_collected isn't populated
//
// Onboarding show rate is NOT auto-computed (per Pat 2026-05-11) — left
// as null so the UI can either hide or show a "manual input" cell.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { timeframeFromSearchParams } from '@/lib/timeframe';
import { fetchAiOnboardingBookings } from '@/lib/mappers/calendly';

export const dynamic = 'force-dynamic';

const AI_OFFER_LABEL = 'AI Installation';
// Pat 2026-05-11: "literally every single one of those campaigns should
// be counted into the actual ad spend. Everything in the ad account."
// t02_ads is already scoped to the AI Installation ad account
// (META_AD_ACCOUNT_ID = YOUR_META_AD_ACCOUNT_ID) via the Meta sync — every row
// in t02_ads IS AI offer spend. Dropping the campaign-name filter so
// adjacent campaigns (Graveyard, AI Event, HR-AI, test campaigns, etc.)
// all count.
//
// Risk: if someone runs a totally unrelated campaign in this ad account
// in the future, it'd silently inflate AI ad spend. Mitigation lives
// at the ad-account level (Pat keeps non-AI ads in different accounts).

// Manual inputs — match the PDF template. Could be moved to a config table
// later (per Pat's note: "I'd build a small /ai-funnel/settings page"),
// but hardcoding for v1 since they're business-stable.
const INPUTS = {
  salesTeamCompPct: 10,     // % of cash paid as commission
  upfrontCashPctOnBuild: 60, // % of build price paid upfront (rest = AR)
  defaultDepositPrice: 1000, // fallback if t30.deposit is null
  defaultBuildPrice: 15000,  // fallback if t30.build_value is null
};

interface AIFunnelResponse {
  window: { from: string; to: string; label: string };
  ads: {
    spend: number;
    leads: number;
    costPerLead: number | null;
    bookedCalls: number;
    leadToBookRate: number; // %
    costPerBookedCall: number | null;
  };
  call1: {
    callsInPast: number;       // date_booked_for < now (validation denominator)
    booked: number;            // legacy field, same as callsInPast for compat
    showed: number;
    noShowed: number;
    cancelled: number;
    rescheduled: number;
    needsReview: number;
    showRate: number;          // showed / (showed + noShowed + cancelled + needsReview)
    cancelRate: number;        // cancelled / (same denom)
    costPerShowedCall: number | null; // ad_spend / showed
    auditDepositsSold: number;
    depositsRefundedCount: number;
    depositsRefundedAmount: number;
    depositCloseRate: number;
    depositCash: number;        // NET — gross minus depositsRefundedAmount
    depositCashGross: number;   // gross — useful for reconciliation
    avgDepositPrice: number;
    needsReviewList: Array<{
      id: string; name: string | null; email: string | null;
      date_booked_for: string | null; closer_assigned: string | null;
    }>;
    // Full list of past bookings (all statuses). The page filters this
    // client-side when the user clicks any Call 1 status row, so it can
    // open a drill-down panel without hitting the API again.
    pastBookingsList: Array<{
      id: string; name: string | null; email: string | null;
      status: string | null;
      date_booked_for: string | null; closer_assigned: string | null;
    }>;
    // Per-deposit detail (Pat 2026-05-12) — the actual t30 rows that
    // produced the auditDepositsSold count, so the page can drill into
    // Audit Deposits Sold and see who they were.
    auditsList: Array<{
      id: string; client_name: string | null; email: string | null;
      audit_date: string; deposit: number | null; status: string | null;
    }>;
    depositsRefundedList: Array<{
      audit_id: string; client_name: string | null; email: string | null;
      audit_date: string; deposit: number | null; status: string | null;
      refund_amount: number; refund_date: string | null;
    }>;
  };
  call2: {
    auditDepositPool: number; // = auditDepositsSold (denominator for build close)
    fullBuildsClosed: number;
    fullBuildCloseRate: number; // closed / deposits * 100
    avgBuildPrice: number;
    totalContractValue: number;
    buildCashIncludingDeposit: number;
    buildUpfrontNetOfDeposit: number;
    paymentPlanAR: number;
    onboardingCallsBooked: number;     // Calendly: AI Build Onboarding event type, paid-AI invitees, status='active'
    onboardingCallsAttended: number;   // Cross-reference to t04_call_recordings (Fathom-synced) OR manual 'Showed'
    onboardingNoShowed: number;        // Manually marked 'No Showed'
    onboardingCancelled: number;       // Manually marked OR Calendly-canceled
    onboardingRescheduled: number;     // Manually marked
    onboardingNeedsReview: number;     // Past + no Fathom match + no manual classification
    onboardingShowRate: number | null; // attended / (attended + no_showed + cancelled + needs_review)
    avgSalesCycleDays: number | null;  // mean days from audit_date → date_closed
    onboardingBookingsList: Array<{
      event_uri: string;
      invitee_name: string; invitee_email: string;
      start_time: string;
      classification: 'Showed' | 'No Showed' | 'Cancelled' | 'Rescheduled' | 'Needs Review' | 'Pending' | 'Cancelled (by invitee)';
      auto_attended: boolean;
      manual_override: string | null;
    }>;
    buildsClosedList: Array<{
      audit_id: string;
      client_name: string | null;
      email: string | null;
      date_closed: string | null;
      cash_collected: number;
      contracted_revenue: number;
      deposit: number;
      payment_plan_ar: number;
      deal_id: string | null;
    }>;
  };
  summary: {
    totalCashCollected: number;
    totalContractValue: number;
    adSpend: number;
    salesTeamComp: number;
    totalCosts: number;
    // Renamed from netProfit (Pat 2026-05-11) — this is cash minus
    // ad-spend + comp ONLY. Excludes fulfillment, software, fees, salaries.
    marketingContributionMargin: number;
    refundsTotal: number;
    grossCashBeforeRefunds: number;
    roasCash: number | null;
    roasContractValue: number | null;
    netMarginPct: number | null;
    costPerDeposit: number | null;
    costPerFullBuild: number | null;
    avgCashPerShowedCall: number | null;
    avgCashPerDeposit: number | null;
  };
  statusPipeline: Record<string, number>;
  inputs: typeof INPUTS;
  // Map of overridden cell keys → { value, monthYear }. Used by the UI to
  // mark cells that have manual overrides so Pat can see and clear them.
  actualOverrides: Record<string, { value: number; monthYear: string }>;
  // How well the t30 → t06 linkage held up this window. Surfaces silent
  // data-quality issues without breaking the page.
  dataQuality: {
    closedAudits: number;
    closedAuditsLinkedByDealId: number;
    closedAuditsLinkedByEmailFallback: number;
    closedAuditsUnlinked: number;
  };
  // AI deposits in the window whose t01 lead doesn't pass the strict
  // paid-FB-AI filter AND hasn't been manually tagged organic. Surfaced
  // in the UI as a review queue: each row gets [Paid AI] / [Organic]
  // buttons that POST /api/main/ai-funnel/attribution.
  // Per-closer breakdowns surfaced as drill-downs under Call Show Rate
  // and Full Build Close Rate (Pat 2026-05-12).
  closersCall1Breakdown: Array<{
    closer: string; label: string;
    showed: number; noShowed: number; cancelled: number;
    rescheduled: number; needsReview: number;
    showRate: number;
    cancelRate: number;
  }>;
  closersCall2Breakdown: Array<{
    closer: string; label: string;
    showed: number;
    closed: number; cashCollected: number;
    closeRate: number;
    cashPerCall: number;
  }>;
  closersDepositBreakdown: Array<{
    closer: string; label: string;
    showed: number; deposits: number;
    depositCloseRate: number;
  }>;
  unattributedDeposits: Array<{
    audit_id: string;
    lead_id: string | null;
    client_name: string | null;
    email: string | null;
    audit_date: string;
    deposit: number | null;
    status: string | null;
  }>;
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const window = timeframeFromSearchParams(url.searchParams);

  const supa = await getServerSupabaseAsync();
  if (!supa) {
    return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  }

  // ── 1. Ads (entire AI Installation ad account) ─────────────────────────
  // Per Pat 2026-05-11: every campaign in t02_ads counts toward AI
  // ad spend (the table is already scoped to the AI ad account by the
  // Meta sync — see lib/sync/meta-ads).
  // Pat 2026-05-12: exclude non-AI-funnel campaigns from ad spend.
  // The AI ad account also runs HR/recruiting + live-event campaigns
  // that shouldn't count against the AI funnel's CPL/CPL/CAC math.
  // Match is case-insensitive substring on campaign_name.
  const EXCLUDED_CAMPAIGN_PATTERNS = ['event', 'hiring', 'ai specialist'];
  // Pat 2026-05-18: PostgREST enforces a server-side max-rows cap of
  // 1000 that .limit() cannot exceed. Paginate via .range() to get all rows.
  // First attempt at this bug was `.limit(50000)` — that silently capped
  // at 1000, showing $38k (sum through May 13) instead of true $48k.
  type AdRow = { spend: number | string | null; campaign_name: string | null };
  const adsData: AdRow[] = [];
  const PAGE = 1000;
  for (let offset = 0; offset < 100000; offset += PAGE) {
    const { data: page, error } = await supa
      .from('t02_ads')
      .select('spend, campaign_name')
      .gte('date', window.from)
      .lte('date', window.to)
      .range(offset, offset + PAGE - 1);
    if (error || !page || page.length === 0) break;
    adsData.push(...(page as AdRow[]));
    if (page.length < PAGE) break;
  }
  const adSpend = adsData
    .filter(r => {
      const c = (r.campaign_name ?? '').toLowerCase();
      return !EXCLUDED_CAMPAIGN_PATTERNS.some(p => c.includes(p));
    })
    .reduce((s, r) => s + Number(r.spend ?? 0), 0);

  // ── 2. Qualified-lead universe (paid Facebook ad leads for AI offer) ────
  // Pat 2026-05-11 (THE RULE for this dashboard):
  //   "literally just be leads from Facebook ads, the people that have a
  //    campaign name attached that have been attributed to Facebook ads
  //    for our AI offer."
  //   + "deducting fake leads as well" (earlier same day)
  //
  // Every downstream metric on this page (bookings, shows, deposits,
  // closes, refunds) joins against this email set. If a person didn't
  // come from a paid AI Facebook ad, they don't count anywhere on this
  // page — even if they later booked an audit or closed a build.
  //
  // Pulled all-time (not just window) so a lead from 60 days ago who
  // books a call this week still flows correctly into "Booked Calls".
  //
  // Pat 2026-05-18: reads from t01_leads_effective (migration 0074)
  // instead of t01_leads. The view applies t16_overrides on top of the
  // raw source column, so a lead manually classified as Facebook Ads via
  // the Review Queue / Unknown Source share link is now counted here.
  // Also filter out soft-deleted leads at the view level.
  //
  // Pat 2026-05-18 (later): removed the `.not('campaign_name', 'is', null)`
  // filter. The attribution recovery flipped ~57 Typeform-broken-window leads to
  // Facebook Ads via override, but their campaign_name stayed NULL (because
  // GHL never got the attribution data in the first place). The old filter
  // excluded them, causing the dashboard to show 131 instead of 188 paid AI
  // leads. Now we trust source='Facebook Ads' as sufficient evidence —
  // because the mapper + attribution cross-reference + manual overrides are all
  // strong signals on their own. campaign_name is no longer required.
  const { data: qualifiedLeadsRaw } = await supa
    .from('t01_leads_effective')
    .select('id, email, date')
    .eq('offer', AI_OFFER_LABEL)
    .eq('source', 'Facebook Ads')
    .is('removed_at_override', null)
    .limit(50000);

  const { data: removedRows } = await supa
    .from('t16_overrides')
    .select('row_id')
    .eq('table_name', 't01_leads')
    .eq('field', 'removed_at')
    .limit(50000);
  const removedLeadIds = new Set(
    ((removedRows ?? []) as Array<{ row_id: string }>).map(r => r.row_id),
  );

  // Attribution sources, in priority order (Pat 2026-05-17 — foundation
  // rewrite). The paid-AI pool is built by stacking three signals:
  //
  //   1. t24_attribution (PRIMARY): every attribution event tagged
  //      `paid_priority_source = 'Meta Ads'`. attribution is the source of
  //      truth for paid-vs-organic (~99% accuracy in Pat's measurement,
  //      vs GHL's first-touch model which mis-tags real paid leads as
  //      YouTube).
  //
  //   2. t01_leads strict GHL match (FALLBACK): rows where GHL itself
  //      tagged source='Facebook Ads' + offer=AI + non-null campaign.
  //      Catches the cases attribution hasn't seen yet (e.g. brand-new leads
  //      who haven't been ingested into attribution's tracking).
  //
  //   3. t16_overrides paid_ai_override (MANUAL): rare-use edge cases
  //      Pat tags by hand from the Attribution Review panel. Still
  //      honored — overrides everything. 'organic' forces EXCLUDE,
  //      'paid_ai' forces INCLUDE.
  //
  // Anything in (3) marked 'organic' kicks the email out, even if (1) or
  // (2) had it in. Manual decisions win.

  const { data: attributionRows } = await supa
    .from('t24_attribution')
    .select('email, paid_priority_source')
    .eq('paid_priority_source', 'Meta Ads')
    .limit(50000);
  const attributionPaidAiEmails = new Set<string>(
    ((attributionRows ?? []) as Array<{ email: string | null }>)
      .map((r) => (r.email ?? '').toLowerCase().trim())
      .filter(Boolean),
  );

  const { data: overrideRows } = await supa
    .from('t16_overrides')
    .select('row_id, corrected')
    .eq('table_name', 'paid_ai_override')
    .eq('field', 'classification')
    .limit(50000);
  const attrByEmail = new Map<string, 'paid_ai' | 'organic'>();
  for (const r of (overrideRows ?? []) as Array<{ row_id: string; corrected: string }>) {
    if (r.corrected === 'paid_ai' || r.corrected === 'organic') {
      attrByEmail.set(r.row_id.toLowerCase().trim(), r.corrected);
    }
  }

  const qualifiedLeads = ((qualifiedLeadsRaw ?? []) as Array<{ id: string; email: string | null; date: string | null }>)
    .filter(l => !removedLeadIds.has(l.id));
  const qualifiedLeadEmails = new Set<string>();

  // (1) attribution paid-Meta — the new primary signal. Most-paid-attribution
  // model trumps first-touch GHL tagging.
  for (const e of attributionPaidAiEmails) {
    if (attrByEmail.get(e) !== 'organic') qualifiedLeadEmails.add(e);
  }

  // (2) GHL strict match — fallback. Most-paid-attribution would have caught
  // these too, but the strict GHL match covers brand-new leads not yet
  // ingested by attribution, and historical leads from before attribution onboarding.
  for (const l of qualifiedLeads) {
    const e = (l.email ?? '').toLowerCase().trim();
    if (e && attrByEmail.get(e) !== 'organic') {
      qualifiedLeadEmails.add(e);
    }
  }

  // (3) Manual t16 overrides — 'paid_ai' force-include. Manual edge cases
  // attribution hasn't picked up yet.
  for (const [email, cls] of attrByEmail.entries()) {
    if (cls === 'paid_ai') qualifiedLeadEmails.add(email);
  }

  // Helper to check if an email belongs to the qualified pool. Lowercase +
  // trim so closer typos like "  jane.doe@example.com" still match.
  const isPaidAILead = (e: string | null | undefined) =>
    qualifiedLeadEmails.has((e ?? '').toLowerCase().trim());

  // Leads count = qualified leads CREATED in window.
  const leads = qualifiedLeads.filter(
    l => l.date && l.date >= window.from && l.date <= window.to,
  ).length;
  const costPerLead = leads > 0 ? adSpend / leads : null;

  // ── 3. Bookings (paid AI leads only) ─────────────────────────────────────
  // Pat 2026-05-11 (two distinct rules within this section):
  //
  //   Top-of-funnel "Booked Calls":  filtered by date_created — "how many
  //   people scheduled a call in this window." Aligns with ad spend in
  //   the same window so Cost Per Booked Call is mathematically valid
  //   (ad dollar on May 3 → booking event May 3 → both in May bucket).
  //
  //   Call 1 metrics (Showed/No Showed/Cancelled/etc.): filtered by
  //   date_booked_for — "of calls scheduled to happen in this window,
  //   what was the outcome." That's the calendar-state view he asked
  //   for and we'll formalize when we walk through Call 1.
  //
  // Two queries, same underlying table. Volumes are small so this isn't
  // a perf concern.

  // (A) Booked Calls — date_created in window
  // Pat 2026-05-11: "You should never be counting double bookings here.
  // It should only be one per person." Dedupe by lowercase-trimmed email
  // so reschedule chains (which create a new t03 row per reschedule in
  // Calendly) collapse to a single booking per unique person.
  const { data: bookingsCreatedData } = await supa
    .from('t03_bookings')
    .select('email, status')
    .eq('offer', AI_OFFER_LABEL)
    .gte('date_created', window.from)
    .lte('date_created', window.to + 'T23:59:59')
    .limit(50000);
  const bookingsCreated = ((bookingsCreatedData ?? []) as Array<{ status: string | null; email: string | null }>)
    .filter(b => isPaidAILead(b.email));
  const uniqueBookerEmails = new Set<string>();
  for (const b of bookingsCreated) {
    const e = (b.email ?? '').toLowerCase().trim();
    if (e) uniqueBookerEmails.add(e);
  }
  const booked = uniqueBookerEmails.size;
  const leadToBookRate = leads > 0 ? (booked / leads) * 100 : 0;
  const costPerBookedCall = booked > 0 ? adSpend / booked : null;

  // (B) Call 1 metrics — date_booked_for in window AND in the past
  // Pat 2026-05-11 PDF spec (Call 1 — Audit Call section):
  //   "Booked Calls (in the past)" is the validation row at the top.
  //   Calls in the past = date_booked_for < NOW (because future calls
  //   haven't happened yet and shouldn't be in show-rate math).
  //   Then below: Showed / No Showed / Cancelled / Rescheduled / Needs
  //   Review (count + clickable list for inline status updates).
  //   Show Rate % and Cancellation Rate % derived from those.
  //   Dedup by email per the global rule.
  const nowIso = new Date().toISOString();
  const { data: bookingsForData } = await supa
    .from('t03_bookings')
    .select('id, name, email, status, date_booked_for, closer_assigned')
    .eq('offer', AI_OFFER_LABEL)
    .gte('date_booked_for', window.from)
    .lte('date_booked_for', window.to + 'T23:59:59')
    .lt('date_booked_for', nowIso)
    .limit(50000);
  type CallRow = {
    id: string; name: string | null; email: string | null; status: string | null;
    date_booked_for: string | null; closer_assigned: string | null;
  };
  // Pat 2026-05-18: 'Cancelled' was split into two flavours
  // ('Cancelled (by invitee)' = lead pulled the plug, 'Cancelled (by team)' =
  // we disqualified) so funnel analysis can separate the two. The legacy
  // plain 'Cancelled' value is still in t03 for back-compat. All three must
  // count as cancelled here or the funnel math goes out of sync the moment
  // someone uses the new buttons on /h/[token]/needs-review or the main
  // dashboard.
  const CANCELLED_STATUSES = new Set([
    'Cancelled',
    'Cancelled (by invitee)',
    'Cancelled (by team)',
  ]);
  const isCancelled = (s: string | null | undefined) => s != null && CANCELLED_STATUSES.has(s);
  // 'Removed (not a lead)' is the escape hatch for bookings that aren't sales
  // leads at all (test bookings, mis-routed onboarding, internal calls).
  // These rows must NOT appear in any numerator OR denominator on this page —
  // they're a soft-delete, not a status.
  const isRemoved = (s: string | null | undefined) => s === 'Removed (not a lead)';

  const pastBookingsRaw = ((bookingsForData ?? []) as CallRow[])
    .filter(b => isPaidAILead(b.email))
    .filter(b => !isRemoved(b.status));

  // Dedup by email — winning-status rule keeps the "most resolved" outcome
  // per person. A person who rescheduled twice and then showed once counts
  // as 1 person, 1 showed call (not 3).
  // All three cancelled flavours share priority 4 so neither "wins" over the
  // other when an email has both legacy and split rows.
  const STATUS_PRIORITY: Record<string, number> = {
    'Showed': 6, 'No Showed': 5,
    'Cancelled': 4, 'Cancelled (by invitee)': 4, 'Cancelled (by team)': 4,
    'Needs Review': 3, 'Rescheduled': 2, 'PENDING': 1,
  };
  const winnerByEmail = new Map<string, CallRow>();
  for (const b of pastBookingsRaw) {
    const e = (b.email ?? '').toLowerCase().trim();
    if (!e) continue;
    const existing = winnerByEmail.get(e);
    const newScore = STATUS_PRIORITY[b.status ?? ''] ?? 0;
    const oldScore = existing ? (STATUS_PRIORITY[existing.status ?? ''] ?? 0) : -1;
    if (newScore > oldScore) winnerByEmail.set(e, b);
  }
  const pastBookings = Array.from(winnerByEmail.values());

  const callsInPast = pastBookings.length;
  const showed = pastBookings.filter(b => b.status === 'Showed').length;
  const noShowed = pastBookings.filter(b => b.status === 'No Showed').length;
  const cancelled = pastBookings.filter(b => isCancelled(b.status)).length;
  const rescheduled = pastBookings.filter(b => b.status === 'Rescheduled').length;
  const needsReview = pastBookings.filter(b => b.status === 'Needs Review').length;

  // Show rate denominator EXCLUDES Rescheduled (call moved, didn't happen
  // at this slot). Cancellation rate uses the same denominator for
  // consistency — both answer "of expected calls, what % did X happen."
  const showRateDenom = showed + noShowed + cancelled + needsReview;
  const showRate = showRateDenom > 0 ? (showed / showRateDenom) * 100 : 0;
  const cancelRate = showRateDenom > 0 ? (cancelled / showRateDenom) * 100 : 0;
  // Cost per showed call = ad_spend / showed (Pat 2026-05-12).
  // Useful midpoint metric between Call Show Rate and Audit Deposits Sold —
  // tells Pat the unit economics of getting a prospect into a live audit.
  const costPerShowedCall: number | null = showed > 0 ? adSpend / showed : null;

  // Full list of past bookings (all statuses) so the page can render a
  // click-to-drill panel for any Call 1 status row. Each row includes
  // status so the UI can filter client-side based on which row the user
  // clicked.
  const pastBookingsList = pastBookings
    .map(b => ({
      id: b.id,
      name: b.name,
      email: b.email,
      status: b.status,
      date_booked_for: b.date_booked_for,
      closer_assigned: b.closer_assigned,
    }))
    .sort((a, b) => (b.date_booked_for ?? '').localeCompare(a.date_booked_for ?? ''));

  // Legacy field — kept for backward compat with the previous payload shape.
  const needsReviewList = pastBookingsList.filter(b => b.status === 'Needs Review');

  // ── 4. Audit deposits (t30 — source of truth) ───────────────────────────
  // "Deposits sold" still uses audit_date (when the deposit was paid). All
  // open / pending / lost audits get pulled here too. Filtered to paid-AI
  // leads per the dashboard's rule.
  const { data: auditsData } = await supa
    .from('t30_ai_roi_audits')
    .select('id,audit_date,client_name,email,deposit,build_value,cash_collected,contracted_revenue,status,date_closed,deal_id,closer')
    .gte('audit_date', window.from)
    .lte('audit_date', window.to)
    .limit(50000);
  type AuditRow = {
    id: string; audit_date: string; client_name: string | null; email: string | null;
    deposit: number | null; build_value: number | null;
    cash_collected: number | null; contracted_revenue: number | null;
    status: string | null; date_closed: string | null; deal_id: string | null;
    closer: string | null;
  };
  const allAuditsInWindow = (auditsData ?? []) as AuditRow[];
  const audits = allAuditsInWindow.filter(a => isPaidAILead(a.email));
  const auditDepositsSold = audits.length;

  // List form for the UI drill-down. Sorted newest-first by audit_date.
  const auditsList = audits
    .map(a => ({
      id: a.id,
      client_name: a.client_name,
      email: a.email,
      audit_date: a.audit_date,
      deposit: a.deposit,
      status: a.status,
    }))
    .sort((a, b) => (b.audit_date ?? '').localeCompare(a.audit_date ?? ''));

  // ── 4b. Deposits refunded (Pat 2026-05-12) ────────────────────────
  // People who paid the $1k audit deposit, took the audit, then decided
  // not to proceed and got the deposit back. Two-step match:
  //   1. Email match — refund.email == audit.email (precise)
  //   2. Placeholder fallback — when audit.email is a stub like
  //      "placeholder+stefano-narduci@example.com", parse first/last name
  //      from the placeholder and match against t07.name. Catches the
  //      Stefano-style cases where the audit form email and the refund
  //      processor email don't align.
  // Then filter to audits where status ≠ 'Closed' (build refunds belong
  // in the general Refunds row in Costs, not here).
  function placeholderTokens(email: string | null | undefined): { first: string; last: string } | null {
    if (!email || !email.toLowerCase().startsWith('placeholder+')) return null;
    const body = email.split('@')[0].toLowerCase().replace('placeholder+', '');
    const parts = body.split(/[-_]/).filter(p => p.length >= 2);
    if (parts.length < 2) return null;
    return { first: parts[0], last: parts[parts.length - 1] };
  }
  function matchAuditToRefund(refund: { email: string | null; name: string | null }) {
    const re = (refund.email ?? '').toLowerCase().trim();
    if (re) {
      const hit = audits.find(a => (a.email ?? '').toLowerCase().trim() === re);
      if (hit) return hit;
    }
    const rn = (refund.name ?? '').toLowerCase().trim();
    if (!rn) return null;
    // Fallback: scan audits with placeholder emails, name-match against t07.name
    for (const a of audits) {
      const tok = placeholderTokens(a.email) ?? (() => {
        // Also try parsing from client_name when audit has no placeholder email
        const cn = (a.client_name ?? '').toLowerCase().split(/\s+/).filter(p => p.length >= 2);
        if (cn.length < 2) return null;
        return { first: cn[0], last: cn[cn.length - 1] };
      })();
      if (!tok) continue;
      if (rn.includes(tok.first) && rn.includes(tok.last)) return a;
    }
    return null;
  }

  // Pull refunds across a wide window (past 365d ending today) so a refund
  // that happens later than the audit_date still attaches correctly.
  const refundLookbackFrom = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data: refundCandidatesData } = await supa
    .from('t07_income_processors')
    .select('id, email, name, amount, final_amount, date')
    .eq('payment_type', 'refund')
    .gte('date', refundLookbackFrom)
    .limit(50000);

  type RefundRow = { id: string; email: string | null; name: string | null; amount: number | string | null; final_amount: number | string | null; date: string | null };
  const refundsByAuditId = new Map<string, { count: number; amount: number; details: Array<{ refund_id: string; refund_date: string | null; refund_amount: number }> }>();
  for (const r of (refundCandidatesData ?? []) as RefundRow[]) {
    const matched = matchAuditToRefund(r);
    if (!matched) continue;
    if (matched.status === 'Closed') continue; // build refund — out of scope here
    const amount = Math.abs(Number(r.final_amount ?? r.amount ?? 0));
    const ex = refundsByAuditId.get(matched.id) ?? { count: 0, amount: 0, details: [] };
    ex.count += 1;
    ex.amount += amount;
    ex.details.push({ refund_id: r.id, refund_date: r.date, refund_amount: amount });
    refundsByAuditId.set(matched.id, ex);
  }

  const depositsRefundedAmount = Array.from(refundsByAuditId.values()).reduce((s, x) => s + x.amount, 0);
  const depositsRefundedCount = refundsByAuditId.size;
  const depositsRefundedList = audits
    .filter(a => refundsByAuditId.has(a.id))
    .map(a => {
      const r = refundsByAuditId.get(a.id)!;
      return {
        audit_id: a.id,
        client_name: a.client_name,
        email: a.email,
        audit_date: a.audit_date,
        deposit: a.deposit,
        status: a.status,
        refund_amount: r.amount,
        refund_date: r.details.sort((x, y) => (y.refund_date ?? '').localeCompare(x.refund_date ?? ''))[0]?.refund_date ?? null,
      };
    })
    .sort((a, b) => (b.refund_date ?? '').localeCompare(a.refund_date ?? ''));

  // Unattributed AI deposits — t30 rows in the window whose email is NOT
  // yet classified as paid_ai or organic. These bypass the counter but
  // surface in the review panel so Pat can tag them. Once tagged, they
  // either join the paid-AI pool (count next refresh) or get dismissed.
  //
  // Email-keyed overrides (Pat 2026-05-12) — no more lead_id lookup
  // ambiguity. We just check attrByEmail directly.
  const unattributedDeposits = allAuditsInWindow
    .filter(a => {
      const e = (a.email ?? '').toLowerCase().trim();
      if (!e) return false;
      // Already counted in the paid pool → exclude
      if (qualifiedLeadEmails.has(e)) return false;
      // Manually dismissed as organic → exclude
      if (attrByEmail.get(e) === 'organic') return false;
      return true;
    })
    .map(a => ({
      audit_id: a.id,
      lead_id: null as string | null,   // legacy field kept for backward compat
      client_name: a.client_name,
      email: a.email,
      audit_date: a.audit_date,
      deposit: a.deposit,
      status: a.status,
    }))
    .sort((a, b) => (b.audit_date ?? '').localeCompare(a.audit_date ?? ''));
  // Gross deposit cash = sum of deposit values for all audits in window.
  // Pat 2026-05-12: Deposit Cash displayed should be NET (minus deposits
  // refunded). Total Cash Collected in Revenue section keeps using the
  // existing refundsTotal subtraction, so no double-counting downstream.
  const depositCashGross = audits.reduce(
    (s: number, a: { deposit: number | null }) => s + Number(a.deposit ?? INPUTS.defaultDepositPrice),
    0,
  );
  const depositCash = Math.max(0, depositCashGross - depositsRefundedAmount);
  const avgDepositPrice = auditDepositsSold > 0 ? depositCashGross / auditDepositsSold : 0;
  const depositCloseRate = showed > 0 ? (auditDepositsSold / showed) * 100 : 0;

  // ── 5. Full builds closed (CASH VIEW — by t30.date_closed) ──────────────
  // Pat 2026-05-11: "log people closing on the exact date they actually
  // close (when they pay) for the build, not the audit date." So closed-
  // build cash is filtered by date_closed in the window, not audit_date.
  // This means an audit from April that closes in May correctly counts as
  // May revenue. Old behavior systematically under-reported recent windows
  // because a 3-week cycle put closes in a different bucket than the audit.
  const { data: closedAuditsData } = await supa
    .from('t30_ai_roi_audits')
    .select('id,audit_date,client_name,email,deposit,build_value,cash_collected,contracted_revenue,date_closed,deal_id,closer')
    .eq('status', 'Closed')
    .gte('date_closed', window.from)
    .lte('date_closed', window.to)
    .limit(50000);
  type ClosedAudit = {
    id: string; audit_date: string | null; client_name: string | null; email: string | null;
    deposit: number | null; build_value: number | null;
    cash_collected: number | null; contracted_revenue: number | null;
    date_closed: string | null; deal_id: string | null;
    closer: string | null;  // For per-closer breakdowns (Pat 2026-05-12)
  };
  const closedAudits: ClosedAudit[] = ((closedAuditsData ?? []) as ClosedAudit[])
    .filter(a => isPaidAILead(a.email));

  // Pat 2026-05-12: t06_deals_closed is canonical for build closes.
  // Some paid-AI prospects (e.g. Mike D'Eri) go straight from a Facebook
  // ad to a $15k build WITHOUT first paying a $1k audit deposit — meaning
  // they never get a t30 row. Without this merge, they silently miss from
  // Full Builds Closed even though they're real paid-AI closes.
  //
  // Pull AI Build NEW closes from t06 in window. Append any that don't
  // already have a matching t30 row (by deal_id or email) AS synthetic
  // ClosedAudit entries. Synthetic entries have audit_date=null so the
  // sales-cycle math falls through to t01.date (lead opt-in) and the
  // deposit field is 0 since we don't have a t30 deposit form for them.
  const { data: t06AiBuildsData } = await supa
    .from('t06_deals_closed')
    .select('id,name,email,date_closed,cash_collected,contracted_revenue,closer')
    .eq('offer', 'AI Agent Build (Done For You)')
    .eq('deal_type', 'new')
    .gte('date_closed', window.from)
    .lte('date_closed', window.to)
    .limit(50000);
  const t30CloseDealIds = new Set(
    closedAudits.map(a => a.deal_id).filter((d): d is string => !!d),
  );
  const t30CloseEmails = new Set(
    closedAudits.map(a => (a.email ?? '').toLowerCase().trim()).filter(Boolean),
  );
  type T06Closure = {
    id: string; name: string | null; email: string | null; closer: string | null;
    date_closed: string | null;
    cash_collected: number | string | null; contracted_revenue: number | string | null;
  };
  const t06Rows = (t06AiBuildsData ?? []) as T06Closure[];
  // Email → t06 closer map. Used later to enrich t30 closedAudits whose
  // t30.closer is null but t06 (joined by email) has a closer recorded.
  const t06CloserByEmail = new Map<string, string>();
  for (const t of t06Rows) {
    const ek = (t.email ?? '').toLowerCase().trim();
    if (ek && t.closer) t06CloserByEmail.set(ek, t.closer);
  }
  for (const t of t06Rows) {
    const emailKey = (t.email ?? '').toLowerCase().trim();
    if (!emailKey || !isPaidAILead(emailKey)) continue;
    if (t30CloseDealIds.has(t.id)) continue;
    if (t30CloseEmails.has(emailKey)) continue;
    closedAudits.push({
      id: `synthetic-${t.id}`,
      audit_date: null,
      client_name: t.name,
      email: t.email,
      deposit: 0,
      build_value: Number(t.contracted_revenue ?? 0),
      cash_collected: Number(t.cash_collected ?? 0),
      contracted_revenue: Number(t.contracted_revenue ?? 0),
      date_closed: t.date_closed,
      deal_id: t.id,
      closer: t.closer,
    });
  }
  // Enrich t30-sourced closes with t06.closer when t30.closer is missing.
  for (const a of closedAudits) {
    if (a.closer) continue;
    const ek = (a.email ?? '').toLowerCase().trim();
    const fromT06 = ek ? t06CloserByEmail.get(ek) : null;
    if (fromT06) a.closer = fromT06;
  }
  const fullBuildsClosed = closedAudits.length;

  // ── Per-closer breakdowns (Pat 2026-05-12) ──────────────────────
  // Two drilldowns exposed in the UI:
  //   1. Under Call Show Rate → show rate per closer
  //   2. Under Full Build Close Rate → close rate + cash per call per closer
  //
  // For the close-rate denominator at the closer level, we use the
  // closer's Call 1 showed count (paid-AI past bookings). That's the
  // "closer's audit calls" — the natural denominator for "of calls this
  // closer took, what % closed?" It avoids the complicated onboarding-
  // attended-per-closer attribution and is what closers usually care
  // about when comparing themselves to each other.
  // Canonical key collapses every variant of the same closer to a single
  // string. Examples:
  //   "jordan.avery@acme.example.com" → "jordan shaw"
  //   "Jordan Avery"                     → "jordan shaw"
  //   "jordan shaw"                     → "jordan shaw"
  // Without this, t06.closer (often a Slack-parsed name like "jordan shaw")
  // and t30.closer (often an email) appear as two different rows even
  // though they're the same person. Pat flagged 2026-05-12.
  function normalizeCloserKeyRaw(s: string | null | undefined): string | null {
    if (!s) return null;
    let v = s.toLowerCase().trim();
    v = v.replace(/@acme\.example\.com$/, '');
    v = v.replace(/[._-]/g, ' ').replace(/\s+/g, ' ').trim();
    return v.length > 0 ? v : null;
  }

  // Pat 2026-05-17: "Casey" (from one source) and "Casey Morgan"
  // (from another) were appearing as two rows in the deposit close
  // rate breakdown — same person, different sources. Build an alias
  // map from ALL closer strings in this query's data, then collapse
  // single-token names to their unique multi-token canonical when one
  // exists. Two real Daniels would prevent the collapse (safe).
  const allCloserStringsForAlias: Array<string | null | undefined> = [
    ...((audits ?? []) as Array<{ closer: string | null }>).map(a => a.closer),
    ...((closedAudits ?? []) as Array<{ closer: string | null }>).map(a => a.closer),
    ...((t06Rows ?? []) as Array<{ closer: string | null }>).map(t => t.closer),
  ];
  const closerAliasMap: Map<string, string> = (() => {
    const norms = new Set<string>();
    for (const s of allCloserStringsForAlias) {
      const n = normalizeCloserKeyRaw(s);
      if (n) norms.add(n);
    }
    const aliases = new Map<string, string>();
    const singles = Array.from(norms).filter(n => !n.includes(' '));
    const multis = Array.from(norms).filter(n => n.includes(' '));
    for (const s of singles) {
      const matches = multis.filter(m => m.startsWith(s + ' '));
      if (matches.length === 1) aliases.set(s, matches[0]);
    }
    return aliases;
  })();

  function normalizeCloserKey(s: string | null | undefined): string | null {
    const n = normalizeCloserKeyRaw(s);
    if (!n) return null;
    return closerAliasMap.get(n) ?? n;
  }
  function closerPretty(key: string): string {
    return key
      .split(/\s+/)
      .filter(Boolean)
      .map(p => p[0].toUpperCase() + p.slice(1))
      .join(' ');
  }

  type ClosersCall1Stats = {
    closer: string; label: string;
    showed: number; noShowed: number; cancelled: number;
    rescheduled: number; needsReview: number;
    showRate: number;    // percent — showed / (showed + noShowed + cancelled + needsReview)
    cancelRate: number;  // percent — cancelled / (same denom)
  };
  type ClosersCall2Stats = {
    closer: string; label: string;
    showed: number;  // their Call 1 showed (denominator)
    closed: number; cashCollected: number;
    closeRate: number;     // closed / showed, %
    cashPerCall: number;   // cashCollected / showed
  };

  // Call 1: group pastBookings by closer_assigned.
  const call1ByCloser = new Map<string, ClosersCall1Stats>();
  for (const b of pastBookings) {
    const key = normalizeCloserKey(b.closer_assigned);
    if (!key) continue;
    let row = call1ByCloser.get(key);
    if (!row) {
      row = { closer: key, label: closerPretty(key), showed: 0, noShowed: 0, cancelled: 0, rescheduled: 0, needsReview: 0, showRate: 0, cancelRate: 0 };
      call1ByCloser.set(key, row);
    }
    if (b.status === 'Showed') row.showed += 1;
    else if (b.status === 'No Showed') row.noShowed += 1;
    else if (isCancelled(b.status)) row.cancelled += 1;
    else if (b.status === 'Rescheduled') row.rescheduled += 1;
    else if (b.status === 'Needs Review') row.needsReview += 1;
  }
  for (const row of call1ByCloser.values()) {
    const denom = row.showed + row.noShowed + row.cancelled + row.needsReview;
    row.showRate = denom > 0 ? (row.showed / denom) * 100 : 0;
    row.cancelRate = denom > 0 ? (row.cancelled / denom) * 100 : 0;
  }
  const closersCall1Breakdown: ClosersCall1Stats[] = Array.from(call1ByCloser.values())
    .filter(r => (r.showed + r.noShowed + r.cancelled + r.needsReview + r.rescheduled) > 0)
    .sort((a, b) => b.showed - a.showed);

  // Call 2: group closedAudits by closer, then enrich with Call 1 showed
  // count for the same closer to derive close rate + cash-per-call.
  type ClosesAgg = { closed: number; cashCollected: number };
  const closesByCloser = new Map<string, ClosesAgg>();
  for (const a of closedAudits) {
    const key = normalizeCloserKey(a.closer);
    if (!key) continue;
    const cur = closesByCloser.get(key) ?? { closed: 0, cashCollected: 0 };
    cur.closed += 1;
    cur.cashCollected += Number(a.cash_collected ?? 0);
    closesByCloser.set(key, cur);
  }
  // Per-closer Call 2 attended (Pat 2026-05-12 fix):
  //   Previous denominator used Call 1 (audit) showed — wrong. The right
  //   denominator is "audits this closer engaged past the deposit/audit
  //   step" — approximated by t30.status in (Closed, Didn't Close - Lost
  //   Deal, Call Taken - Follow Up). Then floor at closes (closes imply
  //   attended, matching the overall close-rate floor).
  const PAST_DEPOSIT_STATUSES = new Set([
    'Closed',
    "Didn't Close - Lost Deal",
    'Call Taken - Follow Up',
  ]);
  const call2AttendedByCloser = new Map<string, number>();
  for (const a of audits) {
    if (!a.status || !PAST_DEPOSIT_STATUSES.has(a.status)) continue;
    const key = normalizeCloserKey(a.closer);
    if (!key) continue;
    call2AttendedByCloser.set(key, (call2AttendedByCloser.get(key) ?? 0) + 1);
  }
  for (const [key, agg] of closesByCloser.entries()) {
    const cur = call2AttendedByCloser.get(key) ?? 0;
    if (agg.closed > cur) call2AttendedByCloser.set(key, agg.closed);
  }

  const allCloserKeys = new Set<string>([
    ...Array.from(call1ByCloser.keys()),
    ...Array.from(closesByCloser.keys()),
    ...Array.from(call2AttendedByCloser.keys()),
  ]);
  // Audit Deposit Close Rate per closer (Pat 2026-05-12).
  //   Closer's deposits taken / closer's showed calls.
  // Deposits attributed via t30.closer (the audit form). Same key
  // normalisation as Call 1/2 so the merged map keys line up.
  type ClosersDepositStats = {
    closer: string; label: string;
    showed: number; deposits: number;
    depositCloseRate: number;  // percent
  };
  const depositsByCloser = new Map<string, number>();
  for (const a of audits) {
    const key = normalizeCloserKey(a.closer);
    if (!key) continue;
    depositsByCloser.set(key, (depositsByCloser.get(key) ?? 0) + 1);
  }
  const allCloserKeysForDeposits = new Set<string>([
    ...Array.from(call1ByCloser.keys()),
    ...Array.from(depositsByCloser.keys()),
  ]);
  const closersDepositBreakdown: ClosersDepositStats[] = Array.from(allCloserKeysForDeposits).map(key => {
    const showed = call1ByCloser.get(key)?.showed ?? 0;
    const deposits = depositsByCloser.get(key) ?? 0;
    return {
      closer: key,
      label: closerPretty(key),
      showed,
      deposits,
      depositCloseRate: showed > 0 ? (deposits / showed) * 100 : 0,
    };
  })
    .filter(r => r.showed + r.deposits > 0)
    .sort((a, b) => b.deposits - a.deposits || b.showed - a.showed);

  const closersCall2Breakdown: ClosersCall2Stats[] = Array.from(allCloserKeys).map(key => {
    const attended = call2AttendedByCloser.get(key) ?? 0;
    const c2 = closesByCloser.get(key) ?? { closed: 0, cashCollected: 0 };
    return {
      closer: key,
      label: closerPretty(key),
      showed: attended,  // Call 2 (onboarding) attended — NOT Call 1 audit showed
      closed: c2.closed,
      cashCollected: c2.cashCollected,
      closeRate: attended > 0 ? (c2.closed / attended) * 100 : 0,
      cashPerCall: attended > 0 ? c2.cashCollected / attended : 0,
    };
  })
    .filter(r => r.showed + r.closed > 0)
    .sort((a, b) => b.closed - a.closed || b.showed - a.showed);

  // Full Build Close Rate denominator (Pat 2026-05-12):
  //   "If 3 onboarding attended and 3 closed, close rate should be 100%."
  //
  // Funnel narrative: deposit → onboarding booked → attended → closed.
  // The close rate measures the LAST stage conversion, so the right
  // denominator is onboardingCallsAttended, not auditDepositsSold.
  // Projection formula already uses onboarding_calls_attended; this
  // aligns the actual side.
  //
  // The actual close-rate computation now happens further down (after
  // the onboarding block computes onboardingCallsAttended). Declared
  // here as `let` so the let-binding name stays stable for the payload.
  let fullBuildCloseRate = 0;

  // Average sales cycle length (Pat 2026-05-12 revised):
  //   "Sales cycle length wouldn't be from the audit day — it would be
  //    from the day they opted in on an ad or were created in the CRM
  //    to when they actually closed."
  //
  // So the start anchor is t01_leads.date (the earliest record we have
  // of them entering the system), not t30.audit_date.
  //
  // Implementation: for each closed audit, look up the email in t01,
  // take the earliest matching lead date (in case of stubs + reals),
  // and compute days from that to t30.date_closed. Falls back to
  // audit_date if no t01 row exists (e.g. placeholder-email audits).
  let avgSalesCycleDays: number | null = null;
  {
    const closedAuditEmails = closedAudits
      .map(a => (a.email ?? '').toLowerCase().trim())
      .filter(Boolean);
    const earliestLeadDateByEmail = new Map<string, string>();
    if (closedAuditEmails.length > 0) {
      const { data: leadDates } = await supa
        .from('t01_leads')
        .select('email, date')
        .in('email', closedAuditEmails)
        .limit(50000);
      for (const l of (leadDates ?? []) as Array<{ email: string | null; date: string | null }>) {
        if (!l.email || !l.date) continue;
        const key = l.email.toLowerCase().trim();
        const existing = earliestLeadDateByEmail.get(key);
        if (!existing || l.date < existing) {
          earliestLeadDateByEmail.set(key, l.date);
        }
      }
    }

    const validCycles: number[] = [];
    for (const a of closedAudits) {
      if (!a.date_closed) continue;
      const emailKey = (a.email ?? '').toLowerCase().trim();
      const startStr = earliestLeadDateByEmail.get(emailKey) ?? a.audit_date;
      if (!startStr) continue;
      const start = new Date(startStr).getTime();
      const end = new Date(a.date_closed).getTime();
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      const days = (end - start) / (1000 * 60 * 60 * 24);
      // Sanity guard: if the dates are inverted skip rather than
      // negative-poisoning the mean.
      if (days < 0) continue;
      validCycles.push(days);
    }
    if (validCycles.length > 0) {
      avgSalesCycleDays = validCycles.reduce((s, n) => s + n, 0) / validCycles.length;
    }
  }

  // ── 5c. Onboarding calls (Pat 2026-05-12) ──────────────────────────
  // Calendly = source of truth for BOOKED.
  //   Pull events of the "Pro Plan - AI Build Onboarding Call" event type
  //   (Calendly link the prospect uses after deposit). Filter to paid-AI
  //   invitee emails. inviteeStatus='active' = booked. ='canceled' = no
  //   longer booked (UI shows them separately for transparency).
  //
  // t04_call_recordings (Fathom-synced) = source of truth for ATTENDED.
  //   For each active onboarding booking, look for a t04 row whose
  //   prospect name matches the invitee name AND call_date is within
  //   ±1 day of the booking's start_time. If a match exists → attended.
  //
  // Show Rate = attended / booked.
  let onboardingCallsBooked = 0;
  let onboardingCallsAttended = 0;
  let onboardingNoShowed = 0;
  let onboardingCancelled = 0;
  let onboardingRescheduled = 0;
  let onboardingNeedsReview = 0;
  let onboardingShowRate: number | null = null;
  type OnboardingStatus =
    | 'Showed' | 'No Showed' | 'Cancelled' | 'Rescheduled'
    | 'Needs Review' | 'Pending' | 'Cancelled (by invitee)';
  const onboardingBookingsList: Array<{
    event_uri: string;
    invitee_name: string; invitee_email: string;
    start_time: string;
    classification: OnboardingStatus;
    auto_attended: boolean;          // did Fathom auto-detect?
    manual_override: string | null;  // 'Showed'/'No Showed'/'Cancelled'/'Rescheduled' if set
  }> = [];

  const calendlyToken = process.env.CALENDLY_TOKEN;
  if (calendlyToken) {
    try {
      // Pat 2026-05-12 (tighter onboarding scope):
      //   "We're only looking for people that actually paid the deposit
      //    from ads. The easiest way is to look at people who bought a
      //    deposit, because we know they came from ads for sure."
      //
      // The previous filter (isPaidAILead) included any GHL lead tagged
      // paid-FB-AI, even if they never paid a deposit. That let randos
      // like Richard Newnes and Mike D'Eri leak into the onboarding list
      // because they booked on the link without ever paying $1k.
      //
      // New scope: invitee email must match a t30 row (any time — an audit
      // from April with an onboarding call in May still counts) AND that
      // t30 row's email must be in the paid-AI pool (so Britt-style
      // manually-tagged organic deposits stay excluded).
      const { data: allTimeAuditsData } = await supa
        .from('t30_ai_roi_audits')
        .select('email')
        .limit(50000);
      const depositorEmails = new Set<string>();
      for (const a of (allTimeAuditsData ?? []) as Array<{ email: string | null }>) {
        const e = (a.email ?? '').toLowerCase().trim();
        if (e && isPaidAILead(e)) depositorEmails.add(e);
      }

      const rawOnboardings = await fetchAiOnboardingBookings(
        calendlyToken,
        window.from,
        window.to,
      );
      const onboardingsByDepositors = rawOnboardings.filter(b =>
        depositorEmails.has(b.inviteeEmail.toLowerCase().trim()),
      );

      // Dedup by email — keep the booking with the latest start_time per
      // person. Pat 2026-05-12: "If somebody is booked twice, always
      // bias towards the date furthest in the future. That probably means
      // they had to reschedule. We shouldn't see the same person twice."
      // Richard Newnes booked 5/2 then rescheduled to 5/11; Luke had a
      // same-day double. After dedup, each person shows once with their
      // most-recent slot.
      const dedupByEmail = new Map<string, typeof onboardingsByDepositors[number]>();
      for (const b of onboardingsByDepositors) {
        const key = b.inviteeEmail.toLowerCase().trim();
        const existing = dedupByEmail.get(key);
        if (!existing || new Date(b.startTime).getTime() > new Date(existing.startTime).getTime()) {
          dedupByEmail.set(key, b);
        }
      }
      const paidOnboardings = Array.from(dedupByEmail.values());

      // Pull manual onboarding status overrides
      const { data: onboardingOverrideRows } = await supa
        .from('t16_overrides')
        .select('row_id, corrected')
        .eq('table_name', 'onboarding_status')
        .eq('field', 'manual_status')
        .limit(50000);
      const manualByEventUri = new Map<string, string>();
      for (const r of (onboardingOverrideRows ?? []) as Array<{ row_id: string; corrected: string }>) {
        manualByEventUri.set(r.row_id, r.corrected);
      }

      // Pull t04 rows in a slightly-wider window for attendance matching
      const t04From = window.from;
      const t04To = new Date(new Date(window.to).getTime() + 36 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const { data: t04Rows } = await supa
        .from('t04_call_recordings')
        .select('prospect_name, call_date, call_title')
        .gte('call_date', t04From)
        .lte('call_date', t04To)
        .limit(50000);
      type T04Row = { prospect_name: string | null; call_date: string | null; call_title: string | null };

      function nameTokens(s: string): string[] {
        return s.toLowerCase().split(/\s+/).filter(t => t.length >= 3);
      }
      function attendanceMatch(bookerName: string, startTime: string): boolean {
        if (!t04Rows || t04Rows.length === 0) return false;
        const bookerTokens = nameTokens(bookerName);
        if (bookerTokens.length === 0) return false;
        const bookedAt = new Date(startTime).getTime();
        const WINDOW_MS = 36 * 60 * 60 * 1000;
        for (const r of (t04Rows ?? []) as T04Row[]) {
          const recName = (r.prospect_name ?? '').toLowerCase();
          if (!recName) continue;
          const recDate = r.call_date ? new Date(r.call_date).getTime() : NaN;
          if (!Number.isFinite(recDate)) continue;
          if (Math.abs(recDate - bookedAt) > WINDOW_MS) continue;
          const lastTok = bookerTokens[bookerTokens.length - 1];
          if (recName.includes(lastTok)) return true;
        }
        return false;
      }

      const nowMs = Date.now();
      for (const b of paidOnboardings) {
        const autoAttended = attendanceMatch(b.inviteeName, b.startTime);
        const manual = manualByEventUri.get(b.eventUri) ?? null;
        const startMs = new Date(b.startTime).getTime();
        const isFuture = startMs > nowMs;

        // Classification waterfall:
        //   1. Manual override wins
        //   2. Invitee canceled in Calendly → Cancelled (by invitee)
        //   3. Fathom auto-detected attendance → Showed
        //   4. Past meeting, no recording → Needs Review (manual classify needed)
        //   5. Future meeting → Pending (don't count in show rate yet)
        let classification: OnboardingStatus;
        if (manual === 'Showed' || manual === 'No Showed' || manual === 'Cancelled' || manual === 'Rescheduled') {
          classification = manual as OnboardingStatus;
        } else if (b.inviteeStatus === 'canceled') {
          classification = 'Cancelled (by invitee)';
        } else if (autoAttended) {
          classification = 'Showed';
        } else if (isFuture) {
          classification = 'Pending';
        } else {
          classification = 'Needs Review';
        }

        onboardingBookingsList.push({
          event_uri: b.eventUri,
          invitee_name: b.inviteeName,
          invitee_email: b.inviteeEmail,
          start_time: b.startTime,
          classification,
          auto_attended: autoAttended,
          manual_override: manual,
        });

        // Booked = any non-Pending count (the meeting has happened or
        // been cancelled outright). Pending future meetings aren't
        // counted yet; they'll roll in once the start_time passes.
        if (classification !== 'Pending') onboardingCallsBooked += 1;
        if (classification === 'Showed') onboardingCallsAttended += 1;
        if (classification === 'No Showed') onboardingNoShowed += 1;
        if (classification === 'Cancelled' || classification === 'Cancelled (by invitee)') onboardingCancelled += 1;
        if (classification === 'Rescheduled') onboardingRescheduled += 1;
        if (classification === 'Needs Review') onboardingNeedsReview += 1;
      }

      // Show Rate denom = Showed + No Showed + Cancelled + Needs Review
      // (matches Call 1's denominator — excludes Pending and Rescheduled).
      const denom = onboardingCallsAttended + onboardingNoShowed + onboardingCancelled + onboardingNeedsReview;
      onboardingShowRate = denom > 0 ? (onboardingCallsAttended / denom) * 100 : null;
    } catch (e) {
      console.error('[ai-funnel] onboarding fetch failed:', e);
    }
  }

  // Pat 2026-05-12: "If you have somebody as closed, that means
  // they attended their onboarding call. Close rate can never be 150%."
  //
  // Reality: some closes happen without a Fathom-detectable onboarding
  // recording (e.g. Mike D'Eri went straight from a paid FB ad to a
  // $15k build with no Calendly onboarding booking). The dashboard
  // would compute closed/attended = 3/2 = 150% which is logically
  // impossible.
  //
  // Resolution: floor onboardingCallsAttended at fullBuildsClosed. The
  // delta is real — those closes happened, they implicitly count as
  // attended even when our Fathom-match is blind to them. Recompute
  // show rate with the floored numerator so the panel is internally
  // consistent.
  if (fullBuildsClosed > onboardingCallsAttended) {
    onboardingCallsAttended = fullBuildsClosed;
    const denom = onboardingCallsAttended + onboardingNoShowed + onboardingCancelled + onboardingNeedsReview;
    onboardingShowRate = denom > 0 ? (onboardingCallsAttended / denom) * 100 : null;
  }

  // Now compute the build close rate (capped at 100% by the floor above).
  // Fallback chain:
  //   1. onboardingCallsAttended > 0 → closed / attended
  //   2. else auditDepositsSold > 0  → closed / deposits (legacy)
  //   3. else 0
  if (onboardingCallsAttended > 0) {
    fullBuildCloseRate = (fullBuildsClosed / onboardingCallsAttended) * 100;
  } else if (auditDepositsSold > 0) {
    fullBuildCloseRate = (fullBuildsClosed / auditDepositsSold) * 100;
  } else {
    fullBuildCloseRate = 0;
  }

  // Join t30 → t06 by deal_id (the new FK from migration 0035). Email
  // fallback kept for any closed audits whose deal_id didn't get
  // backfilled (e.g. closer typo'd email in #new-clients).
  const dealIds = closedAudits
    .map((a: { deal_id: string | null }) => a.deal_id)
    .filter((d: string | null): d is string => !!d);
  const fallbackEmails = closedAudits
    .filter((a: { deal_id: string | null; email: string | null }) => !a.deal_id && a.email)
    .map((a: { email: string | null }) => (a.email ?? '').toLowerCase().trim())
    .filter((e: string) => !!e);

  const t06ById = new Map<string, { cash: number; contracted: number }>();
  if (dealIds.length > 0) {
    const { data: t06ByIdRows } = await supa
      .from('t06_deals_closed')
      .select('id,cash_collected,contracted_revenue')
      .in('id', dealIds)
      .limit(50000);
    for (const r of (t06ByIdRows ?? []) as Array<{
      id: string; cash_collected: number | string | null; contracted_revenue: number | string | null;
    }>) {
      t06ById.set(r.id, {
        cash: Number(r.cash_collected ?? 0),
        contracted: Number(r.contracted_revenue ?? 0),
      });
    }
  }
  const t06ByEmail = new Map<string, { cash: number; contracted: number }>();
  if (fallbackEmails.length > 0) {
    const { data: t06EmailRows } = await supa
      .from('t06_deals_closed')
      .select('email,cash_collected,contracted_revenue')
      .in('email', fallbackEmails);
    for (const r of (t06EmailRows ?? []) as Array<{
      email: string | null; cash_collected: number | string | null; contracted_revenue: number | string | null;
    }>) {
      const k = (r.email ?? '').toLowerCase().trim();
      if (!k) continue;
      const existing = t06ByEmail.get(k) ?? { cash: 0, contracted: 0 };
      existing.cash += Number(r.cash_collected ?? 0);
      existing.contracted += Number(r.contracted_revenue ?? 0);
      t06ByEmail.set(k, existing);
    }
  }

  let buildCashIncludingDeposit = 0;
  let totalContractValue = 0;
  let unlinkedCount = 0;
  const buildsClosedList: Array<{
    audit_id: string;
    client_name: string | null;
    email: string | null;
    date_closed: string | null;
    cash_collected: number;
    contracted_revenue: number;
    deposit: number;
    payment_plan_ar: number;
    deal_id: string | null;
  }> = [];
  for (const a of closedAudits as Array<{
    id: string; date_closed: string | null; client_name: string | null;
    deal_id: string | null; email: string | null;
    deposit: number | null; build_value: number | null;
    cash_collected: number | null; contracted_revenue: number | null;
  }>) {
    // Resolution order: deal_id (best) → email fallback → t30 inline → defaults.
    let t06: { cash: number; contracted: number } | undefined;
    if (a.deal_id) {
      t06 = t06ById.get(a.deal_id);
    } else {
      const emailKey = (a.email ?? '').toLowerCase().trim();
      t06 = t06ByEmail.get(emailKey);
      if (!t06) unlinkedCount += 1;
    }

    const cashCollected = t06?.cash
      || Number(a.cash_collected ?? 0)
      || Number(a.deposit ?? 0);
    const contractValue = t06?.contracted
      || Number(a.contracted_revenue ?? 0)
      || Number(a.build_value ?? INPUTS.defaultBuildPrice);
    const deposit = Number(a.deposit ?? INPUTS.defaultDepositPrice);

    buildCashIncludingDeposit += cashCollected;
    totalContractValue += contractValue;

    buildsClosedList.push({
      audit_id: a.id,
      client_name: a.client_name,
      email: a.email,
      date_closed: a.date_closed,
      cash_collected: cashCollected,
      contracted_revenue: contractValue,
      deposit,
      payment_plan_ar: Math.max(0, contractValue - cashCollected),
      deal_id: a.deal_id,
    });
  }
  // Newest close first
  buildsClosedList.sort((a, b) => (b.date_closed ?? '').localeCompare(a.date_closed ?? ''));

  const closedDepositTotal = closedAudits.reduce(
    (s: number, a: { deposit: number | null }) => s + Number(a.deposit ?? INPUTS.defaultDepositPrice),
    0,
  );
  const buildUpfrontNetOfDeposit = Math.max(0, buildCashIncludingDeposit - closedDepositTotal);
  const paymentPlanAR = Math.max(0, totalContractValue - buildCashIncludingDeposit);
  const avgBuildPrice = fullBuildsClosed > 0 ? totalContractValue / fullBuildsClosed : 0;

  // ── 5b. Refunds (t07 — payment_type='refund') ──────────────────────────
  // Pat 2026-05-11: "refunds are in income processors t07 ... times
  // where people get refunded $1k deposit if they don't end up moving
  // forward." Pull refunds in the window whose email matches any AI t30
  // row (closed or otherwise) and subtract from cash totals.
  const allAIEmails = new Set<string>([
    ...(audits as Array<{ email: string | null }>)
      .map(a => (a.email ?? '').toLowerCase().trim())
      .filter(Boolean),
    ...(closedAudits as Array<{ email: string | null }>)
      .map(a => (a.email ?? '').toLowerCase().trim())
      .filter(Boolean),
  ]);

  let refundsTotal = 0;
  if (allAIEmails.size > 0) {
    const { data: refundRows } = await supa
      .from('t07_income_processors')
      .select('email,final_amount,amount')
      .eq('payment_type', 'refund')
      .gte('date', window.from)
      .lte('date', window.to)
      .in('email', Array.from(allAIEmails))
      .limit(50000);
    for (const r of (refundRows ?? []) as Array<{
      final_amount: number | string | null; amount: number | string | null;
    }>) {
      // Refunds in t07 are stored as positive numbers with payment_type='refund'.
      // We treat them as a deduction from cash collected.
      const v = Number(r.final_amount ?? r.amount ?? 0);
      refundsTotal += Math.abs(v);
    }
  }

  // ── 6. Summary economics ────────────────────────────────────────────────
  // Cash collected breakdown (no double-counting):
  //   Deposits-only (audits not yet closed) + total cash on closed audits.
  //   Refunds subtracted at the end.
  const openAuditsDepositCash = audits
    .filter((a: { status: string | null }) => a.status !== 'Closed')
    .reduce((s: number, a: { deposit: number | null }) => s + Number(a.deposit ?? INPUTS.defaultDepositPrice), 0);
  const grossCash = openAuditsDepositCash + buildCashIncludingDeposit;
  const totalCashCollected = grossCash - refundsTotal;

  const salesTeamComp = totalCashCollected * (INPUTS.salesTeamCompPct / 100);
  const totalCosts = adSpend + salesTeamComp;
  // Pat 2026-05-11: this is Marketing Contribution Margin, NOT real
  // net profit. Excludes fulfillment, software, Stripe fees, base salaries.
  // UI labels it accordingly with a tooltip.
  const marketingContributionMargin = totalCashCollected - totalCosts;
  const roasCash = adSpend > 0 ? totalCashCollected / adSpend : null;
  const roasContractValue = adSpend > 0 ? (totalCashCollected + paymentPlanAR) / adSpend : null;
  const netMarginPct = totalCashCollected > 0 ? (marketingContributionMargin / totalCashCollected) * 100 : null;
  const costPerDeposit = auditDepositsSold > 0 ? adSpend / auditDepositsSold : null;
  const costPerFullBuild = fullBuildsClosed > 0 ? adSpend / fullBuildsClosed : null;
  const avgCashPerShowedCall = showed > 0 ? totalCashCollected / showed : null;
  const avgCashPerDeposit = auditDepositsSold > 0 ? totalCashCollected / auditDepositsSold : null;

  // ── 7. Status pipeline (for visibility into the funnel state) ───────────
  const statusPipeline: Record<string, number> = {};
  for (const a of audits as Array<{ status: string | null }>) {
    const s = a.status || 'Unknown';
    statusPipeline[s] = (statusPipeline[s] ?? 0) + 1;
  }

  // ── 8. Manual actual overrides (Pat 2026-05-11) ─────────────────────
  // Pull every t16_overrides row tagged 'ai_funnel_actual' for the months
  // covered by the window. When the window is a single month, that's just
  // one month. When it spans multiple months, we sum/avg the overrides the
  // same way the projection endpoint does — additive metrics sum, intrinsic
  // metrics (rates, prices) get weighted-averaged by day overlap.
  function monthsCovered(from: string, to: string): string[] {
    const [yF, mF, dF] = from.split('-').map(Number);
    const [yT, mT, dT] = to.split('-').map(Number);
    const start = new Date(Date.UTC(yF, mF - 1, dF));
    const end = new Date(Date.UTC(yT, mT - 1, dT));
    const out: string[] = [];
    const cur = new Date(start);
    while (cur <= end) {
      out.push(`${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, '0')}`);
      cur.setUTCMonth(cur.getUTCMonth() + 1, 1);
    }
    return Array.from(new Set(out));
  }

  const monthsForOverrides = monthsCovered(window.from, window.to);
  const actualOverrides: Record<string, { value: number; monthYear: string }> = {};
  let primaryOverrideMonth = monthsForOverrides[0] ?? window.from.slice(0, 7);
  if (monthsForOverrides.length > 0) {
    const { data: overrides } = await supa
      .from('t16_overrides')
      .select('row_id, field, corrected')
      .eq('table_name', 'ai_funnel_actual')
      .in('row_id', monthsForOverrides)
      .limit(50000);
    for (const o of (overrides ?? []) as Array<{ row_id: string; field: string; corrected: string }>) {
      const v = Number(o.corrected);
      if (!Number.isFinite(v)) continue;
      // If multiple months have the same field overridden, prefer the
      // primary month (window's first). Simpler than prorating for v1.
      const existing = actualOverrides[o.field];
      if (!existing || o.row_id === primaryOverrideMonth) {
        actualOverrides[o.field] = { value: v, monthYear: o.row_id };
      }
    }
  }

  // Apply overrides — map metric key → override value. Any metric set
  // here wins over the computed value.
  const ov = (key: string, computed: number | null): number | null => {
    if (key in actualOverrides) return actualOverrides[key].value;
    return computed;
  };

  const payload: AIFunnelResponse = {
    window: { from: window.from, to: window.to, label: window.label || `${window.from} → ${window.to}` },
    ads: {
      spend:             ov('ad_spend', adSpend) ?? 0,
      leads:             ov('total_leads', leads) ?? 0,
      costPerLead:       ov('cost_per_lead', costPerLead),
      bookedCalls:       ov('booked_calls', booked) ?? 0,
      leadToBookRate:    ov('lead_to_book_rate', leadToBookRate) ?? 0,
      costPerBookedCall: ov('cost_per_booked_call', costPerBookedCall),
    },
    call1: {
      callsInPast:        ov('calls_in_past', callsInPast) ?? 0,
      booked:             ov('booked_calls', booked) ?? 0,
      showed:             ov('showed_calls', showed) ?? 0,
      noShowed:           ov('no_showed', noShowed) ?? 0,
      cancelled:          ov('cancelled', cancelled) ?? 0,
      rescheduled:        ov('rescheduled', rescheduled) ?? 0,
      needsReview,
      showRate:           ov('call_show_rate', showRate) ?? 0,
      cancelRate:         ov('cancel_rate', cancelRate) ?? 0,
      costPerShowedCall:  ov('cost_per_showed_call', costPerShowedCall),
      auditDepositsSold:      ov('audit_deposits_sold', auditDepositsSold) ?? 0,
      depositsRefundedCount:  ov('deposits_refunded_count', depositsRefundedCount) ?? 0,
      depositsRefundedAmount: ov('deposits_refunded_amount', depositsRefundedAmount) ?? 0,
      depositCloseRate:       ov('deposit_close_rate', depositCloseRate) ?? 0,
      depositCash:            ov('deposit_cash', depositCash) ?? 0,
      depositCashGross:       depositCashGross,
      avgDepositPrice:        ov('avg_deposit_price', avgDepositPrice) ?? 0,
      needsReviewList,
      pastBookingsList,
      auditsList,
      depositsRefundedList,
    },
    call2: {
      auditDepositPool:           auditDepositsSold,
      fullBuildsClosed:           ov('full_builds_closed', fullBuildsClosed) ?? 0,
      fullBuildCloseRate:         ov('full_build_close_rate', fullBuildCloseRate) ?? 0,
      avgBuildPrice:              ov('avg_full_build_price', avgBuildPrice) ?? 0,
      totalContractValue:         ov('total_contract_value_builds', totalContractValue) ?? 0,
      buildCashIncludingDeposit:  ov('build_cash_incl_deposit', buildCashIncludingDeposit) ?? 0,
      buildUpfrontNetOfDeposit:   ov('build_upfront_net_deposit', buildUpfrontNetOfDeposit) ?? 0,
      paymentPlanAR:              ov('payment_plan_ar', paymentPlanAR) ?? 0,
      onboardingCallsBooked:      ov('onboarding_calls_booked', onboardingCallsBooked) ?? 0,
      onboardingCallsAttended:    ov('onboarding_calls_attended', onboardingCallsAttended) ?? 0,
      onboardingNoShowed:         ov('onboarding_no_showed', onboardingNoShowed) ?? 0,
      onboardingCancelled:        ov('onboarding_cancelled', onboardingCancelled) ?? 0,
      onboardingRescheduled:      ov('onboarding_rescheduled', onboardingRescheduled) ?? 0,
      onboardingNeedsReview:      ov('onboarding_needs_review', onboardingNeedsReview) ?? 0,
      onboardingShowRate:         ov('onboarding_show_rate', onboardingShowRate),
      avgSalesCycleDays:          ov('avg_sales_cycle_days', avgSalesCycleDays),
      onboardingBookingsList,
      buildsClosedList,
    },
    summary: {
      totalCashCollected:    ov('total_cash_collected', totalCashCollected) ?? 0,
      totalContractValue:    ov('total_contract_value', totalCashCollected + paymentPlanAR) ?? 0,
      adSpend:               ov('ad_spend', adSpend) ?? 0,
      salesTeamComp:         ov('sales_team_comp', salesTeamComp) ?? 0,
      totalCosts:            ov('total_costs', totalCosts) ?? 0,
      marketingContributionMargin: ov('marketing_contribution_margin', marketingContributionMargin) ?? 0,
      refundsTotal:          ov('refunds_total', refundsTotal) ?? 0,
      grossCashBeforeRefunds: ov('gross_cash_before_refunds', grossCash) ?? 0,
      roasCash:              ov('roas_cash', roasCash),
      roasContractValue:     ov('roas_contract_value', roasContractValue),
      netMarginPct:          ov('net_margin_pct', netMarginPct),
      costPerDeposit:        ov('cost_per_deposit', costPerDeposit),
      costPerFullBuild:      ov('cost_per_full_build', costPerFullBuild),
      avgCashPerShowedCall:  ov('avg_cash_per_showed_call', avgCashPerShowedCall),
      avgCashPerDeposit:     ov('avg_cash_per_deposit', avgCashPerDeposit),
    },
    statusPipeline,
    inputs: INPUTS,
    actualOverrides,
    dataQuality: {
      closedAudits: closedAudits.length,
      closedAuditsLinkedByDealId: closedAudits.filter((a: { deal_id: string | null }) => !!a.deal_id).length,
      closedAuditsLinkedByEmailFallback: closedAudits.filter((a: { deal_id: string | null; email: string | null }) => {
        if (a.deal_id) return false;
        const e = (a.email ?? '').toLowerCase().trim();
        return e !== '' && t06ByEmail.has(e);
      }).length,
      closedAuditsUnlinked: unlinkedCount,
    },
    closersCall1Breakdown,
    closersCall2Breakdown,
    closersDepositBreakdown,
    unattributedDeposits,
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}
