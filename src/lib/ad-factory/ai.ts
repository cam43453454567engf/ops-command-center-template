// Ad Factory AI helpers.
//
// `callStructuredAI` — wraps Anthropic Claude tool-use to coerce a schema-
// matched JSON response. Mirrors the original `callStructuredAI`
// signature so the rest of the ad-factory code can plug straight in.
//
// `generateImage` — sends a prompt to OpenAI DALL-E 3, downloads the
// resulting PNG, uploads it to Supabase Storage `ad-factory-images`,
// and returns a permanent public URL.

import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

/* ── Structured output via Anthropic tool-use ─────────────────────────── */

/**
 * Minimal JSON-schema shape we accept from callers. Anthropic's tool_use
 * input_schema is plain JSON Schema, so we forward unchanged.
 */
type JsonSchema = Record<string, unknown>;

/**
 * Send a prompt to Claude with a tool that has the given JSON schema as
 * its input_schema. Force the tool to be used so the model returns a
 * JSON-shaped object that we can hand back to the caller.
 *
 * Optionally accepts an array of `referenceImageUrls` — the function
 * downloads each image, base64-encodes it, and prepends image content
 * blocks to the user message so the model literally SEES the references
 * (e.g. ad-style examples the operator wants the AI to mimic). The text
 * prompt should reference these via "the example ads attached above".
 *
 * @param prompt              the full user prompt — must include any KB context
 * @param outputSchema        JSON Schema describing the expected output shape
 * @param referenceImageUrls  optional URLs of images for the model to study
 */
export async function callStructuredAI(
  prompt: string,
  outputSchema: JsonSchema,
  referenceImageUrls?: string[],
): Promise<Record<string, unknown>> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not set');

  const client = new Anthropic({ apiKey });

  // Pat 2026-05-20: Opus 4.7 for all text generation (ideation, scripts,
  // copy). The quality lift from Haiku→Opus on long-form ad/VSL/email is the
  // difference between "fine" and "actually shippable" — and the cost per
  // generation is still pennies vs the value of a good script. Override via
  // AD_FACTORY_MODEL env if we ever want to flip back to Haiku for bulk runs.
  const model = process.env.AD_FACTORY_MODEL || 'claude-opus-4-7';
  const TOOL_NAME = 'submit_structured_response';

  // Build user-message content: image blocks first (if any), then text.
  const contentBlocks: Anthropic.MessageParam['content'] = [];
  if (referenceImageUrls && referenceImageUrls.length > 0) {
    const imageBlocks = await fetchAsImageBlocks(referenceImageUrls);
    contentBlocks.push(...imageBlocks);
  }
  contentBlocks.push({ type: 'text', text: prompt });

  const res = await client.messages.create({
    model,
    max_tokens: 8192,
    tools: [{
      name: TOOL_NAME,
      description: 'Return the requested structured response. Always call this tool with the full data — never reply in plain prose.',
      input_schema: {
        type: 'object',
        ...outputSchema,
      } as Anthropic.Tool.InputSchema,
    }],
    tool_choice: { type: 'tool', name: TOOL_NAME },
    messages: [{ role: 'user', content: contentBlocks }],
  });

  const toolBlock = res.content.find((b) => b.type === 'tool_use');
  if (!toolBlock || toolBlock.type !== 'tool_use') {
    throw new Error('Anthropic returned no tool_use block — model refused to call the tool.');
  }
  return toolBlock.input as Record<string, unknown>;
}

/**
 * Download each URL and convert to an Anthropic vision content block.
 * Failures are swallowed individually — a 404 on one reference shouldn't
 * kill the whole script-generation batch. Caps at the first 8 URLs so
 * we don't blow the token budget.
 */
async function fetchAsImageBlocks(urls: string[]): Promise<Anthropic.ImageBlockParam[]> {
  const SAFE_MAX = 8;
  const subset = urls.slice(0, SAFE_MAX);
  const blocks: Anthropic.ImageBlockParam[] = [];
  await Promise.all(subset.map(async (url) => {
    try {
      const r = await fetch(url);
      if (!r.ok) return;
      const ct = r.headers.get('content-type') ?? 'image/png';
      const mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' =
        ct.includes('jpeg') || ct.includes('jpg') ? 'image/jpeg'
        : ct.includes('webp') ? 'image/webp'
        : ct.includes('gif')  ? 'image/gif'
        : 'image/png';
      const buf = Buffer.from(await r.arrayBuffer());
      blocks.push({
        type: 'image',
        source: { type: 'base64', media_type: mediaType, data: buf.toString('base64') },
      });
    } catch (e) {
      console.warn('[ad-factory] reference image fetch failed:', url, e);
    }
  }));
  return blocks;
}

/* ── Image generation: Higgsfield (primary) → Nano Banana (fallback) ─── */

const GEMINI_IMAGE_API =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent';
// Higgsfield Soul = cinematic-quality stills. Async submit/poll API.
// Docs: https://docs.higgsfield.ai/ → How to use API.
const HIGGSFIELD_BASE_URL = 'https://platform.higgsfield.ai';
const HIGGSFIELD_MODEL_ID = process.env.HIGGSFIELD_MODEL_ID || 'higgsfield-ai/soul/standard';
const STORAGE_BUCKET = 'ad-factory-images';

/**
 * Generate an ad image from a text prompt. Returns a permanent public URL
 * (Supabase Storage), or null when no image provider is configured —
 * callers degrade gracefully (script + copy still flow, image placeholder).
 *
 * Provider chain:
 *   1. Higgsfield Soul — cinematic/lifestyle hero shots. Primary if
 *      HIGGSFIELD_API_KEY + HIGGSFIELD_API_KEY_SECRET are set.
 *   2. Nano Banana (Google gemini-2.5-flash-image) — fast + cheap fallback,
 *      stronger on typography overlay. Used if Higgsfield isn't configured
 *      OR if Higgsfield throws (credit exhaustion, NSFW block, timeout).
 *
 * OpenAI gpt-image-1 is intentionally not in the chain — quality bar isn't
 * acceptable for ad creative per Pat 2026-05-20.
 *
 * @param prompt       the visual-direction prompt
 * @param aspectRatio  'square' | 'portrait' | 'landscape'
 */
export async function generateImage(
  prompt: string,
  aspectRatio: 'square' | 'portrait' | 'landscape' = 'square',
): Promise<string | null> {
  const higgsKey = process.env.HIGGSFIELD_API_KEY;
  const higgsSecret = process.env.HIGGSFIELD_API_KEY_SECRET;
  const geminiKey =
    process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY;

  let imgBuffer: Buffer | null = null;

  // 1. Try Higgsfield Soul if keys present.
  if (higgsKey && higgsSecret) {
    try {
      imgBuffer = await callHiggsfieldSoul(prompt, aspectRatio, higgsKey, higgsSecret);
    } catch (err) {
      // Don't 500 the whole generation if Higgsfield is mid-outage / out of
      // credits — log + fall through to Nano Banana so the operator still
      // gets something usable.
      console.warn(
        '[ad-factory] Higgsfield failed, falling back to Nano Banana:',
        err instanceof Error ? err.message : err,
      );
    }
  }

  // 2. Fallback: Nano Banana.
  if (!imgBuffer) {
    if (!geminiKey) {
      console.warn(
        '[ad-factory] No image provider configured (set HIGGSFIELD_API_KEY + HIGGSFIELD_API_KEY_SECRET, or GEMINI_API_KEY)',
      );
      return null;
    }
    imgBuffer = await callNanoBanana(prompt, aspectRatio, geminiKey);
  }

  const supa = await getServerSupabaseAsync();
  if (!supa) throw new Error('Supabase not configured — cannot persist generated image');

  const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.png`;
  const { error: upErr } = await supa.storage
    .from(STORAGE_BUCKET)
    .upload(filename, imgBuffer, {
      contentType: 'image/png',
      cacheControl: '31536000',
      upsert: false,
    });
  if (upErr) throw new Error(`Supabase storage upload failed: ${upErr.message}`);

  const { data } = supa.storage.from(STORAGE_BUCKET).getPublicUrl(filename);
  return data.publicUrl;
}

/**
 * Higgsfield Soul — cinematic image generator. Async API:
 *   1. POST /{model_id} with prompt → returns request_id + status_url
 *   2. Poll status_url every ~3s until status='completed' (or failed/nsfw)
 *   3. Download images[0].url and return raw bytes
 *
 * Auth header is `Authorization: Key {api_key}:{api_key_secret}` —
 * literally the word "Key" followed by colon-joined id:secret.
 *
 * Throws on credit-exhausted, NSFW block, hard failure, or our timeout.
 * Caller catches and falls through to Nano Banana.
 */
async function callHiggsfieldSoul(
  prompt: string,
  aspectRatio: 'square' | 'portrait' | 'landscape',
  apiKey: string,
  apiSecret: string,
): Promise<Buffer> {
  const aspect_ratio =
    aspectRatio === 'portrait' ? '9:16'
    : aspectRatio === 'landscape' ? '16:9'
    : '1:1';
  const resolution = process.env.HIGGSFIELD_RESOLUTION || '720p';
  const authHeader = `Key ${apiKey}:${apiSecret}`;
  const headers = { 'Content-Type': 'application/json', Authorization: authHeader };

  // ─ Submit
  const submitRes = await fetch(`${HIGGSFIELD_BASE_URL}/${HIGGSFIELD_MODEL_ID}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ prompt, aspect_ratio, resolution }),
  });
  if (!submitRes.ok) {
    const errText = await submitRes.text();
    throw new Error(`higgsfield submit HTTP ${submitRes.status}: ${errText.slice(0, 400)}`);
  }
  interface SubmitResponse {
    status: string;
    request_id: string;
    status_url: string;
  }
  const submit = (await submitRes.json()) as SubmitResponse;
  if (!submit.status_url) throw new Error('higgsfield submit returned no status_url');

  // ─ Poll
  // Soul image jobs typically finish in 10-30s; we cap at ~120s to keep
  // serverless invocations bounded. Vercel default function timeout is 300s
  // so we're well under.
  const POLL_INTERVAL_MS = 3_000;
  const TIMEOUT_MS = 120_000;
  const deadline = Date.now() + TIMEOUT_MS;
  interface StatusResponse {
    status: string;
    images?: Array<{ url?: string }>;
    error?: string;
  }
  let final: StatusResponse | null = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    const statusRes = await fetch(submit.status_url, { headers: { Authorization: authHeader } });
    if (!statusRes.ok) {
      const errText = await statusRes.text();
      throw new Error(`higgsfield status HTTP ${statusRes.status}: ${errText.slice(0, 400)}`);
    }
    const status = (await statusRes.json()) as StatusResponse;
    if (status.status === 'completed') {
      final = status;
      break;
    }
    if (status.status === 'failed' || status.status === 'nsfw') {
      throw new Error(`higgsfield ${status.status}: ${status.error ?? 'no detail'}`);
    }
    // queued | in_progress — keep polling
  }
  if (!final) throw new Error('higgsfield polling timeout (no completion within 120s)');

  const imageUrl = final.images?.[0]?.url;
  if (!imageUrl) throw new Error('higgsfield completed without an image URL');

  // ─ Download
  const dl = await fetch(imageUrl);
  if (!dl.ok) throw new Error(`higgsfield image download HTTP ${dl.status}`);
  return Buffer.from(await dl.arrayBuffer());
}

/**
 * Nano Banana = Google's gemini-2.5-flash-image. Returns a single PNG
 * inline as base64 inside parts[].inlineData.data. Aspect ratio is
 * coaxed via prompt hint — Gemini doesn't take a hard size parameter
 * for this model.
 */
async function callNanoBanana(
  prompt: string,
  aspectRatio: 'square' | 'portrait' | 'landscape',
  apiKey: string,
): Promise<Buffer> {
  const aspectHint =
    aspectRatio === 'portrait'
      ? ' Output as a 9:16 portrait composition (vertical, 1024x1536-ish).'
      : aspectRatio === 'landscape'
        ? ' Output as a 16:9 landscape composition (horizontal, 1536x1024-ish).'
        : ' Output as a 1:1 square composition (1024x1024).';

  const res = await fetch(`${GEMINI_IMAGE_API}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: `${prompt}\n\n${aspectHint}` }],
        },
      ],
      generationConfig: {
        // Force the model to return an image (the default mixes text + image).
        responseModalities: ['IMAGE'],
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`gemini-2.5-flash-image HTTP ${res.status}: ${errText.slice(0, 400)}`);
  }

  interface GeminiResponse {
    candidates?: Array<{
      content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
    }>;
  }
  const json = (await res.json()) as GeminiResponse;
  const part = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  const b64 = part?.inlineData?.data;
  if (!b64) {
    throw new Error('gemini-2.5-flash-image returned no inlineData image');
  }
  return Buffer.from(b64, 'base64');
}


/* ── Knowledge-base context helper ────────────────────────────────────── */

/**
 * Pull KB entries and concatenate into a single context block the AI
 * can read. Each entry renders as `## Title` + body. Cap at ~50k chars
 * to stay under Anthropic's 200k context window after the rest of the
 * prompt.
 *
 * If `scopeTags` is provided, only entries tagged with `general` OR any
 * of the requested tags are pulled. Pass undefined / omit to get every
 * entry (legacy behaviour, used by the ad builders until they're
 * migrated to scoped pulls).
 *
 * @param scopeTags Tags to filter by — e.g. ['email'] for the email
 *                  batch builder. 'general' is always included.
 * @param maxChars  Total character cap on the assembled block.
 */
export async function fetchKBContext(
  scopeTags?: string[],
  maxChars = 50_000,
): Promise<string> {
  const supa = await getServerSupabaseAsync();
  if (!supa) return '';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q: any = supa
    .from('t43_ad_knowledge_base')
    .select('title, content, type, tags')
    .order('created_at', { ascending: true });

  if (scopeTags && scopeTags.length > 0) {
    // 'general' is always in scope; union with requested tags. The `overlaps`
    // operator handles the OR-across-array-elements logic in one trip.
    const effective = Array.from(new Set(['general', ...scopeTags]));
    q = q.overlaps('tags', effective);
  }

  const { data } = await q;
  if (!data || data.length === 0) return '';

  const blocks: string[] = [];
  let total = 0;
  for (const row of data as Array<{ title: string; content: string; type: string }>) {
    const block = `## ${row.title}\n\n${row.content}\n`;
    if (total + block.length > maxChars) break;
    blocks.push(block);
    total += block.length;
  }
  return blocks.join('\n');
}
