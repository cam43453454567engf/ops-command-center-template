/**
 * Shared row + opts types used by the builder registry. Kept in their
 * own file (rather than `../types.ts`) so the builder layer can evolve
 * its inputs/outputs independently of the public type surface that the
 * API routes export.
 */

import type { ImageFormat } from '../types';

export interface ConceptRow {
  id: string;
  generation_id: string;
  title: string;
  category: string;
  hook: string;
  angle: string;
  industry: string | null;
  ad_type: 'video' | 'image' | 'email' | 'vsl' | 'thank_you' | 'retargeting';
  approved: boolean;
}

export interface GenerationRow {
  id: string;
  asset_type: string;
  reference_image_urls: string[] | null;
  /** For email_batch this holds the email_type (daily / case_study / etc.).
      For every other asset type it holds 'mixed' or an A-G letter. The
      script-gen route forwards this to builders that care (only emailBatch
      today). */
  category: string | null;
}

/** Shape inserted into t42_ad_scripts by every builder. */
export interface ScriptRow {
  concept_id: string;
  generation_id: string;
  ad_type: 'video' | 'image' | 'email' | 'vsl' | 'thank_you' | 'retargeting';
  title: string;
  content: string;
  category: string;
  word_count: number;
  est_duration_sec: number | null;
  headline: string | null;
  image_text: string | null;
  visual_direction: string | null;
  image_url: string | null;
  image_format: ImageFormat | null;
  meta: Record<string, unknown> | null;
  /** Exact user-message string sent to Claude for this row's generation —
      includes the KB context block, concept fields, and builder-specific
      framework. Populated by the generate-scripts route, not the builder
      itself. Lets the UI render a "View prompt" affordance so operators
      can audit which KB entries actually got injected. */
  system_prompt?: string | null;
}

/** Input passed to a builder's buildScriptPrompt(). */
export interface ScriptPromptOpts {
  kbContext: string;
  conceptTitle: string;
  conceptHook: string;
  conceptAngle: string;
  conceptCategory: string;
  industry?: string;
  /** True when the operator uploaded reference images. Only meaningful for
      image_ad today; ignored by every other builder. */
  hasReferences?: boolean;
  /** Email-batch only. The operator-selected email shape — daily / case_study
      / value / promo / welcome / reengagement / launch — carried via the
      generation row's `category` column. Drives the email length + structure
      contract in the script-level prompt. Undefined for all other asset
      types. */
  emailType?: string;
}
