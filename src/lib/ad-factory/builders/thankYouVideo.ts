/**
 * thank_you_video builder — produces one short post-conversion
 * thank-you / next-step video script per approved concept.
 *
 * The TYP (thank-you-page) video is the asset that plays IMMEDIATELY
 * after someone books a call / opts in / submits the application.
 * Goals: confirm the win, reduce buyer's remorse, set the show-up
 * expectation, deliver one piece of value, point at the next step.
 *
 * Length is short by design — 45-90 seconds, conversational. KB scope
 * is ['thank_you'] which pulls the 4 worked TYP examples from the
 * "Thank You Page" Drive folder.
 *
 * Built 2026-05-18 as part of the Marketing Asset Factory.
 */

import { SKILL_MASTER } from '../skill-master';
import { MASTER_FRAMEWORK } from '../master-framework';
import type { JSONSchema } from '../types';
import type { Builder } from './index';
import type { ScriptRow, ScriptPromptOpts } from './shared-types';

interface ThankYouOutput {
  script: string;
  next_step_cta: string;
  word_count: number;
  est_duration_sec: number;
}

const THANK_YOU_SCHEMA: JSONSchema = {
  type: 'object',
  required: ['script', 'next_step_cta', 'word_count', 'est_duration_sec'],
  properties: {
    script:           { type: 'string', description: 'Full thank-you video script — voiceover + sparse [ON-SCREEN: ...] cues. 110-220 words (≈ 45-90s read-aloud). Follow the TYP framework in the KB.' },
    next_step_cta:    { type: 'string', description: 'The exact next-step ask — what the viewer should do RIGHT NOW. Example: "Add the call to your calendar and check your email for the prep doc."' },
    word_count:       { type: 'number', description: 'Word count of the script after writing.' },
    est_duration_sec: { type: 'number', description: 'Estimated read-aloud duration in seconds (words / 2.5).' },
  },
};

function buildThankYouPrompt(o: ScriptPromptOpts): string {
  return [
    'You are writing a THANK-YOU PAGE (TYP) video script for Pro Plan.',
    'This video plays immediately after the prospect books their call,',
    'opts in, or submits the application — they have ALREADY converted.',
    'The job is not to sell again; it is to confirm + de-risk + set the',
    'show-up expectation + deliver one piece of value.',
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
    'THANK-YOU PAGE KNOWLEDGE BASE — worked TYP examples',
    'Pulls the 4 worked TYP scripts from Pat\'s Drive folder.',
    '═══════════════════════════════════════════════════════════',
    '',
    o.kbContext,
    '',
    '═══════════════════════════════════════════════════════════',
    'THANK-YOU VIDEO EXECUTION RULES',
    '═══════════════════════════════════════════════════════════',
    '',
    '1. CONFIRM THE WIN — first 1-2 sentences. "Awesome, you\'re booked',
    '   in for [event]." Acknowledge the decision they just made. Reduce',
    '   buyer\'s remorse.',
    '',
    '2. SET THE EXPECTATION — what happens next, when, by whom.',
    '   "On the call, [closer name] is going to map out [outcome]."',
    '   Tell them the duration, the format, what to bring / think about.',
    '',
    '3. ONE PIECE OF VALUE — micro-deliverable they can act on RIGHT',
    '   NOW. Could be a question to think about, a Loom to watch, a',
    '   doc to skim. Anchors the relationship before the call.',
    '',
    '4. NEXT-STEP CTA — explicit. "Add the call to your calendar,',
    '   check your email for the prep doc, and reply to that email',
    '   with [specific thing]." The next_step_cta field captures this',
    '   exactly.',
    '',
    '5. LENGTH — 110-220 words. 45-90 seconds. No filler. The viewer',
    '   already said yes; respect their time.',
    '',
    '6. TONE — warm but operator-direct. Match Cam\'s voice from the',
    '   ad scripts; soften the agitation, keep the specificity.',
    '',
    '7. [ON-SCREEN: ...] cues — sparse, 2-4 across the whole script,',
    '   highlighting the calendar add, the email subject line, or the',
    '   closer\'s name + face.',
    '',
    'CONCEPT BRIEF (this specific TYP video):',
    `  Title:    ${o.conceptTitle}`,
    `  Category: ${o.conceptCategory}`,
    `  Hook:     ${o.conceptHook}`,
    `  Angle:    ${o.conceptAngle}`,
    o.industry ? `  Industry: ${o.industry}` : '',
    '',
    'Return:',
    '  • script           — 110-220 words, voiceover + sparse [ON-SCREEN] cues',
    '  • next_step_cta    — one explicit ask',
    '  • word_count       — after writing',
    '  • est_duration_sec — words / 2.5, rounded',
  ].filter(Boolean).join('\n');
}

export const thankYouVideoBuilder: Builder = {
  unitType: 'thank_you',
  kbScopeTags: ['thank_you'],
  // Pat 2026-05-20: Thank-You Video skips concept phase. Operator
  // provides the brief directly via the generation's `notes` field and we
  // generate ONE 45-90s thank-you script — no ideation/review step. See
  // generate-concepts route for the synthetic-concept fabrication.
  hasConceptPhase: false,
  scriptSchema: THANK_YOU_SCHEMA,
  buildScriptPrompt: buildThankYouPrompt,
  buildScriptRow: async (aiOutput, concept, generation) => {
    const out = aiOutput as unknown as ThankYouOutput;
    const script = out.script ?? '';
    const computedWords = script.split(/\s+/).filter(Boolean).length;
    const wordCount = Number(out.word_count) || computedWords;
    const row: ScriptRow = {
      concept_id:       concept.id,
      generation_id:    generation.id,
      ad_type:          'thank_you',
      title:            concept.title,
      content:          script,
      category:         concept.category,
      word_count:       wordCount,
      est_duration_sec: Number(out.est_duration_sec) || Math.round(wordCount / 2.5) || null,
      headline:         null,
      image_text:       null,
      visual_direction: null,
      image_url:        null,
      image_format:     null,
      meta: {
        next_step_cta: out.next_step_cta ?? null,
      },
    };
    return row;
  },
};
