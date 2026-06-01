/**
 * vsl builder — produces one long-form VSL (video sales letter) script
 * per approved concept.
 *
 * Output: structured opener / body / close beats + the full stitched
 * script for the operator to copy into their teleprompter. KB scope is
 * ['vsl'] — pulls whatever VSL frameworks and worked example scripts you
 * have loaded into the knowledge base.
 *
 * Part of the Marketing Asset Factory.
 */

import { SKILL_MASTER } from '../skill-master';
import { MASTER_FRAMEWORK } from '../master-framework';
import type { JSONSchema } from '../types';
import type { Builder } from './index';
import type { ScriptRow, ScriptPromptOpts } from './shared-types';

interface VSLOutput {
  opener: string;
  body: string;
  close: string;
  word_count: number;
  est_duration_sec: number;
}

const VSL_SCHEMA: JSONSchema = {
  type: 'object',
  required: ['opener', 'body', 'close', 'word_count', 'est_duration_sec'],
  properties: {
    opener:           { type: 'string', description: 'OPENER beat — hook + credibility + offer drop + permission to keep watching. 150-350 words. Follow the VSL Framework opener structure in the KB.' },
    body:             { type: 'string', description: 'BODY beat — pain points, anti-guru positioning, mechanism, proof stack, story. 800-1800 words. This is where the persuasion lives.' },
    close:            { type: 'string', description: 'CLOSE beat — offer ladder, recap, CTA, 3-step path. 200-450 words. Ends with the explicit ask.' },
    word_count:       { type: 'number', description: 'Total word count across opener + body + close.' },
    est_duration_sec: { type: 'number', description: 'Estimated read-aloud duration in seconds (≈ word_count / 2.5, conversational pace).' },
  },
};

function buildVSLPrompt(o: ScriptPromptOpts): string {
  return [
    'You are writing a long-form VSL (video sales letter) script for Pro Plan.',
    '',
    '═══════════════════════════════════════════════════════════',
    'PRIMARY DIRECTIVE — Pro Plan Voice + Offer Mechanics',
    'Use the offer language, proof points, voice, and standard close',
    'from the Ad Writer Skill below. A VSL is just a longer expression',
    'of the same brand voice.',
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
    'VSL KNOWLEDGE BASE — frameworks + worked examples',
    'Includes: whatever direct-response frameworks and worked example',
    'scripts you have loaded into the VSL knowledge base.',
    '═══════════════════════════════════════════════════════════',
    '',
    o.kbContext,
    '',
    '═══════════════════════════════════════════════════════════',
    'VSL EXECUTION RULES — read before writing',
    '═══════════════════════════════════════════════════════════',
    '',
    '1. PICK A FRAMEWORK from the KB based on the concept category /',
    '   awareness level:',
    '     • Direct Lead framework         → solution-aware buyers',
    '     • Indirect Lead framework       → problem-aware buyers',
    '     • Masterclass Opener/Body/Close → unaware / cold traffic',
    '     • Operator / founder framework  → operator-style pitch',
    '   The hook + angle in the brief dictates which one fits. Do NOT',
    '   blend frameworks — pick one and execute it beat-for-beat.',
    '',
    '2. OPENER (150-350 words) — must include:',
    '     • Hook (matches one of the 18 Winning Hook Types)',
    '     • Big promise tied to the angle',
    '     • Credibility stack (specific numbers, pulled from your own KB',
    '       proof rows, not invented)',
    '     • Offer drop early (tell them what',
    '       you\'re selling in the first 90 seconds so the rest is permission-',
    '       earned, not bait-and-switch)',
    '     • "Why listen to me" / "what you\'ll learn" beat',
    '',
    '3. BODY (800-1800 words) — beat sequence:',
    '     • Pain points (4-8 specific, named — not generic)',
    '     • Anti-guru / anti-status-quo positioning (kill the alternatives)',
    '     • Mechanism / 3-step framework (named, repeatable)',
    '     • Proof stack (case studies, screenshots-by-words, named',
    '       wins — use proof from the KB, do not fabricate)',
    '     • Story beat — origin / transformation / "why I built this"',
    '     • Objection handling — pre-empt the top 3 objections inline',
    '',
    '4. CLOSE (200-450 words):',
    '     • Recap the promise',
    '     • Offer ladder (DIY course / mastermind / DFY — pick the one',
    '       in the concept brief or default to "book a call to find the',
    '       right fit")',
    '     • 3-step CTA (click → book → on the call we map it out)',
    '     • Social proof footer (Trustpilot / public reviews)',
    '',
    '5. CONGRUENCE — every beat reinforces the SINGLE angle from the',
    '   brief. If a paragraph could appear unchanged in a different VSL,',
    '   rewrite it. No "this could be any VSL" filler.',
    '',
    '6. VOICE — conversational, specific dollar amounts (never rounded),',
    '   direct, confident without being unprofessional.',
    '   Match the founder\'s recorded VSL voice (load your own reference',
    '   VSL script into the KB so the model can mirror it).',
    '',
    'CONCEPT BRIEF (this specific VSL):',
    `  Title:    ${o.conceptTitle}`,
    `  Category: ${o.conceptCategory}`,
    `  Hook:     ${o.conceptHook}`,
    `  Angle:    ${o.conceptAngle}`,
    o.industry ? `  Industry: ${o.industry}` : '',
    '',
    'Return:',
    '  • opener           — 150-350 words',
    '  • body             — 800-1800 words',
    '  • close            — 200-450 words',
    '  • word_count       — total across the three beats',
    '  • est_duration_sec — words / 2.5, rounded',
  ].filter(Boolean).join('\n');
}

function stitchFullScript(out: VSLOutput): string {
  const parts: string[] = [];
  if (out.opener) parts.push('═══ OPENER ═══', '', out.opener, '');
  if (out.body)   parts.push('═══ BODY ═══',   '', out.body,   '');
  if (out.close)  parts.push('═══ CLOSE ═══',  '', out.close);
  return parts.join('\n');
}

export const vslBuilder: Builder = {
  unitType: 'vsl',
  kbScopeTags: ['vsl'],
  // Pat 2026-05-20: VSL skips concept phase. Operator provides the brief
  // directly via the generation's `notes` field and we generate ONE full
  // VSL — no ideation/review step. generate-concepts route fabricates a
  // synthetic concept from the brief so the rest of the pipeline (script
  // generation) works unchanged.
  hasConceptPhase: false,
  scriptSchema: VSL_SCHEMA,
  buildScriptPrompt: buildVSLPrompt,
  buildScriptRow: async (aiOutput, concept, generation) => {
    const out = aiOutput as unknown as VSLOutput;
    const fullScript = stitchFullScript(out);
    const computedWords = fullScript.split(/\s+/).filter(Boolean).length;
    const wordCount = Number(out.word_count) || computedWords;
    const row: ScriptRow = {
      concept_id:       concept.id,
      generation_id:    generation.id,
      ad_type:          'vsl',
      title:            concept.title,
      content:          fullScript,
      category:         concept.category,
      word_count:       wordCount,
      est_duration_sec: Number(out.est_duration_sec) || Math.round(wordCount / 2.5) || null,
      headline:         null,
      image_text:       null,
      visual_direction: null,
      image_url:        null,
      image_format:     null,
      meta: {
        opener: out.opener ?? null,
        body:   out.body ?? null,
        close:  out.close ?? null,
      },
    };
    return row;
  },
};
