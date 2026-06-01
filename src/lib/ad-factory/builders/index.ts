/**
 * Marketing Asset Factory — builder registry.
 *
 * Each AssetType maps to a Builder that knows how to produce one
 * "unit" of that asset (one ad, one email, one VSL script, etc.).
 *
 * The script-generation route iterates over approved concepts and
 * dispatches to the right builder. New asset types are added by
 * dropping a new file into this folder and registering it in the
 * BUILDERS map at the bottom.
 *
 * History: split out 2026-05-18 from generate-scripts/route.ts when
 * the Ad Factory was generalised into the Marketing Asset Factory.
 * The original behaviour for video_ad + image_ad is preserved
 * verbatim — those files are just re-homed versions of the original
 * inline branches.
 */

import type { JSONSchema, AssetType, KBTag } from '../types';
import type { ConceptRow, GenerationRow, ScriptRow, ScriptPromptOpts } from './shared-types';

export interface Builder {
  /** What gets persisted on t41_ad_concepts.ad_type + t42_ad_scripts.ad_type
      for units this builder produces. The legacy buckets keep 'video'/'image'
      so existing UI keeps working. */
  unitType: 'video' | 'image' | 'email' | 'vsl' | 'thank_you' | 'retargeting';

  /** KB tags this builder pulls. 'general' is always added automatically. */
  kbScopeTags: KBTag[];

  /** True when the asset type has an ideation phase (concepts → review →
      scripts). False when it goes straight to a single output. Used by the
      generate route to decide whether to run the concept step. */
  hasConceptPhase: boolean;

  /** JSON schema describing the AI tool-use output shape for the script step. */
  scriptSchema: JSONSchema;

  /** Build the full prompt for the script-generation Claude call. */
  buildScriptPrompt(opts: ScriptPromptOpts): string;

  /** Convert the AI output + concept context into a row ready to insert
      into t42_ad_scripts. May trigger image generation / other side effects. */
  buildScriptRow(
    aiOutput: Record<string, unknown>,
    concept: ConceptRow,
    generation: GenerationRow,
  ): Promise<ScriptRow>;
}

// Builder files. Each is self-contained and exports a `builder` constant.
import { videoAdBuilder } from './videoAd';
import { imageAdBuilder } from './imageAd';
import { emailBatchBuilder } from './emailBatch';
import { vslBuilder } from './vsl';
import { thankYouVideoBuilder } from './thankYouVideo';
import { retargetingContentBuilder } from './retargetingContent';

/** Registry. New AssetTypes plug in here. */
export const BUILDERS: Record<AssetType, Builder> = {
  video_ad:            videoAdBuilder,
  image_ad:            imageAdBuilder,
  email_batch:         emailBatchBuilder,
  vsl:                 vslBuilder,
  thank_you_video:     thankYouVideoBuilder,
  retargeting_content: retargetingContentBuilder,
};

export function getBuilder(assetType: AssetType): Builder {
  const b = BUILDERS[assetType];
  if (!b) throw new Error(`Unknown asset_type: ${assetType}`);
  return b;
}
