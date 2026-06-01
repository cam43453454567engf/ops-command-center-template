// POST /api/marketing/generations/:id/generate-concepts
//
// Synchronous AI step (~30-60s). Sets status='ideating', calls Anthropic
// with the KB + the generation's brief, inserts concept rows, sets
// status='reviewing'. The closer reviews + approves on the detail page,
// then triggers /generate-scripts.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { callStructuredAI, fetchKBContext } from '@/lib/ad-factory/ai';
import {
  CONCEPT_OUTPUT_SCHEMA,
  buildConceptPrompt,
  CONCEPT_AD_TYPE_FOR_ASSET,
} from '@/lib/ad-factory/concepts-prompt';
import { getBuilder } from '@/lib/ad-factory/builders';
import type { AssetType } from '@/lib/ad-factory/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type ConceptAdType = 'video' | 'image' | 'email' | 'vsl' | 'thank_you' | 'retargeting';

interface AIConcept {
  title: string;
  category: string;
  hook: string;
  angle: string;
  ad_type: ConceptAdType;
  industry?: string;
}

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Load the generation row
  const { data: gen, error: gErr } = await supa
    .from('t40_ad_generations')
    .select('*')
    .eq('id', id)
    .single();
  if (gErr || !gen) return NextResponse.json({ error: gErr?.message ?? 'not_found' }, { status: 404 });

  // Mark in-progress
  await supa.from('t40_ad_generations').update({ status: 'ideating', error: null }).eq('id', id);

  try {
    // Dispatch on asset_type (post-0074 schema). Fall back to legacy
    // ad_type if a row pre-dates the migration backfill.
    const assetType = (gen.asset_type as AssetType | undefined)
      ?? (gen.ad_type === 'image' ? 'image_ad' : 'video_ad');

    const builder = getBuilder(assetType);
    const expectedAdType = CONCEPT_AD_TYPE_FOR_ASSET[assetType];

    // Builders that skip the concept phase (VSL, Thank-You Video) get a
    // single synthetic concept fabricated from the operator's brief.
    // The downstream script builder reads concept.hook + concept.angle,
    // so we plant the brief there. The UI auto-advances past the review
    // step (status jumps straight from 'ideating' to 'reviewing' with one
    // pre-approved row).
    if (!builder.hasConceptPhase) {
      const brief = (gen.notes ?? '').trim();
      const syntheticHook = brief.slice(0, 240) || 'Operator-provided brief';
      const syntheticAngle = brief || 'See additional notes for full brief.';
      const synthetic = {
        generation_id: id,
        title:    gen.name || `${assetType.replace('_', ' ')} from brief`,
        category: 'A',
        hook:     syntheticHook,
        angle:    syntheticAngle,
        industry: gen.industry ?? null,
        ad_type:  expectedAdType,
        approved: true,
      };
      const { error: insErr } = await supa.from('t41_ad_concepts').insert([synthetic]);
      if (insErr) throw new Error(`concepts insert: ${insErr.message}`);
      await supa.from('t40_ad_generations').update({ status: 'reviewing' }).eq('id', id);
      return NextResponse.json({ ok: true, count: 1, synthetic: true });
    }

    // KB context is scoped to the builder's tags so the model only
    // sees the relevant frameworks for this asset family.
    const kbContext = await fetchKBContext(
      builder.kbScopeTags.length > 0 ? builder.kbScopeTags : undefined,
    );

    const prompt = buildConceptPrompt({
      kbContext,
      assetType,
      quantity: gen.quantity,
      category: gen.category ?? undefined,
      industry: gen.industry ?? undefined,
      notes:    gen.notes ?? undefined,
    });
    const result = await callStructuredAI(prompt, CONCEPT_OUTPUT_SCHEMA);
    const concepts = (result.concepts ?? []) as AIConcept[];

    if (concepts.length === 0) {
      throw new Error('AI returned 0 concepts');
    }

    // Insert in bulk. Auto-approved by default — operator deselects the
    // ones they don't want before clicking Generate Scripts.
    const rows = concepts.map((c) => ({
      generation_id: id,
      title:    c.title,
      category: (c.category ?? 'A').toUpperCase().slice(0, 1),
      hook:     c.hook,
      angle:    c.angle,
      industry: c.industry ?? gen.industry ?? null,
      ad_type:  expectedAdType,
      approved: true,
    }));
    const { error: insErr } = await supa.from('t41_ad_concepts').insert(rows);
    if (insErr) throw new Error(`concepts insert: ${insErr.message}`);

    await supa.from('t40_ad_generations').update({ status: 'reviewing' }).eq('id', id);
    return NextResponse.json({ ok: true, count: rows.length });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'unknown_error';
    await supa.from('t40_ad_generations').update({ status: 'error', error: msg }).eq('id', id);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
