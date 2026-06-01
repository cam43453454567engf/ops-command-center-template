/**
 * retargeting_content builder — produces one piece of retargeting
 * content (short-form ad copy targeted at warm audiences who already
 * watched a video / visited a page / booked a call that didn't show).
 *
 * Retargeting differs from cold-traffic ads:
 *   • Assume the viewer already knows the offer exists
 *   • Lead with the objection / friction blocking the next step
 *   • Use named proof (specific clients, screenshots-by-words)
 *   • Shorter — 30-60s vs cold's 60-90s
 *
 * KB scope is ['retargeting'] which pulls Pat's retargeting
 * frameworks + the worked examples in the Drive folder.
 *
 * Built 2026-05-18 as part of the Marketing Asset Factory.
 */

import { SKILL_MASTER } from '../skill-master';
import { MASTER_FRAMEWORK } from '../master-framework';
import type { JSONSchema } from '../types';
import type { Builder } from './index';
import type { ScriptRow, ScriptPromptOpts } from './shared-types';

interface RetargetingOutput {
  headline:         string;
  script:           string;
  full_copy:        string;
  audience_segment: string;
  word_count:       number;
  est_duration_sec: number;
}

const RETARGETING_SCHEMA: JSONSchema = {
  type: 'object',
  required: ['headline', 'script', 'full_copy', 'audience_segment', 'word_count', 'est_duration_sec'],
  properties: {
    headline:         { type: 'string', description: '3-7 word headline that goes ABOVE the ad in the Meta feed.' },
    script:           { type: 'string', description: 'Full retargeting video script — voiceover + sparse [ON-SCREEN] cues. 75-150 words (≈ 30-60s read-aloud).' },
    full_copy:        { type: 'string', description: 'Facebook primary text body that appears above the video — 40-100 words. Direct, addresses the specific friction.' },
    audience_segment: { type: 'string', description: 'Which retargeting segment this asset is built for. Example: "Video watchers 50%+ no call booked", "Calendar abandoners", "Show-no-shows", "Page viewers / no opt-in".' },
    word_count:       { type: 'number', description: 'Word count of the script field after writing.' },
    est_duration_sec: { type: 'number', description: 'Estimated read-aloud duration in seconds (words / 2.5).' },
  },
};

function buildRetargetingPrompt(o: ScriptPromptOpts): string {
  return [
    'You are writing a RETARGETING ad for Pro Plan\'s AI Installation offer.',
    'The viewer is WARM — they have already engaged (watched a video, visited a',
    'page, booked-then-no-showed, or opted in but didn\'t book). Do NOT pitch',
    'them like cold traffic. Acknowledge they\'ve seen us before, address the',
    'specific friction blocking the next step, and push them across it.',
    '',
    '═══════════════════════════════════════════════════════════',
    'PRIMARY DIRECTIVE — Pro Plan Voice + Offer Mechanics',
    '═══════════════════════════════════════════════════════════',
    '',
    SKILL_MASTER,
    '',
    '═══════════════════════════════════════════════════════════',
    'SECONDARY FRAMEWORK — Master Direct-Response Principles',
    '═══════════════════════════════════════════════════════════',
    '',
    MASTER_FRAMEWORK,
    '',
    '═══════════════════════════════════════════════════════════',
    'RETARGETING KNOWLEDGE BASE — frameworks + worked examples',
    '═══════════════════════════════════════════════════════════',
    '',
    o.kbContext,
    '',
    '═══════════════════════════════════════════════════════════',
    'RETARGETING EXECUTION RULES — read before writing',
    '═══════════════════════════════════════════════════════════',
    '',
    '1. NAME THE SEGMENT — set audience_segment to the specific warm',
    '   list this ad is for. Examples:',
    '     • "Video watchers 50%+ / no call booked"',
    '     • "Calendar abandoners — opened booking page, didn\'t book"',
    '     • "Show-no-shows — booked but didn\'t join"',
    '     • "Application started, not submitted"',
    '     • "Lead magnet opt-ins / no call booked"',
    '   If the concept brief implies a segment, use that. Otherwise',
    '   pick the segment that the angle most cleanly matches.',
    '',
    '2. OPEN WITH ACKNOWLEDGEMENT — the viewer has seen us before.',
    '   Patterns that work:',
    '     • "If you watched the breakdown but didn\'t book a call,',
    '        here\'s the thing most people miss…"',
    '     • "I noticed you didn\'t make it to the call — no stress,',
    '        here\'s what we would have covered…"',
    '     • "You opened the page. You read the offer. You closed the',
    '        tab. Here\'s why that hesitation costs you…"',
    '   DO NOT re-introduce the offer from zero. They know what it is.',
    '',
    '3. ADDRESS THE FRICTION — name the SPECIFIC objection blocking',
    '   the next step. Common ones the KB documents:',
    '     • "Too expensive" → ROI / payback math',
    '     • "Will it work for my industry?" → industry-specific proof',
    '     • "Will I get the time back?" → 90-day timeline math',
    '     • "Is this just another agency?" → anti-positioning',
    '   Pick the friction the angle implies and answer it head-on.',
    '',
    '4. ONE PROOF POINT — named, specific. "Last week one of our',
    '   clients in [industry] went from X to Y in [timeframe]." Use',
    '   proof from the KB, do NOT fabricate.',
    '',
    '5. CTA — explicit, low-friction next step ("Book the call",',
    '   "Reply YES and I\'ll send you the breakdown"). For show-no-show',
    '   segments, the CTA is "rebook" not "book".',
    '',
    '6. LENGTH — script 75-150 words (30-60s). full_copy 40-100',
    '   words. Tighter than cold ads — they\'ve already invested',
    '   attention in us, don\'t make them re-pay it.',
    '',
    '7. CONGRUENCE — headline + script + full_copy + audience_segment',
    '   all reinforce the SAME friction + the SAME next step. They\'re',
    '   one ad across four surfaces, not four mini-ads.',
    '',
    'CONCEPT BRIEF (this specific retargeting asset):',
    `  Title:    ${o.conceptTitle}`,
    `  Category: ${o.conceptCategory}`,
    `  Hook:     ${o.conceptHook}`,
    `  Angle:    ${o.conceptAngle}`,
    o.industry ? `  Industry: ${o.industry}` : '',
    '',
    'Return:',
    '  • headline         — 3-7 words',
    '  • script           — 75-150 words, voiceover + sparse [ON-SCREEN] cues',
    '  • full_copy        — 40-100 words, Facebook primary text',
    '  • audience_segment — named retargeting segment',
    '  • word_count       — script word count after writing',
    '  • est_duration_sec — script words / 2.5, rounded',
  ].filter(Boolean).join('\n');
}

export const retargetingContentBuilder: Builder = {
  unitType: 'retargeting',
  kbScopeTags: ['retargeting'],
  hasConceptPhase: true,
  scriptSchema: RETARGETING_SCHEMA,
  buildScriptPrompt: buildRetargetingPrompt,
  buildScriptRow: async (aiOutput, concept, generation) => {
    const out = aiOutput as unknown as RetargetingOutput;
    const script = out.script ?? '';
    const computedWords = script.split(/\s+/).filter(Boolean).length;
    const wordCount = Number(out.word_count) || computedWords;
    const row: ScriptRow = {
      concept_id:       concept.id,
      generation_id:    generation.id,
      ad_type:          'retargeting',
      title:            concept.title,
      content:          out.full_copy ?? script,
      category:         concept.category,
      word_count:       wordCount,
      est_duration_sec: Number(out.est_duration_sec) || Math.round(wordCount / 2.5) || null,
      headline:         out.headline ?? null,
      image_text:       null,
      visual_direction: null,
      image_url:        null,
      image_format:     null,
      meta: {
        audience_segment: out.audience_segment ?? null,
        script:           script,
        full_copy:        out.full_copy ?? null,
      },
    };
    return row;
  },
};
