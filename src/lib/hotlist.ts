// Hot List domain types + shared helpers.

export type HotListType = "new_client" | "affiliate" | "hiring" | "other";

// Pat 2026-05-12 — structured "offer" enum (separate from the
// free-text `offer_pitched` notes field). Rendered as a colored
// dropdown pill between Type and Status in the table.
export type HotListOffer =
  | "dfy_ai"
  | "license_and_scale"
  | "launch_and_land"
  | "custom";

// Pat 2026-05-12 — reworked the status enum per closer feedback.
// 'cold' and 'dm_sent' merged into 'called' (initial outreach);
// 'follow_up_later' renamed to 'working_post_call'; added
// 'nurturing', 'working' (active, pre-call), and 'long_term_nurture'
// (passive long-tail — auto-sorts to the bottom of the list regardless
// of column sort).
export type HotListStatus =
  | "called"
  | "call_booked"
  | "nurturing"
  | "working"
  | "working_post_call"
  | "deposit_taken"
  | "deal_closed"
  | "lost"
  | "long_term_nurture";

export interface HotListPerson {
  id: string;
  name: string;
  type: HotListType;
  status: HotListStatus;
  offer: HotListOffer | null;
  last_fu: string | null;
  next_fu: string | null;
  contact_link: string | null;
  offer_doc_link: string | null;
  notes: string | null;
  offer_pitched: string | null;
  deal_value_usd: number | null;
  outreach_sent: boolean;
  call_booked: boolean;
  post_call_nurture: boolean;
  deal_closed: boolean;
  clients_closed: number;
  starred: boolean;
  priority_score: number | null;
  photo_url: string | null;
  sort_order: number | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export const TYPE_LABELS: Record<HotListType, string> = {
  new_client: "New Client",
  affiliate: "Affiliate Partnership",
  hiring: "Hiring Partnership",
  other: "Other",
};

export const TYPE_COLORS: Record<HotListType, { bg: string; text: string }> = {
  new_client: { bg: "rgba(59, 130, 246, 0.15)", text: "#60a5fa" }, // blue
  affiliate: { bg: "rgba(168, 85, 247, 0.15)", text: "#c084fc" }, // purple
  hiring: { bg: "rgba(236, 72, 153, 0.15)", text: "#f472b6" }, // pink
  other: { bg: "rgba(148, 163, 184, 0.15)", text: "#94a3b8" }, // slate
};

export const OFFER_LABELS: Record<HotListOffer, string> = {
  dfy_ai: "Done-for-you AI",
  license_and_scale: "Pro Plan",
  launch_and_land: "Starter Plan",
  custom: "Custom Offer",
};

export const OFFER_ORDER: HotListOffer[] = [
  "dfy_ai",
  "license_and_scale",
  "launch_and_land",
  "custom",
];

export const OFFER_COLORS: Record<HotListOffer, { bg: string; text: string; border: string }> = {
  // DFY AI — cyan (signature offer)
  dfy_ai: {
    bg: "rgba(34, 211, 238, 0.12)",
    text: "#67e8f9",
    border: "rgba(34, 211, 238, 0.4)",
  },
  // Pro Plan — violet
  license_and_scale: {
    bg: "rgba(139, 92, 246, 0.12)",
    text: "#a78bfa",
    border: "rgba(139, 92, 246, 0.4)",
  },
  // Starter Plan — orange
  launch_and_land: {
    bg: "rgba(251, 146, 60, 0.12)",
    text: "#fdba74",
    border: "rgba(251, 146, 60, 0.4)",
  },
  // Custom — neutral
  custom: {
    bg: "rgba(148, 163, 184, 0.12)",
    text: "#cbd5e1",
    border: "rgba(148, 163, 184, 0.4)",
  },
};

export const STATUS_LABELS: Record<HotListStatus, string> = {
  called: "Called",
  call_booked: "Call Booked",
  nurturing: "Nurturing",
  working: "Working",
  working_post_call: "Working Post-Call",
  deposit_taken: "Deposit Taken",
  deal_closed: "Deal Closed",
  lost: "Lost",
  long_term_nurture: "Long-Term Nurture",
};

export const STATUS_ORDER: HotListStatus[] = [
  "called",
  "call_booked",
  "nurturing",
  "working",
  "working_post_call",
  "deposit_taken",
  "deal_closed",
  "lost",
  "long_term_nurture",
];

export const STATUS_COLORS: Record<HotListStatus, { bg: string; text: string; border: string }> = {
  // Initial outreach — neutral gray
  called: {
    bg: "var(--surface-2)",
    text: "var(--text-muted)",
    border: "var(--border)",
  },
  // Call confirmed — green (good signal)
  call_booked: {
    bg: "rgba(34, 197, 94, 0.12)",
    text: "#4ade80",
    border: "rgba(34, 197, 94, 0.4)",
  },
  // Nurturing — soft purple (passive but warm)
  nurturing: {
    bg: "rgba(168, 85, 247, 0.10)",
    text: "#c084fc",
    border: "rgba(168, 85, 247, 0.4)",
  },
  // Working pre-call — amber (active)
  working: {
    bg: "rgba(251, 191, 36, 0.10)",
    text: "#fbbf24",
    border: "rgba(251, 191, 36, 0.4)",
  },
  // Working post-call — deeper purple (active + later stage)
  working_post_call: {
    bg: "rgba(217, 70, 239, 0.12)",
    text: "#e879f9",
    border: "rgba(217, 70, 239, 0.4)",
  },
  // Deposit taken — teal (locked in)
  deposit_taken: {
    bg: "rgba(20, 184, 166, 0.15)",
    text: "#5eead4",
    border: "rgba(20, 184, 166, 0.5)",
  },
  // Deal closed — bright green
  deal_closed: {
    bg: "rgba(34, 197, 94, 0.25)",
    text: "#86efac",
    border: "#22c55e",
  },
  // Lost — red
  lost: {
    bg: "rgba(239, 68, 68, 0.10)",
    text: "#f87171",
    border: "rgba(239, 68, 68, 0.4)",
  },
  // Long-term nurture — muted slate (dim signal, deprioritised)
  long_term_nurture: {
    bg: "rgba(100, 116, 139, 0.10)",
    text: "#94a3b8",
    border: "rgba(100, 116, 139, 0.4)",
  },
};

/** Status is treated as "low priority" — always sorted to the bottom
 * of the list regardless of column sort. Currently just long_term_nurture
 * (Pat 2026-05-12). */
export function isLowPriorityStatus(s: HotListStatus): boolean {
  return s === "long_term_nurture";
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
