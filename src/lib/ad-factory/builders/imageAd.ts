/**
 * image_ad builder — produces one Meta image ad (headline + on-image
 * text + Facebook copy + gpt-image-1 image) per approved concept.
 *
 * Wraps the existing scripts-prompt.ts buildImageScriptPrompt +
 * IMAGE_SCRIPT_SCHEMA + generateImage with no behaviour change. Extracted
 * from generate-scripts/route.ts on 2026-05-18 as part of the Marketing
 * Asset Factory generalisation.
 */

import { IMAGE_SCRIPT_SCHEMA, buildImageScriptPrompt } from '../scripts-prompt';
import { generateImage } from '../ai';
import type { Builder } from './index';
import type { ScriptRow } from './shared-types';

interface ImageOutput {
  image_format: 'bold_poster' | 'document_mockup' | 'social_mockup' | 'warning_notice';
  headline: string;
  image_text: string;
  full_copy: string;
  visual_direction: string;
}

const VALID_IMAGE_FORMATS = new Set([
  'bold_poster', 'document_mockup', 'social_mockup', 'warning_notice',
]);

export const imageAdBuilder: Builder = {
  unitType: 'image',
  kbScopeTags: [],
  hasConceptPhase: true,
  scriptSchema: IMAGE_SCRIPT_SCHEMA,
  buildScriptPrompt: (opts) => buildImageScriptPrompt(opts),
  buildScriptRow: async (aiOutput, concept, generation) => {
    const out = aiOutput as unknown as ImageOutput;

    // Image generation — best-effort. If it fails (or no OPENAI_API_KEY)
    // we still save the copy + visual_direction so the team can render
    // the image themselves.
    let imageUrl: string | null = null;
    try {
      imageUrl = await generateImage(out.visual_direction, 'square');
    } catch (e) {
      console.error(`[image_ad builder] image gen failed for ${concept.id}:`, e);
    }

    // Defensive: only persist image_format if it matches the schema enum.
    // The DB has a CHECK constraint that will reject anything else.
    const imageFormat = VALID_IMAGE_FORMATS.has(out.image_format) ? out.image_format : null;

    const row: ScriptRow = {
      concept_id:       concept.id,
      generation_id:    generation.id,
      ad_type:          'image',
      title:            concept.title,
      content:          out.full_copy,
      category:         concept.category,
      word_count:       (out.full_copy ?? '').split(/\s+/).length,
      est_duration_sec: null,
      headline:         out.headline,
      image_text:       out.image_text,
      visual_direction: out.visual_direction,
      image_url:        imageUrl,
      image_format:     imageFormat,
      meta:             null,
    };
    return row;
  },
};
