// Shared types for the Ad Factory.

export type JSONSchema = Record<string, unknown>;

export type AdType = 'video' | 'image' | 'both';

/** Top-level asset bucket. Drives which Builder runs and which KB tags
    are pulled. Added 2026-05-18 when the Ad Factory was generalised into
    the Marketing Asset Factory (see migration 0074). */
export type AssetType =
  | 'video_ad' | 'image_ad'
  | 'email_batch' | 'vsl' | 'thank_you_video' | 'retargeting_content';

/** What gets stored in t41_ad_concepts.ad_type / t42_ad_scripts.ad_type.
    'video'/'image' are the legacy ad buckets; the four new values cover
    the per-unit type for the new asset families. */
export type ConceptAdType = 'video' | 'image' | 'email' | 'vsl' | 'thank_you' | 'retargeting';
export type Category = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
export type GenerationStatus =
  | 'configuring' | 'ideating' | 'reviewing' | 'generating' | 'complete' | 'error';
export type KBEntryType =
  | 'skill' | 'competitor_breakdown' | 'image_ad_example' | 'video_ad_example' | 'custom';

/** KB tag scope. 'general' entries flow into every builder; the others
    are loaded only by the matching builder. Multi-tag entries fan out
    to every matching scope (e.g. ['email','retargeting']). */
export type KBTag =
  | 'general' | 'video_ad' | 'image_ad'
  | 'email' | 'vsl' | 'thank_you' | 'retargeting';

export interface Generation {
  id: string;
  name: string;
  ad_type: AdType;
  /** Asset bucket (added in migration 0074). For pre-migration rows this
      is back-filled from ad_type so video_ad/image_ad behaviour is preserved. */
  asset_type: AssetType;
  quantity: number;
  category: string | null;
  industry: string | null;
  notes: string | null;
  status: GenerationStatus;
  error: string | null;
  /** Operator-uploaded image-ad reference URLs. The script-generation
      step passes these to Claude as vision content blocks so the model
      writes visual_direction that mimics their style. */
  reference_image_urls: string[] | null;
  created_at: string;
  updated_at: string;
}

export interface Concept {
  id: string;
  generation_id: string;
  title: string;
  category: string;
  hook: string;
  angle: string;
  industry: string | null;
  ad_type: ConceptAdType;
  approved: boolean;
  created_at: string;
}

/** Proven image-ad format archetype the script committed to. NULL for
    video scripts. Each archetype has its own layout + typography spec
    in scripts-prompt.ts (PROVEN IMAGE AD FORMATS block). */
export type ImageFormat = 'bold_poster' | 'document_mockup' | 'social_mockup' | 'warning_notice';

export interface Script {
  id: string;
  concept_id: string;
  generation_id: string;
  ad_type: ConceptAdType;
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
  /** Asset-type-specific structured fields (added migration 0074).
      Schema varies by ad_type — see builders/<assetType>.ts for the contract. */
  meta: Record<string, unknown> | null;
  /** Exact prompt sent to Claude for this row (added migration 0085).
      Surfaced via "View prompt" toggle on the script detail UI so the
      team can audit which KB entries got injected per generation. */
  system_prompt: string | null;
  created_at: string;
}

export interface KBEntry {
  id: string;
  title: string;
  content: string;
  type: KBEntryType;
  /** Scope tags (added migration 0074). Defaults to ['general'] so legacy
      entries continue to feed every builder. */
  tags: KBTag[];
  created_at: string;
  updated_at: string;
}
