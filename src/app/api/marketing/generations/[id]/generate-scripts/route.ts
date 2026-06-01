// POST /api/marketing/generations/:id/generate-scripts
//
// Reads every approved concept under this generation and dispatches each
// one through the Builder registered for the generation's asset_type
// (video_ad / image_ad today; email_batch / vsl / thank_you_video /
// retargeting_content once those builders ship). Concepts run in parallel
// batches; results land in t42_ad_scripts. Marks the generation
// 'complete' on success.
//
// Refactor 2026-05-18: extracted the per-ad-type branching into
// src/lib/ad-factory/builders/ so new asset families plug in without
// touching this route.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { callStructuredAI, fetchKBContext } from '@/lib/ad-factory/ai';
import { getBuilder } from '@/lib/ad-factory/builders';
import type { ConceptRow, GenerationRow } from '@/lib/ad-factory/builders/shared-types';
import type { AssetType } from '@/lib/ad-factory/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Haiku is fast enough that 5 concepts in flight at once won't hit rate
// limits. Bumps total throughput ~2x vs the Convex original.
const SCRIPT_BATCH_SIZE = 5;

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { data: concepts, error: cErr } = await supa
    .from('t41_ad_concepts')
    .select('*')
    .eq('generation_id', id)
    .eq('approved', true)
    .order('created_at', { ascending: true });
  if (cErr) return NextResponse.json({ error: cErr.message }, { status: 500 });
  if (!concepts || concepts.length === 0) {
    return NextResponse.json({ error: 'no_approved_concepts' }, { status: 400 });
  }

  // Pull the generation row — we need asset_type for dispatch + the
  // reference_image_urls list for image_ad's vision blocks + the category
  // column (carries email_type for email_batch).
  const { data: genRow } = await supa
    .from('t40_ad_generations')
    .select('id, asset_type, reference_image_urls, category')
    .eq('id', id)
    .single();
  if (!genRow) return NextResponse.json({ error: 'generation_not_found' }, { status: 404 });

  const generation: GenerationRow = {
    id: genRow.id,
    asset_type: genRow.asset_type,
    reference_image_urls:
      Array.isArray(genRow.reference_image_urls) && genRow.reference_image_urls.length > 0
        ? (genRow.reference_image_urls as string[])
        : null,
    category: (genRow.category as string | null) ?? null,
  };

  const builder = getBuilder(generation.asset_type as AssetType);
  const referenceImageUrls = generation.reference_image_urls;

  await supa.from('t40_ad_generations').update({ status: 'generating', error: null }).eq('id', id);

  const kbContext = await fetchKBContext(
    builder.kbScopeTags.length > 0 ? builder.kbScopeTags : undefined,
  );
  let scriptsWritten = 0;
  let scriptsErrored = 0;

  const list = concepts as ConceptRow[];
  for (let i = 0; i < list.length; i += SCRIPT_BATCH_SIZE) {
    const batch = list.slice(i, i + SCRIPT_BATCH_SIZE);
    const settled = await Promise.allSettled(batch.map(async (concept) => {
      const promptOpts = {
        kbContext,
        conceptTitle:    concept.title,
        conceptHook:     concept.hook,
        conceptAngle:    concept.angle,
        conceptCategory: concept.category,
        industry:        concept.industry ?? undefined,
        hasReferences:   !!referenceImageUrls,
        // For email_batch only — the generation's `category` column carries
        // the operator-picked email_type (daily / case_study / value / etc.).
        // Other builders ignore this field.
        emailType:       generation.asset_type === 'email_batch'
          ? (generation.category ?? undefined)
          : undefined,
      };

      // Vision references only matter for image_ad today. Other builders
      // ignore them. We still pass them blanket — Anthropic's API treats
      // extra image blocks as benign context.
      const refs = builder.unitType === 'image' ? (referenceImageUrls ?? undefined) : undefined;

      // Build the prompt ONCE and capture it so we can persist it alongside
      // the script row. Lets the UI surface a "View prompt" toggle so the
      // operator can audit which KB entries actually got injected per row.
      const promptText = builder.buildScriptPrompt(promptOpts);
      const aiOutput = await callStructuredAI(
        promptText,
        builder.scriptSchema,
        refs,
      );
      const row = await builder.buildScriptRow(aiOutput, concept, generation);
      return { ...row, system_prompt: promptText };
    }));

    const okRows: Record<string, unknown>[] = [];
    for (const r of settled) {
      if (r.status === 'fulfilled') {
        okRows.push(r.value as unknown as Record<string, unknown>);
      } else {
        console.error('[generate-scripts] concept failed:', r.reason);
      }
    }
    scriptsErrored += settled.length - okRows.length;

    if (okRows.length > 0) {
      const { error: insErr } = await supa.from('t42_ad_scripts').insert(okRows);
      if (insErr) {
        console.error('[generate-scripts] insert error:', insErr.message);
        scriptsErrored += okRows.length;
      } else {
        scriptsWritten += okRows.length;
      }
    }
  }

  if (scriptsWritten === 0 && scriptsErrored > 0) {
    await supa.from('t40_ad_generations').update({ status: 'error', error: `All ${scriptsErrored} scripts failed.` }).eq('id', id);
    return NextResponse.json({ error: 'all_scripts_failed', errored: scriptsErrored }, { status: 500 });
  }

  await supa.from('t40_ad_generations').update({ status: 'complete', error: scriptsErrored > 0 ? `${scriptsErrored} script(s) failed; rest succeeded` : null }).eq('id', id);
  return NextResponse.json({ ok: true, written: scriptsWritten, errored: scriptsErrored });
}
