/**
 * email_batch builder — produces one email per approved concept.
 *
 * Output shape: subject line + preview text + full body + CTA label.
 * The body is plain-text / markdown (line-break separated). The
 * KB pull is scoped to ['email'] so the model gets Pat's email
 * frameworks + worked examples (Hammer Them, Authority From Out
 * Of Nowhere, etc.) without being drowned in video-ad frameworks.
 *
 * Built 2026-05-18 as part of the Marketing Asset Factory.
 */

import { SKILL_MASTER } from '../skill-master';
import { MASTER_FRAMEWORK } from '../master-framework';
import type { JSONSchema } from '../types';
import type { Builder } from './index';
import type { ScriptRow, ScriptPromptOpts } from './shared-types';

interface EmailOutput {
  subject_line: string;
  preview_text: string;
  body: string;
  cta_label: string;
  word_count: number;
}

const EMAIL_SCHEMA: JSONSchema = {
  type: 'object',
  required: ['subject_line', 'preview_text', 'body', 'cta_label', 'word_count'],
  properties: {
    subject_line: { type: 'string', description: 'Inbox subject line — 4-9 words, curiosity or pattern-interrupt. Avoid emojis.' },
    preview_text: { type: 'string', description: 'Preview text that follows the subject in the inbox preview — 6-12 words that extend the curiosity without giving the punchline.' },
    body:         { type: 'string', description: 'Full email body. Plain text with line breaks. 150-450 words depending on the angle. Follow the email frameworks in the KB (Hammer Them, Authority From Out Of Nowhere, AI-OS, etc.).' },
    cta_label:    { type: 'string', description: 'Final call-to-action button/link label — 2-6 words. Example: "Book a call", "Watch the breakdown", "Apply now".' },
    word_count:   { type: 'number', description: 'Word count of the body field after writing.' },
  },
};

/** Per-email-type contract — length + structure + tone rules. Mirrors the
    concept-level buildEmailTypeBrief in concepts-prompt.ts but at the
    SCRIPT level: tells the model how to actually write THIS one email. */
function emailTypeContract(emailType: string | undefined): string {
  const key = (emailType ?? 'daily').toLowerCase();
  const SHAPES: Record<string, string> = {
    daily:
      [
        'EMAIL TYPE — DAILY:',
        '  • Length: 150-280 words.',
        '  • Shape: hook → one insight or observation → soft CTA.',
        '  • Voice: casual, direct, Pat\'s daily-note cadence.',
        '  • CTA: low-pressure ("reply if useful" / "want the breakdown? book a call").',
        '  • Stands alone — no "in yesterday\'s email…" callbacks unless the angle is the sequence.',
      ].join('\n'),
    case_study:
      [
        'EMAIL TYPE — CASE STUDY:',
        '  • Length: 300-450 words.',
        '  • Shape: setup (where the client was) → mechanism (what we did) → result (specific numbers, named client if possible) → CTA.',
        '  • Voice: proof-led, quantitative. Every claim ties to a number.',
        '  • CTA: medium-pressure ("see if your business is a fit — book a call").',
        '  • Pull real client outcomes from the KB. Do NOT fabricate numbers.',
      ].join('\n'),
    value:
      [
        'EMAIL TYPE — VALUE:',
        '  • Length: 250-400 words.',
        '  • Shape: hook → one actionable insight / framework / mental model → soft CTA.',
        '  • Voice: educational, useful even if the reader never buys.',
        '  • CTA: very soft ("reply if this hits" / "want the full version? book a call"). Build trust through usefulness.',
        '  • No hard sell. The value IS the sell.',
      ].join('\n'),
    promo:
      [
        'EMAIL TYPE — PROMO:',
        '  • Length: 200-350 words.',
        '  • Shape: hook → offer → urgency lever (deadline / scarcity / bonus expiring) → hard CTA.',
        '  • Voice: direct, decisive, strong scarcity language.',
        '  • CTA: explicit ("book your call before [deadline]" / "claim the bonus before it expires").',
        '  • Suitable for offer launches, deadline reminders, last-call sequences.',
      ].join('\n'),
    welcome:
      [
        'EMAIL TYPE — WELCOME SERIES:',
        '  • Length: 200-350 words.',
        '  • Shape: depends on the position in the sequence (encoded in the concept title — "#1", "#2", etc.).',
        '    • Email #1: confirm welcome + who we are + what to expect.',
        '    • Email #2: origin story / why we exist.',
        '    • Email #3+: value drops + soft offer intro.',
        '  • Voice: warm, founder-direct, first-meeting energy.',
        '  • CTA: soft until #3 — the goal is trust + open rates, not conversion.',
      ].join('\n'),
    reengagement:
      [
        'EMAIL TYPE — RE-ENGAGEMENT:',
        '  • Length: 150-280 words.',
        '  • Shape: strong pattern-interrupt opener → empathetic reason-to-care → low-stakes ask.',
        '  • Voice: direct without being needy. Examples: "Still want this?" / "Last email before I remove you" / "Did I do something?"',
        '  • CTA: low-friction — get a REPLY or a CLICK. Not a booking. Re-warm before re-sell.',
      ].join('\n'),
    launch:
      [
        'EMAIL TYPE — LAUNCH SEQUENCE:',
        '  • Length: 250-400 words.',
        '  • Shape: depends on the position in the sequence (encoded in the concept title).',
        '    • Pre-launch: tease + waitlist / cart-not-open-yet.',
        '    • Mid-launch: ramp urgency, deepen proof, handle objections.',
        '    • Cart-close: hard deadline, last-call urgency, no apologies.',
        '  • Voice: tension-building. Each email raises the stakes from the prior.',
        '  • CTA: scales from soft → hard across the arc.',
      ].join('\n'),
  };
  return SHAPES[key] ?? SHAPES.daily;
}

function buildEmailPrompt(o: ScriptPromptOpts): string {
  return [
    'You are writing a marketing email for Pro Plan\'s AI Installation offer.',
    '',
    '═══════════════════════════════════════════════════════════',
    'PRIMARY DIRECTIVE — Pro Plan Ad Writer Skill (V5)',
    'Defines offer language, voice, proof points, and the standard close.',
    'Apply the voice + proof stack — adapt the format from ad to email.',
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
    'EMAIL KNOWLEDGE BASE — Pat\'s email frameworks + worked examples',
    '═══════════════════════════════════════════════════════════',
    '',
    o.kbContext,
    '',
    '═══════════════════════════════════════════════════════════',
    'EMAIL TYPE CONTRACT — operator-selected email shape',
    'Defines length, structure, voice, and CTA pressure for THIS email.',
    'If this conflicts with KB framework defaults, this contract wins.',
    '═══════════════════════════════════════════════════════════',
    '',
    emailTypeContract(o.emailType),
    '',
    '═══════════════════════════════════════════════════════════',
    'EMAIL EXECUTION RULES — read before writing',
    '═══════════════════════════════════════════════════════════',
    '',
    '1. PICK A FRAMEWORK from the KB ("Hammer Them", "Authority From',
    '   Out Of Nowhere", "AI-OS Sequence", etc.) that fits the concept',
    '   angle. Name the framework you chose in your head, then write to',
    '   its beats — do NOT invent a new structure.',
    '',
    '2. SUBJECT + PREVIEW WORK AS A PAIR. The subject earns the open;',
    '   the preview text extends the curiosity. Together they should',
    '   make the reader think "I need to know what\'s inside" without',
    '   spoiling the lead. No emojis, no all-caps shouting.',
    '',
    '3. BODY OPENING — first 1-2 sentences either pattern-interrupt or',
    '   personalise. Never open with "Hope you\'re well" / "I wanted to',
    '   reach out". Email is a one-shot — earn the second paragraph.',
    '',
    '4. BODY STRUCTURE — short paragraphs (1-3 sentences), line breaks',
    '   between every paragraph. Mobile-first formatting. NO walls of',
    '   text. NO bullet lists unless the framework specifically uses',
    '   them (the KB will say).',
    '',
    '5. CONGRUENCE — every line ties to the SINGLE angle from the brief.',
    '   If a paragraph could appear unchanged in a different email, cut',
    '   it or rewrite it to bind it to this specific angle.',
    '',
    '6. CTA — one ask, at the end, phrased as a link. The cta_label is',
    '   the button copy. The body should reference the CTA naturally',
    '   (e.g. "Click here to grab the breakdown") without sounding like',
    '   a hard pitch unless the framework calls for one.',
    '',
    'CONCEPT BRIEF (this specific email):',
    `  Title:    ${o.conceptTitle}`,
    `  Category: ${o.conceptCategory}`,
    `  Hook:     ${o.conceptHook}`,
    `  Angle:    ${o.conceptAngle}`,
    o.industry ? `  Industry: ${o.industry}` : '',
    '',
    'Return:',
    '  • subject_line — 4-9 words',
    '  • preview_text — 6-12 words',
    '  • body         — 150-450 words, plain text with line breaks',
    '  • cta_label    — 2-6 words',
    '  • word_count   — body word count after writing',
  ].filter(Boolean).join('\n');
}

export const emailBatchBuilder: Builder = {
  unitType: 'email',
  kbScopeTags: ['email'],
  hasConceptPhase: true,
  scriptSchema: EMAIL_SCHEMA,
  buildScriptPrompt: buildEmailPrompt,
  buildScriptRow: async (aiOutput, concept, generation) => {
    const out = aiOutput as unknown as EmailOutput;
    const body = out.body ?? '';
    const row: ScriptRow = {
      concept_id:       concept.id,
      generation_id:    generation.id,
      ad_type:          'email',
      title:            concept.title,
      content:          body,
      category:         concept.category,
      word_count:       Number(out.word_count) || body.split(/\s+/).filter(Boolean).length,
      est_duration_sec: null,
      // Re-use the existing copy slots so the dashboard's existing
      // script viewer surfaces the email structure without a new UI:
      //   headline   → subject line (inbox-facing)
      //   image_text → preview text (inbox-facing)
      headline:         out.subject_line ?? null,
      image_text:       out.preview_text ?? null,
      visual_direction: null,
      image_url:        null,
      image_format:     null,
      meta: {
        subject_line: out.subject_line ?? null,
        preview_text: out.preview_text ?? null,
        cta_label:    out.cta_label ?? null,
      },
    };
    return row;
  },
};
