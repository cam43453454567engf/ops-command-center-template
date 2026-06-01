// Tiered lead matching: email → phone → normalized name.
// Used by bookings, deals, and no_shows syncs to link rows back to t01_leads.

import 'server-only';

interface LeadRow {
  id: string;
  email: string;
  phone: string | null;
  name: string;
}

export interface LeadIndex {
  byEmail: Map<string, string>;   // lowercase email → lead id
  byPhone: Map<string, string>;   // digits-only phone → lead id
  byName: Map<string, string>;    // lowercase trimmed name → lead id
}

/** Normalize phone to digits only (strip +, spaces, dashes, parens). */
function normalizePhone(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

/** Build lookup indexes from t01_leads for fast matching.
 *
 * Pat 2026-05-11 bug fix: previously this used the default Supabase REST
 * select which caps at 1000 rows. With t01_leads at 2,273+ rows, 1,273 leads
 * were silently missing from the email index — every booking from one of
 * those leads triggered the stub-creation fallback in /api/sync/bookings,
 * duplicating the contact. (Ceylan Yavasca was the canonical case: had a
 * real GHL record but the May booking still created a `cal-` stub because
 * her real record fell beyond the 1000-row cap.)
 *
 * Now paginates in chunks of 1000 to capture every row. STUBS (cal-*) get
 * lowest priority so real GHL IDs win when both exist for the same email.
 */
export async function buildLeadIndex(
  sb: { from: (table: string) => any }
): Promise<LeadIndex> {
  const PAGE_SIZE = 1000;
  const all: LeadRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data: page } = await sb
      .from('t01_leads')
      .select('id, email, phone, name')
      .range(offset, offset + PAGE_SIZE - 1) as { data: LeadRow[] | null };
    if (!page || page.length === 0) break;
    all.push(...page);
    if (page.length < PAGE_SIZE) break;
  }

  // Sort so real GHL IDs (don't start with "cal-") come first. The Map.set
  // "first-wins" guard below then locks them in before any stub overwrites.
  all.sort((a, b) => {
    const aStub = a.id.startsWith('cal-') ? 1 : 0;
    const bStub = b.id.startsWith('cal-') ? 1 : 0;
    return aStub - bStub;
  });

  const byEmail = new Map<string, string>();
  const byPhone = new Map<string, string>();
  const byName = new Map<string, string>();

  for (const lead of all) {
    const email = (lead.email || '').toLowerCase().trim();
    if (email && !byEmail.has(email)) {
      byEmail.set(email, lead.id);
    }
    if (lead.phone) {
      const digits = normalizePhone(lead.phone);
      if (digits.length >= 7 && !byPhone.has(digits)) {
        byPhone.set(digits, lead.id);
      }
    }
    const name = (lead.name || '').toLowerCase().trim();
    if (name.length >= 3 && !byName.has(name)) {
      byName.set(name, lead.id);
    }
  }

  return { byEmail, byPhone, byName };
}

/** Match a person to a lead using tiered strategy: email → phone → name. */
export function matchLead(
  index: LeadIndex,
  email?: string | null,
  phone?: string | null,
  name?: string | null,
): string | null {
  // Tier 1: email match
  if (email) {
    const id = index.byEmail.get(email.toLowerCase().trim());
    if (id) return id;
  }

  // Tier 2: phone match
  if (phone) {
    const digits = normalizePhone(phone);
    if (digits.length >= 7) {
      const id = index.byPhone.get(digits);
      if (id) return id;
    }
  }

  // Tier 3: normalized name match
  if (name) {
    const normalized = name.toLowerCase().trim();
    if (normalized.length >= 3) {
      const id = index.byName.get(normalized);
      if (id) return id;
    }
  }

  return null;
}
