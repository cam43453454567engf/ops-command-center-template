import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { tieredSearchGHLContact, parseQualificationText } from '@/lib/mappers/ghl';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * /api/typ/rundown?email=...&name=...
 *
 * Returns an audit-style "AI rundown" JSON for the typ thank-you page.
 *
 * Flow:
 *   1. Try the cached `rundown_json` on the matching typ_bookings row.
 *   2. On miss: search GHL by email → parse qualification answers →
 *      call Claude Sonnet → validate JSON → cache it → return.
 *
 * Always returns 200. Failure modes return `{ available: false, reason }`
 * so the typ page can fall back gracefully without surfacing errors.
 */

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

export function OPTIONS() {
  return new NextResponse(null, { headers: CORS });
}

const MODEL = 'claude-sonnet-4-20250514';

const SYSTEM_PROMPT = `You are an AI strategist at Pro Plan, an AI installation agency. A prospect just submitted an application form and booked a consultation. Based on their answers, generate a brief audit-style teaser that will appear on their thank-you page.

Mirror the voice of Pro Plan's real audits. Examples of the voice:

- "Pulls daily data from PriceLabs and Guesty to flag underperforming properties based on occupancy and ADR vs. market. Surfaces blocked or unbookable nights, suggests rate adjustments, and generates a daily report. Turns pricing from a manual CEO task into a structured daily review loop."
- "Acts as the first point of contact for the VA team and handles routine operational decisions across the portfolio."
- "Sits in front of your inbox and booking calendar. Reads new leads, scores fit before your team touches them. Bad-fit leads get a polite auto-decline. Good-fit leads route to closers with a 30-second summary. Runs in draft-approval mode for 2 weeks, then graduates to autonomous once accuracy is locked."
- "Frees [name] from repeating the same answers across 700+ members while keeping their presence active in every space."
- "Watches your CRM. Drafts personalized re-engagement messages for warm leads that went cold, pulling context from prior conversations and tuning send-time to when they last opened."

What works in this voice:
- Specific verbs: Pulls, Watches, Drafts, Sits in front of, Routes, Surfaces, Acts as, Frees
- Reference specific tools/platforms when the prospect mentioned them in their answers (for example "your inbox", "your CRM", "Slack", "Airbnb")
- Concrete workflow descriptions, not vague benefits
- The "draft-approval to autonomous" handoff pattern (the Pro Plan signature)
- Calm, founder-to-founder tone
- No exclamation marks, no hype words

PUNCTUATION RULES (strict):
- DO NOT use em dashes (—) anywhere. Banned character.
- DO NOT use en dashes (–) anywhere. Banned character.
- Use periods, colons, commas, "and", or rephrase to short sentences instead.
- For numeric ranges write "8 to 15" or "8-15" with a regular ASCII hyphen.
- The only acceptable hyphen is the regular keyboard hyphen (-).

What to avoid:
- Banned words: "supercharge", "revolutionize", "leverage", "unleash", "synergy", "next-level", "game-changer", "boost"
- Generic AI-buzzword fluff
- Vague benefits like "save time" or "boost efficiency". Replace with concrete actions.
- Pitching Pro Plan explicitly. Only describe what the agents would DO.
- Mentioning pricing, cost, or fees

Constraints:
- Total output must be under 220 words across all fields
- Exactly 2 to 3 numbered AI agents
- Reference specific things the prospect said in their answers (their tools, team setup, bottleneck)
- Calculate impact numbers from their stated payroll, revenue, or team size. Never invent figures.
- Return STRICT JSON only. No markdown code fences. No preamble. No commentary.

Return EXACTLY this JSON shape:

{
  "intro": "1-sentence opener that frames their business and the opportunity. Mention business type, revenue range, or team size if it makes the line punchier.",
  "agents": [
    {
      "name": "AI [Role] [Function]. For example: 'AI Lead Qualifier', 'AI Operations Manager', 'AI Coaching Clone', 'AI Revenue Manager', 'AI Property Onboarding Agent'",
      "description": "1 to 3 sentences describing the workflow specifically. Reference their tools or situation. Match the voice in the examples above.",
      "outcome": "Short outcome chip. For example: 'Recovers ~18 hrs/week from your team' or '~$8-15k/mo recovered revenue'"
    }
  ],
  "monthly_impact": "A single dollar figure, format like '~$X,XXX/month'. Derived from their data.",
  "tease": "Closing line, format: 'We'll walk you through the full install plan on Monday, [FirstName].' Use the prospect's first name verbatim."
}`;

interface RundownAgent {
  name: string;
  description: string;
  outcome?: string;
}
interface Rundown {
  intro: string;
  agents: RundownAgent[];
  monthly_impact?: string;
  tease: string;
}

function jsonNoStore(payload: unknown, init?: ResponseInit) {
  return NextResponse.json(payload, { ...init, headers: CORS });
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const email = (url.searchParams.get('email') ?? '').trim().toLowerCase();
  const rawName = (url.searchParams.get('name') ?? '').trim();
  const firstName = rawName.split(/\s+/)[0] || '';

  if (!email) {
    return jsonNoStore({ available: false, reason: 'no-email' }, { status: 400 });
  }

  const supabase = await getServerSupabaseAsync();
  if (!supabase) {
    return jsonNoStore({ available: false, reason: 'no-supabase' });
  }

  // 1. Cache hit?
  try {
    const { data: existing } = await supabase
      .from('typ_bookings')
      .select('rundown_json')
      .eq('email', email)
      .maybeSingle();

    if (existing?.rundown_json && typeof existing.rundown_json === 'object') {
      return jsonNoStore({ available: true, rundown: existing.rundown_json, cached: true });
    }
  } catch (e) {
    console.warn('[typ-rundown] cache read failed:', e);
  }

  // 2. Generate fresh.
  const ghlToken = process.env.GHL_API_KEY;
  const ghlLocationId = process.env.GHL_LOCATION_ID;
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!ghlToken || !ghlLocationId) {
    return jsonNoStore({ available: false, reason: 'no-ghl-config' });
  }
  if (!apiKey) {
    return jsonNoStore({ available: false, reason: 'no-api-key' });
  }

  const contact = await tieredSearchGHLContact(ghlToken, ghlLocationId, { email });
  if (!contact) {
    return jsonNoStore({ available: false, reason: 'no-contact' });
  }

  const qualification = parseQualificationText(contact);
  if (!qualification || qualification.trim().length < 30) {
    return jsonNoStore({ available: false, reason: 'no-qualification' });
  }

  const anthropic = new Anthropic({ apiKey });
  const userPrompt = [
    `First name: ${firstName || 'there'}`,
    '',
    'Application answers:',
    qualification,
    '',
    'Generate the rundown JSON now. Return JSON only.',
  ].join('\n');

  let rundown: Rundown;
  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt }],
    });

    const textBlock = response.content.find(b => b.type === 'text');
    const text = textBlock && textBlock.type === 'text' ? textBlock.text : '';
    if (!text) {
      return jsonNoStore({ available: false, reason: 'empty-response' });
    }

    const cleaned = text
      .replace(/^\s*```(?:json)?\s*/i, '')
      .replace(/\s*```\s*$/i, '')
      .trim();

    rundown = JSON.parse(cleaned) as Rundown;

    // Strict no-dash sanitizer. Claude is told not to use em/en dashes
    // but defensively strip them in case it slips up. Replace with
    // a comma-space which preserves grammar in most contexts.
    const stripDashes = (s: string): string =>
      String(s ?? '').replace(/\s*[—–]\s*/g, ', ');
    rundown.intro = stripDashes(rundown.intro);
    rundown.tease = stripDashes(rundown.tease);
    if (rundown.monthly_impact) rundown.monthly_impact = stripDashes(rundown.monthly_impact);
    rundown.agents = rundown.agents.map(a => ({
      name: stripDashes(a.name),
      description: stripDashes(a.description),
      outcome: a.outcome ? stripDashes(a.outcome) : a.outcome,
    }));

    // Shape validation — fail fast and don't cache bad output.
    if (
      !rundown ||
      typeof rundown.intro !== 'string' ||
      !Array.isArray(rundown.agents) ||
      rundown.agents.length === 0 ||
      rundown.agents.length > 4 ||
      typeof rundown.tease !== 'string'
    ) {
      console.warn('[typ-rundown] bad shape:', rundown);
      return jsonNoStore({ available: false, reason: 'bad-shape' });
    }
  } catch (e) {
    console.error('[typ-rundown] generation failed:', e);
    return jsonNoStore({ available: false, reason: 'gen-error' });
  }

  // 3. Cache + return.
  try {
    await supabase
      .from('typ_bookings')
      .update({ rundown_json: rundown, updated_at: new Date().toISOString() })
      .eq('email', email);
  } catch (e) {
    console.warn('[typ-rundown] cache write failed (non-fatal):', e);
  }

  return jsonNoStore({ available: true, rundown, cached: false });
}
