// Prompt + schema for the concept-generation step.
//
// Extended 2026-05-18 from video/image-only to all 6 asset types:
// video_ad, image_ad, email_batch, vsl, thank_you_video, retargeting_content.
// Each asset type uses the same per-concept output shape (title, category,
// hook, angle, ad_type) but the PROMPT is asset-aware so the AI produces
// hooks + angles tuned to the medium (e.g. subject lines for emails,
// long-form openers for VSLs, segment + friction callouts for retargeting).

import type { JSONSchema, AssetType } from './types';
import { SKILL_MASTER } from './skill-master';
import { MASTER_FRAMEWORK } from './master-framework';

export const CONCEPT_OUTPUT_SCHEMA: JSONSchema = {
  type: 'object',
  required: ['concepts'],
  properties: {
    concepts: {
      type: 'array',
      items: {
        type: 'object',
        required: ['title', 'category', 'hook', 'angle', 'ad_type'],
        properties: {
          title:    { type: 'string', description: 'Short label (4-8 words) summarising the concept' },
          category: { type: 'string', enum: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], description: 'Category bucket. For video/image ads: A=Clean Direct, B=Polarizing, C=Quote-Woven, D=Storytelling, E=In-Feed VSL, F=Screen Recording, G=Higgsfield Multi-Hook. For non-ad assets, use A (Clean Direct) as default unless the framework calls for B (Polarizing) or D (Storytelling).' },
          hook:     { type: 'string', description: 'The opening line / subject line / first-3-seconds attention grab. Must be a NEW line, not a lift from the KB example bank.' },
          angle:    { type: 'string', description: '1-2 sentences explaining the persuasive angle. Must name the specific mechanism, proof, audience moment, or insight that makes this concept distinct.' },
          ad_type:  { type: 'string', enum: ['video', 'image', 'email', 'vsl', 'thank_you', 'retargeting'], description: 'Which downstream builder this concept feeds. Set to the value specified in the generation brief — do not override.' },
          industry: { type: 'string', description: 'Target industry / niche (optional)' },
        },
      },
    },
  },
};

/** Map asset_type to the concept.ad_type value that downstream builders
    expect. Each asset_type produces concepts of exactly ONE ad_type. */
export const CONCEPT_AD_TYPE_FOR_ASSET: Record<AssetType, 'video' | 'image' | 'email' | 'vsl' | 'thank_you' | 'retargeting'> = {
  video_ad:            'video',
  image_ad:            'image',
  email_batch:         'email',
  vsl:                 'vsl',
  thank_you_video:     'thank_you',
  retargeting_content: 'retargeting',
};

export function buildConceptPrompt(opts: {
  kbContext: string;
  /** Which asset family is being generated. Drives the prompt flavour. */
  assetType: AssetType;
  quantity: number;
  category?: string;
  industry?: string;
  notes?: string;
}): string {
  const { kbContext, assetType, quantity, category, industry, notes } = opts;

  const industryLine = industry ? `\nTarget industry: ${industry}` : '';
  const notesBlock = notes ? [
    '',
    '═══════════════════════════════════════════════════════════',
    'OPERATOR\'S CREATIVE BRIEF (highest priority — this is the seed):',
    '═══════════════════════════════════════════════════════════',
    notes,
    '',
  ].join('\n') : '';

  // ── Per-asset prompt section ────────────────────────────────────────────
  // Each asset family gets its own "what we're making + execution rules"
  // block. The KB context fed in upstream is already scoped to the
  // matching tag (e.g. 'email' → email KB rows only), so the model
  // operates on the right reference material.
  const assetBrief = buildAssetBrief(assetType, quantity, category);
  const expectedConceptAdType = CONCEPT_AD_TYPE_FOR_ASSET[assetType];

  return [
    'You are an elite creative strategist for Pro Plan\'s AI Installation offer (custom AI agents for B2B service businesses, $10-50k builds).',
    '',
    '═══════════════════════════════════════════════════════════',
    'PRIMARY DIRECTIVE — Pro Plan Ad Writer Skill (V5)',
    'This is non-negotiable. Defines offer language, voice, the 4',
    'ad categories, the standard close, the anti-patterns, and the',
    'production checklist. Where this conflicts with anything below,',
    'this wins.',
    '═══════════════════════════════════════════════════════════',
    '',
    SKILL_MASTER,
    '',
    '═══════════════════════════════════════════════════════════',
    'SECONDARY FRAMEWORK — Master Direct-Response Principles',
    'Apply for hook-type variety, emotional triggers, angle diversity,',
    'congruency, and quality control. If this conflicts with the',
    'PRIMARY DIRECTIVE above, the directive wins.',
    '═══════════════════════════════════════════════════════════',
    '',
    MASTER_FRAMEWORK,
    '',
    '═══════════════════════════════════════════════════════════',
    'SUPPORTING KNOWLEDGE BASE — read for STRUCTURE, not for COPY-PASTE',
    'Scoped to the asset family below — only the relevant frameworks',
    'and worked examples are loaded.',
    '═══════════════════════════════════════════════════════════',
    '',
    kbContext,
    '',
    notesBlock,
    assetBrief,
    '',
    '═══════════════════════════════════════════════════════════',
    'MANDATORY ENFORCEMENT — read before producing a single concept',
    '═══════════════════════════════════════════════════════════',
    '',
    '1. ABSOLUTELY NO RECYCLING.',
    '   The KB contains hook banks, frameworks, worked examples, and',
    '   competitor references. Those exist to teach you the ARCHETYPES,',
    '   the BEATS, the EMOTIONAL REGISTERS. You may NOT lift example',
    '   hooks, taglines, subject lines, openers, or angles verbatim. If',
    '   the KB shows "I run two companies doing $8M", "$50k payroll',
    '   savings", "Course Graveyard", "Hammer them" subject patterns —',
    '   those are SAMPLES, already burnt to creative ash. Generate',
    '   brand-new lines that obey the same archetype.',
    '',
    '2. EVERY CONCEPT MUST EARN ITS PLACE.',
    '   For each one, in your <thinking> ask: "What is the specific',
    '   observation, mechanism, proof point, or audience moment that',
    '   only THIS concept names?" If you can\'t answer in one sentence,',
    '   throw it out and try again. No vague concepts.',
    '',
    '3. PORTFOLIO-LEVEL DIVERSITY.',
    `   Across the ${quantity} concepts you produce, vary:`,
    '     • hook archetype (no two from the same bucket)',
    '     • emotional register (fear / curiosity / pride / FOMO / contempt / aspiration)',
    '     • subject focus (industry-specific / founder-personal / proof-driven /',
    '       mechanism-driven / news-jacked / contrarian / contrast-pair)',
    '     • opening device (statistic / question / declaration / story / observation)',
    '   Sibling concepts must feel like they came from different copywriters.',
    '',
    '4. GROUND IN REAL FUEL, NOT GENERIC LANGUAGE.',
    '   Pull from the SPECIFICS in the KB: actual proof numbers, actual',
    '   pain points clients have voiced, actual industries on the AI',
    '   Employees Menu, actual objections that kill deals. Generic',
    '   "stop being the bottleneck" angles without a specific mechanism',
    '   are rejected.',
    '',
    '5. THE OPERATOR\'S NOTES OVERRIDE EVERYTHING.',
    '   If the operator gave a brief above, half or more of the',
    '   concepts must directly serve that brief. The KB serves the',
    '   brief — not the other way around.',
    '',
    '═══════════════════════════════════════════════════════════',
    'OUTPUT SPEC',
    '═══════════════════════════════════════════════════════════',
    '',
    `Generate exactly ${quantity} distinct concepts.`,
    industryLine,
    '',
    'For each concept return:',
    '  • title    — 4-8 word label (descriptive of the angle, not the format)',
    '  • category — single letter A | B | C | D | E | F | G',
    '  • hook     — the opening line / subject / first 3 seconds, NEW wording',
    '  • angle    — 1-2 sentences naming the specific mechanism/proof/insight',
    `  • ad_type  — MUST be "${expectedConceptAdType}" for every concept in this batch`,
    '  • industry — optional, target niche if relevant',
    '',
    'Final check before submitting: read your hooks side-by-side. If any',
    'two could be swapped between concepts without breaking the angle,',
    'rewrite. If any line echoes a KB example, rewrite.',
  ].filter(Boolean).join('\n');
}

/** Email-type → prompt-block lookup. Lets the operator pick the email
    shape (daily / case study / value / promo / welcome / reengagement /
    launch) and feed the AI the framework appropriate to that shape. */
function buildEmailTypeBrief(emailType: string | undefined, quantity: number): string {
  const SHAPES: Record<string, string> = {
    daily:
      `EMAIL TYPE: Daily emails — ${quantity} short value drops (150-280 words each). Each one stands alone, reads like a Pat-style daily note, opens with a hook → one insight → a soft CTA at the end. Casual, direct, no fluff. Vary the hook devices across the batch.`,
    case_study:
      `EMAIL TYPE: Case study emails — ${quantity} client-result stories (300-450 words each). Each one: setup (where the client was) → mechanism (what we did) → result (specific numbers, named client if possible) → CTA. Pull real client outcomes from the KB. Quantify everything.`,
    value:
      `EMAIL TYPE: Value emails — ${quantity} pure-education pieces (250-400 words each). Each one delivers one actionable insight / framework / mental model. No hard sell — the CTA is soft ("reply if this hits" / "want the full breakdown? book a call"). Build trust through usefulness.`,
    promo:
      `EMAIL TYPE: Promo emails — ${quantity} direct-sales pushes (200-350 words each). Each one: hook → offer → urgency lever (deadline, scarcity, bonus expiring) → hard CTA. Strong scarcity language. Suitable for offer launches, deadline reminders, last-call sequences.`,
    welcome:
      `EMAIL TYPE: Welcome series — ${quantity} sequenced onboarding emails for a new subscriber. Concept #1 should be "Welcome + who we are", #2 "Origin story / why we exist", #3 onward = value + soft offer intro. Treat as a SEQUENCE — each builds on the prior. Number them in the title.`,
    reengagement:
      `EMAIL TYPE: Re-engagement emails — ${quantity} win-back attempts for cold/inactive subscribers. Each one opens with a strong pattern-interrupt ("Still want this?" / "Last email before I remove you" / "Did I do something?"). Goal: get a reply OR drive a click. Low-pressure.`,
    launch:
      `EMAIL TYPE: Launch sequence — ${quantity} emails in tension-building arc. Concept #1 should be pre-launch tease (cart not open yet), middle concepts ramp urgency, final concept is cart-close. Treat as a SEQUENCE — number them and structure the arc explicitly.`,
  };
  const key = (emailType ?? 'daily').toLowerCase();
  return SHAPES[key] ?? SHAPES.daily;
}

/** Asset-family-specific brief block. Tells the AI WHAT it's making, the
    target length / structure for the downstream script, and which
    category mix is appropriate. */
function buildAssetBrief(assetType: AssetType, quantity: number, category?: string): string {
  const categoryRestriction = category && category !== 'mixed'
    ? `All concepts must be Category ${category}.`
    : '';

  if (assetType === 'video_ad') {
    // Pat 2026-05-20: Category G (Higgsfield Multi-Hook) is intentionally
    // EXCLUDED from Mixed. It's a unique single-body/many-hooks format with
    // its own pipeline (AI image-gen tooling) — should only fire when the
    // operator explicitly picks Category G, never when mixing.
    const cat = categoryRestriction || `Mix concepts across categories A–F (A=Clean Direct, B=Polarizing, C=Quote-Woven, D=Storytelling, E=In-Feed VSL, F=Screen Recording). DO NOT use Category G in this Mixed batch — Cat G is reserved for explicit single-category runs only. Each batch should include AT LEAST one Cat E (long-form VSL) and one Cat F (screen-recording demo) so the operator gets full-format coverage — unless ${quantity} is so small that's not feasible.`;
    return [
      '═══════════════════════════════════════════════════════════',
      'ASSET BRIEF — Meta VIDEO AD concepts',
      '═══════════════════════════════════════════════════════════',
      '',
      'You are ideating concepts for short-form Meta video ads (60-180s',
      'talking-head or screen-recording). Each approved concept gets',
      'turned into a full voiceover script + on-screen text cues in the',
      'next step.',
      '',
      cat,
    ].join('\n');
  }

  if (assetType === 'image_ad') {
    const cat = categoryRestriction || `Mix concepts across categories A-D for portfolio diversity (Cat E/F/G are video-only formats — do not assign).`;
    return [
      '═══════════════════════════════════════════════════════════',
      'ASSET BRIEF — Meta IMAGE AD concepts',
      '═══════════════════════════════════════════════════════════',
      '',
      'You are ideating concepts for Meta image ads. Each approved',
      'concept gets turned into a headline + on-image text + Facebook',
      'primary copy + AI-rendered visual in the next step. The image',
      'will use one of 4 proven formats: bold_poster, document_mockup,',
      'social_mockup, warning_notice.',
      '',
      cat,
    ].join('\n');
  }

  if (assetType === 'email_batch') {
    return [
      '═══════════════════════════════════════════════════════════',
      'ASSET BRIEF — EMAIL BATCH concepts',
      '═══════════════════════════════════════════════════════════',
      '',
      'You are ideating concepts for a batch of marketing emails sent',
      'to the Pro Plan list. Each approved concept gets turned',
      'into a full email (subject line + preview text + 150-450 word',
      'body + CTA) in the next step.',
      '',
      'The hook field for each concept is the OPENING DEVICE for the',
      'email — could be a pattern-interrupt sentence, a curiosity',
      'subject-line tease, or a personal callout. The angle names which',
      'email framework drives the body (Hammer Them, Authority From Out',
      'Of Nowhere, AI-OS, etc. — pull names from the KB).',
      '',
      // Pat 2026-05-20: for email batches the `category` field carries
      // the EMAIL TYPE (daily / case_study / value / promo / welcome /
      // reengagement / launch) — not an A–G letter. Inject the email-type
      // contract here so every concept in the batch is built for that
      // specific email shape. We still ask the AI to assign A/B/C/D at the
      // concept level for portfolio variety within the type.
      buildEmailTypeBrief(category, quantity),
      '',
      'Within those, mix tonal categories A-D across the batch for variety:',
      '  • A — Clean Direct (offer-led, product-aware)',
      '  • B — Polarizing (contrarian, list-disqualifying)',
      '  • C — Quote-Woven (proof-led, peer language)',
      '  • D — Storytelling (narrative arc, "here\'s what happened")',
      quantity >= 4 ? 'Include at least one of each A-D.' : '',
    ].filter(Boolean).join('\n');
  }

  if (assetType === 'vsl') {
    return [
      '═══════════════════════════════════════════════════════════',
      'ASSET BRIEF — VSL (Video Sales Letter) concepts',
      '═══════════════════════════════════════════════════════════',
      '',
      'You are ideating concepts for long-form VSLs (10-30 minute video',
      'sales letters that sit on a landing page after the prospect',
      'opts in or watches a Meta ad). Each approved concept gets turned',
      'into a full opener + body + close in the next step (1000-2500',
      'words total).',
      '',
      'The hook is the OPENING 5-10 SECONDS of the VSL — must stop the',
      'viewer mid-scroll AND earn 15+ minutes of attention. The angle',
      'names the SPECIFIC framework + audience the VSL is built for:',
      '  • Direct Lead framework        → solution-aware buyers',
      '  • Indirect Lead framework      → problem-aware buyers',
      '  • Masterclass Opener/Body/Close → unaware / cold traffic',
      '  • Operator / founder framework → operator-style pitch',
      'Pull framework names verbatim from the KB.',
      '',
      'Categories for VSL:',
      '  • A — Clean Direct (offer-aware buyer, short-and-sharp open)',
      '  • B — Polarizing (anti-status-quo, disqualifying open)',
      '  • D — Storytelling (origin-story open, hero\'s-journey body)',
      '  • E — In-Feed VSL (Cat E rules — 3-5 min compact format)',
      '',
      categoryRestriction || `Mix across A / B / D / E. Keep most concepts in A or D — those convert best for long-form.`,
    ].join('\n');
  }

  if (assetType === 'thank_you_video') {
    return [
      '═══════════════════════════════════════════════════════════',
      'ASSET BRIEF — THANK-YOU PAGE (TYP) VIDEO concepts',
      '═══════════════════════════════════════════════════════════',
      '',
      'You are ideating concepts for 45-90s thank-you-page videos that',
      'play immediately after a prospect books a call / opts in /',
      'submits the application. Goal: confirm the win, reduce buyer\'s',
      'remorse, set the show-up expectation, deliver one piece of',
      'value, point at the next step.',
      '',
      'Each approved concept gets turned into a 110-220 word script',
      'in the next step.',
      '',
      'The hook is the CONFIRMATION beat ("Awesome, you\'re booked in',
      'for…") — must feel warm + specific to what they just did. The',
      'angle names the SINGLE piece of value the video delivers AND the',
      'specific next-step ask (add to calendar, check email, watch a',
      'Loom, fill out a prep doc).',
      '',
      'Most TYP videos are Category A (clean direct) — the viewer has',
      'already converted, this is not a sales beat. Occasionally use',
      'Category C (quote-woven) if there\'s a relevant peer story to',
      'set expectations.',
      '',
      categoryRestriction || 'Default to Category A for most concepts.',
    ].join('\n');
  }

  if (assetType === 'retargeting_content') {
    return [
      '═══════════════════════════════════════════════════════════',
      'ASSET BRIEF — RETARGETING CONTENT concepts',
      '═══════════════════════════════════════════════════════════',
      '',
      'You are ideating concepts for WARM-AUDIENCE retargeting ads —',
      'the viewer has already engaged (watched a Meta ad past 50%,',
      'visited the landing page, booked-but-no-showed, opted in but',
      'didn\'t book). Each approved concept gets turned into a 30-60s',
      'video script + Facebook primary text + headline in the next step.',
      '',
      'The hook is the ACKNOWLEDGEMENT beat — explicitly names that',
      'the viewer has seen us before. Examples: "If you watched the',
      'breakdown but didn\'t book…", "I noticed you didn\'t make it to',
      'the call…", "You opened the page. You read the offer. You',
      'closed the tab."',
      '',
      'The angle MUST name:',
      '  (a) which retargeting segment this concept is for (video',
      '      watchers / calendar abandoners / show-no-shows / etc.)',
      '  (b) which specific friction it addresses (price, fit-for-my-',
      '      industry, time investment, "just another agency")',
      '',
      'Categories for retargeting:',
      '  • A — Clean Direct (addresses one specific objection head-on)',
      '  • B — Polarizing (disqualifies the wrong-fit viewer)',
      '  • C — Quote-Woven (client peer testimonial that mirrors them)',
      '  • D — Storytelling (mini-case-study from a similar prospect)',
      '',
      categoryRestriction || `Mix across A-D. Most retargeting wins are Cat A or C.`,
    ].join('\n');
  }

  // Defensive fallback — should never hit because AssetType is exhaustive.
  return '═══ ASSET BRIEF — unknown asset_type ═══';
}
