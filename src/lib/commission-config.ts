/**
 * Commission configuration for the entire sales + marketing + content team.
 *
 * Source: your team's commission structure doc. Rates below are encoded
 * verbatim from that doc. TEMPLATE: replace the example rates and names
 * with your own. If your final structure differs, update this file only.
 * Everything in /commissions reads from here. No database migration needed
 * for rate changes.
 *
 * Global rules (applied in order):
 *   1. Split-It (financing): 15% deducted off the top BEFORE any commission %.
 *      Example: $10K collected via Split-It → commissionable base = $8,500.
 *   2. Refunds: deducted from commission in the period the refund lands.
 *   3. Chargebacks: same treatment as refunds.
 *   4. Paid-in-Full bonus: only on true PIF deals (NOT Split-It, NOT payment plan).
 *   5. Source split (paid vs organic): determined per deal from t01_leads.source.
 */

export interface TeamMember {
  name: string;
  role: 'setter' | 'closer' | 'ig_dm_closer' | 'csm' | 'sales_manager' | 'marketing_manager' | 'content_manager';
  rateOrganic: number;                      // % as decimal (0.08 = 8%)
  ratePaid: number;                         // % applied to paid-ads-sourced deals
  basedOn:
    | 'upfront_cash'                        // Upfront cash collected (deposit) only
    | 'total_package'                       // Full deal value — includes all payment plan installments as collected
    | 'cash_collected'                      // Every payment as it lands (recurring, renewals, installments)
    | 'all_new_cash'                        // All UPFRONT new cash, not renewals
    | 'ad_funnel_profit'                    // Profit from ad-sourced closes only (revenue - ad spend - processing)
    | 'upfront_cash_only';                  // Like upfront_cash but explicitly excludes payment plans & renewals
  floor?: number;                           // Monthly minimum $ payout (if commission < floor, pay floor)
  pifBonusEligible?: boolean;               // True = gets PIF_BONUS_BY_PROGRAM on PIF deals
  notes: string;
}

export const DEFAULT_TEAM: TeamMember[] = [
  // ─── CLOSERS (10% paid / 8% organic + PIF bonus) ──────────────────────────
  {
    name: 'Jordan Avery',
    role: 'closer',
    rateOrganic: 0.08,
    ratePaid: 0.10,
    basedOn: 'total_package',
    pifBonusEligible: true,
    notes: 'Closer. Includes payment plan collections. PIF bonus: $200 Pro Plan / $100 Starter Plan.',
  },
  {
    name: 'Riley Chen',
    role: 'closer',
    rateOrganic: 0.08,
    ratePaid: 0.10,
    basedOn: 'total_package',
    pifBonusEligible: true,
    notes: 'Closer. Includes payment plan collections. PIF bonus: $200 Pro Plan / $100 Starter Plan.',
  },
  {
    name: 'Casey Morgan',
    role: 'closer',
    rateOrganic: 0.08,
    ratePaid: 0.10,
    basedOn: 'total_package',
    pifBonusEligible: true,
    notes: 'Closer (joined Apr 2026). Email: casey@acme.example.com. Same terms as Jordan & Riley.',
  },

  // ─── SETTERS (5% paid / 8% organic) ───────────────────────────────────────
  {
    name: 'Marco Diaz',
    role: 'setter',
    rateOrganic: 0.08,
    ratePaid: 0.05,
    basedOn: 'total_package',
    pifBonusEligible: false,
    notes: 'Setter (triage calls → demo bookings). Includes payment plan collections. Split-It 15% deducted first.',
  },

  // ─── IG DM CLOSER (4% of cash collected on full package) ──────────────────
  {
    name: 'Jesse Park',
    role: 'ig_dm_closer',
    rateOrganic: 0.04,
    ratePaid: 0.04,
    basedOn: 'cash_collected',
    pifBonusEligible: false,
    notes: '4% of cash collected per payment as it lands. Sample $15K deal split 3×$5K = $200/payment ($600/deal). NOT paid on renewals.',
  },

  // ─── SALES MANAGER (6% flat, upfront only) ────────────────────────────────
  {
    name: 'Reese Carter',
    role: 'sales_manager',
    rateOrganic: 0.06,
    ratePaid: 0.06,
    basedOn: 'upfront_cash_only',
    pifBonusEligible: false,
    notes: '6% flat on upfront cash ONLY. No payment plans, no backend retainer, no placement fees. Deducts closes via DM or from non-managed closers.',
  },

  // ─── MARKETING MANAGER (7.5% ad funnel profit, floor $7,500/mo) ───────────
  {
    name: 'Eli Tran',
    role: 'marketing_manager',
    rateOrganic: 0,
    ratePaid: 0.075,
    basedOn: 'ad_funnel_profit',
    floor: 7500,
    pifBonusEligible: false,
    notes: '7.5% of ad funnel profit. Profit = Upfront Cash - Ad Spend - Processing. NO payment plans, NO backend. Floor $7,500/mo.',
  },

  // ─── CSMs (10% renewals/upsells + TP + testimonials) ──────────────────────
  {
    name: 'Quinn Harper',
    role: 'csm',
    rateOrganic: 0.10,
    ratePaid: 0.10,
    basedOn: 'cash_collected',
    pifBonusEligible: false,
    notes: 'CSM — Starter Plan board. 10% on upsell/renewal cash. $50/TP review + $100/testimonial. NO initial-sale commission.',
  },
  {
    name: 'Avery Sloane',
    role: 'csm',
    rateOrganic: 0.10,
    ratePaid: 0.10,
    basedOn: 'cash_collected',
    pifBonusEligible: false,
    notes: 'CSM — Pro Plan board. 10% on upsell/renewal cash. $50/TP + $100/testimonial.',
  },
  // NOTE: Devon Ellis (AI Installation lead) is a co-founder, NOT a
  // commissioned CSM, so AI Installation upsells/renewals accrue no CSM
  // commission. If you hire a dedicated AI Installation CSM, add them here
  // with programByCSM mapping to ['AI Installation'].

  // ─── CONTENT MANAGER (per-piece rates) ────────────────────────────────────
  {
    name: 'Theo Ramsey',
    role: 'content_manager',
    rateOrganic: 0,
    ratePaid: 0,
    basedOn: 'total_package',  // unused for content_manager — see CONTENT_RATES below
    pifBonusEligible: false,
    notes: 'Per-piece content rates. See CONTENT_RATES constant below for the schedule.',
  },
];

// ─── GLOBAL CONSTANTS ─────────────────────────────────────────────────────────

/** Split-It financing fee. Deducted off the top BEFORE any commission %. */
export const SPLIT_IT_FEE = 0.15;

/** @deprecated Use SPLIT_IT_FEE. Kept as alias for 3 legacy callers. */
export const FINANCING_FEE = SPLIT_IT_FEE;

/** Payment processing fee (Whop / Fanbasis). 3% typical. Already reflected in t07.final_amount, but used for the marketing manager's profit calc. */
export const PROCESSING_FEE = 0.03;

/** PIF (Paid In Full) bonus by program. Applies only to true PIF — NOT Split-It, NOT payment plan. Only closers are eligible. */
export const PIF_BONUS_BY_PROGRAM: Record<string, number> = {
  'Starter Plan': 100,
  'Pro Plan': 200,
  // AI Installation bonus not specified in the comp plan doc — default to Pro Plan rate as placeholder.
  'AI Installation': 200,
};

/**
 * Normalize a raw t06.offer / t07.offer string to the canonical program name
 * used as a key in PIF_BONUS_BY_PROGRAM + CSM attribution.
 *
 * Real values in DB:
 *   "Starter Plan (Lower-Ticket)"        → "Starter Plan"
 *   "Pro Plan (High-Ticket)"       → "Pro Plan"
 *   "AI Agent Build (Done For You)"       → "AI Installation"
 *   "AI Agent Build"                      → "AI Installation"
 *   "AI Coaching Program (Done With You)" → "AI Installation"
 */
export function normalizeOfferToProgram(rawOffer: string | null | undefined): string {
  if (!rawOffer) return 'Unknown';
  const o = rawOffer.toLowerCase();
  if (o.includes('launch') && o.includes('land')) return 'Starter Plan';
  if (o.includes('license') && o.includes('scale')) return 'Pro Plan';
  if (o.includes('ai agent') || o.includes('ai installation') || o.includes('ai coaching') || o.includes('dfy')) return 'AI Installation';
  return rawOffer;
}

/** @deprecated Use PIF_BONUS_BY_PROGRAM. Kept as alias for legacy callers. */
export const PIF_BONUS = PIF_BONUS_BY_PROGRAM;

/** CSM per-action bonuses. Separate from the 10% commission. */
export const CSM_BONUSES = {
  tpReviewCollected: 50,
  videoTestimonialReleased: 100,
};

/** Content manager's per-piece rates (per piece released). */
export const CONTENT_RATES: Record<string, number> = {
  'Standard Ad': 25,
  'TYP Video + Thumbnail (basic)': 62.5,
  'TYP Video + Thumbnail (premium)': 137.5,
  'TYP VSL': 150,
  'Full VSL': 450,
  'YouTube Video': 365,
  'IG Organic Post': 92,
};

// ─── DISPLAY HELPERS ──────────────────────────────────────────────────────────

export const ROLE_LABELS: Record<TeamMember['role'], string> = {
  setter: 'Setter',
  closer: 'Closer',
  ig_dm_closer: 'IG DM Closer',
  csm: 'CSM',
  sales_manager: 'Sales Manager',
  marketing_manager: 'Marketing Manager',
  content_manager: 'Content Manager',
};

export const ROLE_COLORS: Record<TeamMember['role'], string> = {
  setter: 'bg-purple-500/20 text-purple-400',
  closer: 'bg-blue-500/20 text-blue-400',
  ig_dm_closer: 'bg-pink-500/20 text-pink-400',
  csm: 'bg-emerald-500/20 text-emerald-400',
  sales_manager: 'bg-amber-500/20 text-amber-400',
  marketing_manager: 'bg-cyan-500/20 text-cyan-400',
  content_manager: 'bg-orange-500/20 text-orange-400',
};

// ─── MONDAY BOARD MAP (CSM client tracking) ───────────────────────────────────

// Replace these with your own Monday.com board IDs (one per program/offer you
// track CSM clients in). Find a board ID in the board's URL.
export const MONDAY_BOARDS = {
  starterPlan: 'YOUR_MONDAY_BOARD_ID_STARTER',
  aiInstallation: 'YOUR_MONDAY_BOARD_ID_AI',
  proPlan: 'YOUR_MONDAY_BOARD_ID_PRO',
};

// Map each CSM to the board they manage clients in.
export const CSM_BOARD_MAP: Record<string, string> = {
  'Quinn Harper': MONDAY_BOARDS.starterPlan,
  'Avery Sloane': MONDAY_BOARDS.proPlan,
};

// ─── SOURCE ATTRIBUTION HELPER ────────────────────────────────────────────────
// Maps the `source` field on t01_leads / t06_deals_closed to "paid" vs "organic"
// for commission rate selection.

const PAID_SOURCES = new Set([
  'Facebook Ads', 'Meta Ads', 'Instagram Ads', 'Paid', 'FB', 'Paid Ads',
  'YouTube Ads', 'LinkedIn Ads',
]);

/** Returns 'paid' | 'organic' for a lead source. Defaults to 'organic' when unclear. */
export function attributionTypeForSource(source: string | null | undefined): 'paid' | 'organic' {
  if (!source) return 'organic';
  const s = source.trim();
  if (PAID_SOURCES.has(s)) return 'paid';
  return 'organic'; // YouTube, Referral, Organic IG, etc. — all organic
}

// ─── NAME NORMALIZATION ───────────────────────────────────────────────────────
// t06_deals_closed.closer is stored as Slack-normalized names. t04_call_recordings.closer_email
// uses the @acme.example.com address. This map unifies both back to the canonical
// config name so commission attribution works regardless of which source row we see.

export const CLOSER_NAME_ALIASES: Record<string, string> = {
  // Slack EOD / new-client names (already normalized by parsers)
  'Jordan Avery': 'Jordan Avery',
  'Jordan': 'Jordan Avery',
  'Riley Chen': 'Riley Chen',
  'Riley': 'Riley Chen',
  'Casey Morgan': 'Casey Morgan',
  'Casey': 'Casey Morgan',
  // Emails (Calendly closer_assigned, Grain closer_email)
  'jordan.avery@acme.example.com': 'Jordan Avery',
  'riley.chen@acme.example.com': 'Riley Chen',
  'casey@acme.example.com': 'Casey Morgan',
  // Setter + manager aliases
  'Marco Diaz': 'Marco Diaz',
  'Marco': 'Marco Diaz',
  'Reese Carter': 'Reese Carter',
  'Reese': 'Reese Carter',
  'Eli Tran': 'Eli Tran',
  'Eli': 'Eli Tran',
  'Theo Ramsey': 'Theo Ramsey',
  'Theo': 'Theo Ramsey',
  'Jesse Park': 'Jesse Park',
  'Jesse': 'Jesse Park',
};

export function canonicalName(rawName: string | null | undefined): string | null {
  if (!rawName) return null;
  const trimmed = rawName.trim();
  return CLOSER_NAME_ALIASES[trimmed] ?? CLOSER_NAME_ALIASES[trimmed.toLowerCase()] ?? trimmed;
}
