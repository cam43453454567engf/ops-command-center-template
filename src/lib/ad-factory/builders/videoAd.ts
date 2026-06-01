/**
 * video_ad builder — produces one Meta video ad script per approved concept.
 *
 * Wraps the existing scripts-prompt.ts buildVideoScriptPrompt + VIDEO_SCRIPT_SCHEMA
 * with no behaviour change. Extracted from generate-scripts/route.ts on
 * 2026-05-18 as part of the Marketing Asset Factory generalisation.
 */

import { VIDEO_SCRIPT_SCHEMA, buildVideoScriptPrompt } from '../scripts-prompt';
import type { Builder } from './index';
import type { ScriptRow } from './shared-types';

interface VideoOutput {
  script: string;
  word_count: number;
  est_duration_sec: number;
}

export const videoAdBuilder: Builder = {
  unitType: 'video',
  // Currently pulls every KB entry (legacy default). Once existing entries
  // are retagged in the KB UI we can scope this down to ['video_ad'].
  kbScopeTags: [],
  hasConceptPhase: true,
  scriptSchema: VIDEO_SCRIPT_SCHEMA,
  buildScriptPrompt: buildVideoScriptPrompt,
  buildScriptRow: async (aiOutput, concept, generation) => {
    const out = aiOutput as unknown as VideoOutput;
    const row: ScriptRow = {
      concept_id:       concept.id,
      generation_id:    generation.id,
      ad_type:          'video',
      title:            concept.title,
      content:          out.script,
      category:         concept.category,
      word_count:       Number(out.word_count) || (out.script ?? '').split(/\s+/).length,
      est_duration_sec: Number(out.est_duration_sec) || null,
      headline:         null,
      image_text:       null,
      visual_direction: null,
      image_url:        null,
      image_format:     null,
      meta:             null,
    };
    return row;
  },
};
