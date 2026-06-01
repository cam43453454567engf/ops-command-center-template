/**
 * Scorer: why_they_bought
 *
 * For every row in t06_deals_closed that has a sales_call_recording (Grain URL)
 * but no why_they_bought, fetch the transcript and ask Claude to return:
 *   - 3-6 bullet points
 *   - Direct quotes from the prospect ("...")
 *   - WHY they bought + WHERE they came from (YouTube, referral, ad, etc.)
 *   - The closer's own attribution analysis in 1-2 closing lines
 *
 * Input: t06_deals_closed.sales_call_recording (Grain URL)
 *        ↓ extracts Grain recording ID from URL
 *        ↓ looks up t04_call_recordings by matching grain_url
 *        ↓ falls back to fetching the transcript live from Grain API if not in t04
 * Output: t06_deals_closed.why_they_bought (markdown) +
 *         t06_deals_closed.why_they_bought_generated_at (timestamp)
 *
 * Runs daily via Vercel Cron. Idempotent — only fills rows where
 * why_they_bought IS NULL OR generated_at < recording updated_at.
 */

import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { runSync } from '@/lib/sync/runner';
import { requireEnv } from '@/lib/env';
import { fetchFathomTranscriptByRecordingId } from '@/lib/mappers/fathom';

export const maxDuration = 300;

// Pat 2026-05-19: Sonnet 4.5 → Haiku 4.5 for cost. ~12× cheaper.
// The narrative quality is slightly less polished but still pulls out
// real quotes + structures the "why they bought / where they came from"
// answer the way the prompt asks.
const MODEL = 'claude-haiku-4-5-20251001';
const DEFAULT_MAX_ROWS = 50;
const NA_MARKER = 'N/A — no transcript available for this recording.';

function extractGrainIdFromUrl(url: string | null): string | null {
  if (!url) return null;
  // Grain URLs look like https://grain.com/app/share/recording/{id} or
  // https://grain.com/share/recording/{id}
  const m = url.match(/grain\.com\/(?:app\/)?(?:share\/)?recording\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : null;
}

function isFathomUrl(url: string | null): boolean {
  return !!url && /fathom\.video\//.test(url);
}

/** Extract Fathom recording_id from a `/calls/{id}` URL. Share URLs
 *  (`/share/{hash}`) don't expose the numeric id — those rows need a
 *  name/date lookup against t04 instead. */
function extractFathomCallsIdFromUrl(url: string | null): number | null {
  if (!url) return null;
  const m = url.match(/fathom\.video\/calls\/(\d+)/);
  return m ? Number(m[1]) : null;
}

async function fetchGrainTranscript(recordingId: string, token: string): Promise<string | null> {
  try {
    // Try the public-api transcript endpoint
    const url = `https://api.grain.com/_/public-api/recordings/${recordingId}/transcript.txt`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    const text = await res.text();
    return text.trim() || null;
  } catch {
    return null;
  }
}

/** Strip noise so two prospect names compare equal — handles "Ellie Williams"
 *  vs "ellie williams" vs "Ellie  Williams" (double space) vs accent forms. */
function normName(s: string | null | undefined): string {
  if (!s) return '';
  return s.toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // strip accents
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface DealRow {
  id: string;
  name: string;
  email: string;
  offer: string | null;
  source: string | null;
  cash_collected: number | null;
  contracted_revenue: number | null;
  sales_call_recording: string | null;
  why_they_bought: string | null;
  ghl_contact_id: string | null;
}

async function analyzeWithClaude(anthropic: Anthropic, deal: DealRow, transcript: string): Promise<string> {
  const prompt = `You are analyzing a sales call transcript from Pro Plan, an agency-scaling + AI-installation consultancy run by Pat Donovan.

The prospect closed — they BOUGHT the program. Your job: pull out WHY they bought and WHERE they came from, using direct quotes from the transcript.

Prospect: ${deal.name}
Program purchased: ${deal.offer ?? 'unknown'}
Cash collected: $${deal.cash_collected ?? 0}
Contracted revenue: $${deal.contracted_revenue ?? 0}
Attribution source (from Slack): ${deal.source ?? 'unknown'}

TRANSCRIPT:
${transcript.slice(0, 40000)}

OUTPUT FORMAT (markdown, exactly this structure):

**Why they bought**
- Bullet 1 with a direct quote in "quotes" + 1-sentence interpretation
- Bullet 2 with a direct quote + interpretation
- (3-5 bullets total)

**Where they came from**
- Short description of the attribution source based on what they actually said (YouTube video, referral from X, paid ad, organic content, etc.)
- Include a direct quote if they mentioned it

**Closer analysis**
1-2 sentences of your own analysis explaining the buying psychology and how future marketing could find more prospects like this one.

Rules:
- Only quote things the PROSPECT said, not the closer.
- If the transcript is thin / closer-only / prospect barely spoke, write: "Insufficient transcript data — prospect didn't speak enough to determine motivation."
- Don't speculate beyond the transcript.
- Keep each bullet under 2 sentences.`;

  const res = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 1500,
    messages: [{ role: 'user', content: prompt }],
  });

  const block = res.content.find((b) => b.type === 'text');
  return block && 'text' in block ? block.text.trim() : '';
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const maxRows = Number(url.searchParams.get('max') ?? DEFAULT_MAX_ROWS);

  const result = await runSync('scoring:why-bought', async (sb) => {
    const anthropic = new Anthropic({ apiKey: requireEnv('ANTHROPIC_API_KEY') });
    const grainToken = process.env.GRAIN_API_KEY ?? '';
    const fathomToken = process.env.FATHOM_API_KEY ?? '';
    if (!grainToken && !fathomToken) {
      throw new Error('Neither GRAIN_API_KEY nor FATHOM_API_KEY configured — at least one is required');
    }

    // Pat rule 2026-04-23: EVERY t06 row should have why_they_bought populated
    // or an explicit "N/A" marker. No row should stay NULL. If the recording
    // URL is missing/non-transcript/too-thin, we write N/A so the row doesn't
    // appear on the next cron's pending list.
    //
    // Pat 2026-05-18: also reprocess legacy "not a Grain link" N/As —
    // those were written before Fathom support landed and many of them are
    // actually Fathom recordings we can now process. Match the N/A marker
    // text exactly so we don't pick up other N/A reasons (no recording,
    // too thin, etc).
    const { data: candidates, error } = await sb
      .from('t06_deals_closed')
      .select('id,name,email,offer,source,cash_collected,contracted_revenue,sales_call_recording,why_they_bought,ghl_contact_id,closer,date_closed')
      .or('why_they_bought.is.null,why_they_bought.ilike.*not a Grain link*')
      .limit(maxRows);
    if (error) throw error;

    let processed = 0;
    let marked_na = 0;
    let failed = 0;

    // Helper: mark a row N/A with a clear reason. Still updates
    // why_they_bought_generated_at so subsequent runs don't reprocess.
    async function markNA(id: string, reason: string) {
      await sb
        .from('t06_deals_closed')
        .update({
          why_they_bought: `${NA_MARKER} Reason: ${reason}`,
          why_they_bought_generated_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);
      marked_na++;
    }

    /** Pull structured Claude fields out of a t04 row and stitch into a
     *  synthetic transcript. Returns null when there's not enough signal. */
    function stitchT04Cache(cached: {
      pitch_summary?: string | null; why_didnt_close?: string | null;
      qual_summary?: string | null; pain_points?: string[] | string | null;
      desires_goals?: string[] | string | null; motivation_to_show?: string | null;
      objections?: string[] | null; buying_questions?: string[] | null;
    }): string | null {
      const parts: string[] = [];
      if (cached.motivation_to_show) parts.push(`MOTIVATION TO SHOW: ${cached.motivation_to_show}`);
      if (cached.pain_points) {
        const pp = Array.isArray(cached.pain_points) ? cached.pain_points.join('; ') : cached.pain_points;
        if (pp) parts.push(`PAIN POINTS: ${pp}`);
      }
      if (cached.desires_goals) {
        const dg = Array.isArray(cached.desires_goals) ? cached.desires_goals.join('; ') : cached.desires_goals;
        if (dg) parts.push(`DESIRES/GOALS: ${dg}`);
      }
      if (cached.objections?.length) parts.push(`OBJECTIONS: ${cached.objections.join('; ')}`);
      if (cached.buying_questions?.length) parts.push(`BUYING QUESTIONS: ${cached.buying_questions.join('; ')}`);
      if (cached.pitch_summary) parts.push(`PITCH SUMMARY: ${cached.pitch_summary}`);
      if (cached.qual_summary) parts.push(`QUAL SUMMARY: ${cached.qual_summary}`);
      return parts.length >= 3 ? parts.join('\n\n') : null;
    }

    for (const deal of (candidates ?? []) as (DealRow & { closer?: string; date_closed?: string })[]) {
      // Tier 1: no recording URL at all → N/A immediately
      if (!deal.sales_call_recording) {
        await markNA(deal.id, 'no sales_call_recording on deal row');
        continue;
      }

      // Tier 2: classify the URL. Grain has well-formed recording IDs in the
      // URL itself. Fathom share URLs (`/share/{hash}`) hide the numeric
      // recording_id, so we look up t04 by prospect name + closer + date to
      // find the matching Fathom row.
      const grainId = extractGrainIdFromUrl(deal.sales_call_recording);
      const isFathom = !grainId && isFathomUrl(deal.sales_call_recording);

      if (!grainId && !isFathom) {
        await markNA(deal.id, `recording URL is not a Grain or Fathom link (${deal.sales_call_recording.slice(0, 60)})`);
        continue;
      }

      let transcript: string | null = null;

      if (grainId) {
        // Grain path — Tier 3 (t04 cache stitch) then Tier 4 (live Grain fetch)
        const { data: cached } = await sb
          .from('t04_call_recordings')
          .select('prospect_name, pitch_summary, why_didnt_close, qual_summary, pain_points, desires_goals, motivation_to_show, objections, buying_questions, transcript_txt_url')
          .eq('id', grainId)
          .maybeSingle();
        if (cached) transcript = stitchT04Cache(cached);
        if (!transcript && grainToken) {
          transcript = await fetchGrainTranscript(grainId, grainToken);
        }
      } else if (isFathom) {
        // Fathom path — locate the t04 row, then either stitch the cached
        // Claude fields or fetch the live Fathom transcript.
        // Strategy: name match within ±7 days of close-date. Closer is
        // typically a few days before close so we widen the window slightly.
        const dateClosed = deal.date_closed ?? new Date().toISOString().slice(0, 10);
        const d = new Date(dateClosed + 'T00:00:00');
        const dMinus14 = new Date(d); dMinus14.setDate(d.getDate() - 14);
        const dPlus2 = new Date(d); dPlus2.setDate(d.getDate() + 2);
        const iso = (x: Date) => x.toISOString().slice(0, 10);

        const { data: t04rows } = await sb
          .from('t04_call_recordings')
          .select('id, prospect_name, call_date, closer_email, pitch_summary, why_didnt_close, qual_summary, pain_points, desires_goals, motivation_to_show, objections, buying_questions, transcript_txt_url')
          .eq('source', 'fathom')
          .gte('call_date', iso(dMinus14))
          .lte('call_date', iso(dPlus2));

        const targetName = normName(deal.name);
        const match = ((t04rows ?? []) as Array<Record<string, unknown>>).find((r) => {
          const n = normName(r.prospect_name as string | null);
          if (!n || !targetName) return false;
          if (n === targetName) return true;
          // Allow first+last partial — "ellie" matches "ellie williams"
          const tParts = targetName.split(' ');
          const nParts = n.split(' ');
          return tParts.length && nParts.length && tParts[0] === nParts[0]
            && (tParts[tParts.length - 1] === nParts[nParts.length - 1] || tParts.length === 1 || nParts.length === 1);
        });

        if (match) {
          // Tier 3: try cached structured fields
          transcript = stitchT04Cache(match as Parameters<typeof stitchT04Cache>[0]);
          // Tier 4: live Fathom fetch by recording_id (id format: "fathom-{recording_id}")
          if (!transcript && fathomToken) {
            const recordingId = String(match.id).replace(/^fathom-/, '');
            transcript = await fetchFathomTranscriptByRecordingId(fathomToken, recordingId);
          }
        } else {
          // No t04 match — try to extract recording_id from URL (only works
          // for `/calls/{id}` form, not `/share/{hash}`).
          const callsId = extractFathomCallsIdFromUrl(deal.sales_call_recording);
          if (callsId && fathomToken) {
            transcript = await fetchFathomTranscriptByRecordingId(fathomToken, callsId);
          }
        }
      }

      // Tier 5: still no transcript → N/A (prospect barely spoke or recording failed)
      if (!transcript || transcript.length < 200) {
        const src = grainId ? 'Grain' : 'Fathom';
        await markNA(deal.id, `transcript too thin or unavailable from ${src}`);
        continue;
      }

      // Tier 6: analyze with Claude
      try {
        const analysis = await analyzeWithClaude(anthropic, deal, transcript);
        if (analysis.length < 50) {
          await markNA(deal.id, 'Claude returned empty/short analysis');
          continue;
        }
        await sb
          .from('t06_deals_closed')
          .update({
            why_they_bought: analysis,
            why_they_bought_generated_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', deal.id);
        processed++;
      } catch (err) {
        const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        console.error(`[scoring/why-bought] Claude error for ${deal.id} (${deal.name}): ${msg}`);
        failed++;
      }
    }

    console.log(`[scoring/why-bought] processed=${processed} marked_na=${marked_na} failed=${failed}`);
    return { rowsUpserted: processed + marked_na, rowsSkipped: failed };
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export const GET = POST;
