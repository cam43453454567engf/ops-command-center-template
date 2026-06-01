/**
 * Mercury Banking API mapper — pulls EXPENSES ONLY from the Pro Plan checking account.
 * NOT tracking income — only outgoing transactions.
 *
 * Base URL: https://api.mercury.com/api/v1
 * Auth: Bearer token
 *
 * Pat's accounts (only ••5161 is touched — Pro Plan checking):
 * - Mercury Checking ••5161 (main Pro Plan)   ← THE ONLY ACCOUNT WE READ
 * - Mercury Checking ••0393
 * - Mercury Checking ••5271
 * - Mercury Savings  ••0606
 */

export interface MercuryTransaction {
  id: string;
  date: string;
  description: string;
  amount: number;            // positive number (mapper has already flipped sign)
  category: string;          // labour | marketing | overhead | mastermind | other | unknown
  counterpartyName: string;
  status: string;            // pending | sent | completed (never 'failed' — filtered out)
  cardName: string | null;   // name on card used — null for non-debit-card txns
  cardLastFour: string | null;
}

export interface MercuryExpenseSummary {
  totalExpenses: number;
  byCategory: Record<string, number>;
  transactions: MercuryTransaction[];
}

interface MercuryCardInfo {
  cardId: string;
  nameOnCard: string;
  lastFourDigits: string;
}

const BASE_URL = 'https://api.mercury.com/api/v1';

export async function fetchMercuryAccounts(
  apiKey: string,
): Promise<{ id: string; name: string; balance: number }[]> {
  try {
    const res = await fetch(`${BASE_URL}/accounts`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.accounts ?? []).map((a: any) => ({
      id: a.id,
      name: a.name ?? '',
      balance: a.currentBalance ?? 0,
    }));
  } catch {
    return [];
  }
}

/**
 * Fetch every card for one account and return a `cardId → { name, last4 }` map.
 * Used to attribute card transactions to a specific team member.
 */
async function fetchCardsForAccount(
  apiKey: string,
  accountId: string,
): Promise<Map<string, MercuryCardInfo>> {
  const map = new Map<string, MercuryCardInfo>();
  try {
    const res = await fetch(`${BASE_URL}/account/${accountId}/cards`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    });
    if (!res.ok) return map;
    const data = await res.json();
    for (const c of data.cards ?? []) {
      if (!c.cardId) continue;
      map.set(c.cardId, {
        cardId: c.cardId,
        nameOnCard: c.nameOnCard ?? '',
        lastFourDigits: c.lastFourDigits ?? '',
      });
    }
  } catch {
    // Card lookup failures aren't fatal — transactions will just have null card info.
  }
  return map;
}

/**
 * True if the transaction is an internal transfer (money moving between your
 * own accounts / entities) that should NEVER be counted as an expense.
 */
function isInternalTransfer(t: any): boolean {
  const desc = (t.note || t.bankDescription || t.counterpartyName || '').toLowerCase();
  const kind = (t.kind || '').toLowerCase();
  const cpName = (t.counterpartyName || '').toLowerCase();
  const cpNick = (t.counterpartyNickname || '').toLowerCase();

  // Substrings that always mean "internal". Add your own entity / account
  // keywords here so transfers between them are never logged as expenses.
  const internalSubstrings = [
    'transfer between',
    'to personal',
    'to savings',
    'to credit card',
  ];
  if (internalSubstrings.some(s => desc.includes(s))) return true;

  // Kind flags from Mercury
  if (kind === 'internaltransfer' || kind === 'internal_transfer') return true;

  // Counterparty-based exclusions — list your own company names / sister LLCs
  // here so payments between your entities aren't double-counted.
  const internalCounterparties = [
    'your company name',
    'personal expenses',
  ];
  if (internalCounterparties.some(s => cpName.includes(s) || cpNick.includes(s))) return true;

  // Mercury-issued credits from dispute resolutions / reversals — money
  // coming BACK into the account (not a real outgoing expense). Amount can
  // be negative during intermediate states, so filter by counterparty name
  // rather than relying on amount sign.
  const mercuryCreditNames = ['mercury provisional credit', 'mercury credit'];
  if (mercuryCreditNames.some(s => cpName.includes(s))) return true;

  return false;
}

export async function fetchMercuryExpenses(
  apiKey: string,
  startDate?: string,
  endDate?: string,
): Promise<MercuryExpenseSummary> {
  try {
    // 1. Resolve the Pro Plan account. STRICT — no fallback to accounts[0].
    const accounts = await fetchMercuryAccounts(apiKey);
    if (accounts.length === 0) {
      throw new Error('Mercury returned zero accounts — check MERCURY_API_KEY');
    }
    const lsAccount = accounts.find(
      a => a.name.toLowerCase().includes('license') || a.name.includes('5161'),
    );
    if (!lsAccount) {
      throw new Error(
        `Pro Plan checking account (••5161) not found in Mercury. ` +
        `Accounts visible: ${accounts.map(a => a.name).join(', ')}`,
      );
    }

    // 2. Pre-fetch the card roster so we can attribute debit-card transactions
    //    to a specific team member.
    const cardMap = await fetchCardsForAccount(apiKey, lsAccount.id);

    // 3. Pull transactions for the configured window.
    const now = new Date();
    const start =
      startDate ||
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const end = endDate || now.toISOString().slice(0, 10);

    const url = `${BASE_URL}/account/${lsAccount.id}/transactions?start=${start}&end=${end}&limit=500`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Mercury transactions fetch failed: ${res.status} ${res.statusText}`);
    }
    const data = await res.json();
    const rawTxns: any[] = data.transactions ?? [];

    // 4. Filter + map.
    const allTransactions: MercuryTransaction[] = [];
    for (const t of rawTxns) {
      const amount = Number(t.amount) || 0;

      // Skip income
      if (amount >= 0) continue;

      // Skip internal transfers
      if (isInternalTransfer(t)) continue;

      // Pat 2026-05-17: don't drop failed rows in the mapper anymore.
      // We pass status through to t08 + filter on read. Lets the team
      // audit what got declined/cancelled, and keeps the read-side as
      // the single source of truth for "what counts as an expense".

      // Look up card attribution if this is a debit-card transaction
      const cardId: string | undefined = t?.details?.debitCardInfo?.id;
      const card = cardId ? cardMap.get(cardId) : undefined;

      allTransactions.push({
        id: t.id ?? '',
        date: (t.postedDate || t.createdAt || '').slice(0, 10),
        description: t.note || t.bankDescription || t.counterpartyName || '',
        amount: Math.abs(amount),
        category: categorizeExpense(t),
        counterpartyName: t.counterpartyName ?? '',
        status: t.status ?? 'completed',
        cardName: card?.nameOnCard ?? null,
        cardLastFour: card?.lastFourDigits ?? null,
      });
    }

    // 5. Aggregate by category
    const byCategory: Record<string, number> = {};
    let totalExpenses = 0;
    for (const t of allTransactions) {
      byCategory[t.category] = (byCategory[t.category] ?? 0) + t.amount;
      totalExpenses += t.amount;
    }

    return { totalExpenses, byCategory, transactions: allTransactions };
  } catch (e) {
    console.error('[mercury] fetchExpenses failed:', e);
    // Re-throw so runSync surfaces the error + posts a Slack alert, instead of
    // silently returning an empty summary like before.
    throw e;
  }
}

/**
 * Categorize a Mercury transaction into expense buckets.
 *
 * 7-bucket vocabulary:
 *   personal (shouldn't be there) — personal charge hitting a company-issued card
 *   labour     — team payments
 *   marketing  — ad spend + marketing contractors
 *   overhead   — known SaaS / tools / services
 *   mastermind — events, venues, travel
 *   other      — legit, needed, doesn't fit above
 *   unknown    — FALLBACK. system doesn't recognize it; human review needed
 *
 * Order matters: `personal` is checked FIRST so a personal charge on a
 * business card can't be swept into another bucket by coincidence.
 */
function categorizeExpense(txn: any): string {
  const name = (
    (txn.counterpartyName ?? '') + ' ' +
    (txn.note ?? '') + ' ' +
    (txn.bankDescription ?? '')
  ).toLowerCase();

  // personal — charges on company-issued cards that are personal, not business.
  // Flagged with literal "shouldn't be there" phrasing so they stand out
  // in the expense_type column and in the UI.
  // TEMPLATE: add the personal merchants you want flagged (streaming, gyms, etc.).
  const personalKeywords = [
    'netflix',
    'gym membership',
  ];
  if (personalKeywords.some(k => name.includes(k))) {
    return "personal (shouldn't be there)";
  }

  // labour — team member payments (closers, setters, CSMs, coaches, contractors)
  // TEMPLATE: the generic payroll terms below catch most processors. Add your
  // team members' names + any contractor companies you pay through.
  const labourKeywords = [
    'whop',                // payment processor often used for team payouts
    'gusto', 'payroll', 'deel', 'remote.com', 'salary', 'wage',
    'wire foreign exchange fee', 'intl. wire',
    'closer', 'setter', 'csm', 'coach', 'pmo',
    // 'team member name',  // add the names that show up on your transfers
    // 'contractor co.',    // add contractor / agency company names
  ];
  if (labourKeywords.some(k => name.includes(k))) return 'labour';

  // marketing — ad spend and marketing contractors
  // TEMPLATE: ad platforms below are universal. Add your marketing vendors.
  const marketingKeywords = [
    'facebook', 'meta platform', 'google ads', 'tiktok',
    // 'your ad agency',
  ];
  if (marketingKeywords.some(k => name.includes(k))) return 'marketing';

  // coaching — paying for external coaching/consulting (not income)
  // TEMPLATE: add any coaching / consulting vendors you pay.
  const coachingKeywords = [
    // 'your coaching vendor',
  ];
  if (coachingKeywords.some(k => name.includes(k))) return 'coaching';

  // mastermind — events you attend/host as a participant or facilitator.
  // TEMPLATE: generic travel terms below + add your specific venues.
  const mastermindKeywords = [
    'mastermind', 'venue', 'hotel', 'flight', 'airbnb',
    'conference', 'retreat',
    // 'your event venue',
  ];
  if (mastermindKeywords.some(k => name.includes(k))) return 'mastermind';

  // overhead — known SaaS / tools / services / banking.
  // TEMPLATE: these are common, widely-used products. Trim or extend to match
  // the tools your business actually pays for.
  const overheadKeywords = [
    'anthropic', 'openai', 'claude.ai', 'google cloud', 'gcp',
    'manychat', 'make.com', 'make ', 'calendly',
    'hostinger', 'elevenlabs', 'close.com', 'close ',
    'stripe', 'vercel', 'supabase', 'slack', 'notion', 'zapier',
    'aws', 'amazon web', 'github', 'linear', 'figma', 'loom', 'superhuman',
    'gohighlevel', 'high level', 'typeform', 'grain', 'fathom',
    'subscription', 'saas', 'software',
    'skool', 'hyros', 'wistia', 'circle.so', 'circle ',
    'bitly', 'riverside', 'ideogram',
    'railway', 'numverify',
    'intl. transaction fee', 'international transaction fee',
    'capcut',              // editing software
  ];
  if (overheadKeywords.some(k => name.includes(k))) return 'overhead';

  // other — legit business expenses that don't fit the above buckets.
  // TEMPLATE: tag anything that is a real, needed expense but not one of the
  // categories above. Grows over time as you review the `unknown` bucket.
  const otherKeywords: string[] = [
    // 'your misc vendor',
  ];
  if (otherKeywords.some(k => name.includes(k))) return 'other';

  // Fallback — needs human review
  return 'unknown';
}
