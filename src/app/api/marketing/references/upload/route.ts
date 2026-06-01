// POST /api/marketing/references/upload
//
// Accepts multipart/form-data uploads of image-ad reference files
// (PNGs, JPGs, WebP) that the operator wants the AI to model when
// generating image ads. Each file lands in Supabase Storage under
// the `ad-factory-images` bucket with a `references/` prefix and the
// public URL is returned to the client. The Generate page then stashes
// the array of URLs on the generation row when it's POSTed.
//
// We don't tie uploads to a generation_id at this stage — the operator
// uploads references BEFORE creating the generation (during the Configure
// step). The URLs are persisted onto t40_ad_generations.reference_image_urls
// when the form is submitted.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const STORAGE_BUCKET = 'ad-factory-images';
const ACCEPTED_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB per file

interface PerFileResult {
  name: string;
  ok: boolean;
  url?: string;
  error?: string;
}

export async function POST(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'invalid_form_data' }, { status: 400 });

  const files: File[] = [];
  for (const v of form.getAll('files')) {
    if (v instanceof File) files.push(v);
  }
  if (files.length === 0) return NextResponse.json({ error: 'no_files' }, { status: 400 });

  const results: PerFileResult[] = [];
  for (const f of files) {
    try {
      if (!ACCEPTED_MIME.has(f.type)) {
        results.push({ name: f.name, ok: false, error: 'unsupported_type_must_be_png_jpg_webp' });
        continue;
      }
      if (f.size > MAX_BYTES) {
        results.push({ name: f.name, ok: false, error: 'file_too_large_10mb_max' });
        continue;
      }
      const ext = f.type === 'image/png'  ? 'png'
                : f.type === 'image/webp' ? 'webp'
                : 'jpg';
      const filename = `references/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const buffer = Buffer.from(await f.arrayBuffer());
      const { error: upErr } = await supa.storage
        .from(STORAGE_BUCKET)
        .upload(filename, buffer, {
          contentType: f.type,
          cacheControl: '31536000',
          upsert: false,
        });
      if (upErr) {
        results.push({ name: f.name, ok: false, error: upErr.message });
        continue;
      }
      const { data } = supa.storage.from(STORAGE_BUCKET).getPublicUrl(filename);
      results.push({ name: f.name, ok: true, url: data.publicUrl });
    } catch (e) {
      results.push({ name: f.name, ok: false, error: e instanceof Error ? e.message : 'upload_failed' });
    }
  }

  return NextResponse.json({
    ok: results.some((r) => r.ok),
    results,
    urls: results.filter((r) => r.ok).map((r) => r.url!),
  });
}
