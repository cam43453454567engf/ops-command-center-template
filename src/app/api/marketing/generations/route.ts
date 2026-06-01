// GET  /api/marketing/generations          — list every generation
// POST /api/marketing/generations          — create one (status='configuring')

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import type { AssetType } from '@/lib/ad-factory/types';

export const dynamic = 'force-dynamic';

const VALID_ASSET_TYPES = new Set<AssetType>([
  'video_ad', 'image_ad',
  'email_batch', 'vsl', 'thank_you_video', 'retargeting_content',
]);

/** Legacy `ad_type` column on t40 still has a CHECK constraint of
    'video' | 'image' | 'both'. Every new asset_type maps to one of
    those values so inserts pass — the actual dispatch happens off
    asset_type, not ad_type. */
function legacyAdTypeForAsset(assetType: AssetType): 'video' | 'image' | 'both' {
  return assetType === 'image_ad' ? 'image' : 'video';
}

export async function GET() {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ rows: [], configured: false });
  const { data, error } = await supa
    .from('t40_ad_generations')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ rows: data ?? [], configured: true });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Reference image URLs (optional) — operator-uploaded image-ad
  // examples the AI should mimic. Only meaningful when asset_type is
  // 'image_ad'.
  const refsRaw = body.reference_image_urls;
  const referenceImageUrls = Array.isArray(refsRaw)
    ? refsRaw
        .filter((u): u is string => typeof u === 'string' && u.startsWith('http'))
        .slice(0, 10) // hard cap
    : null;

  // Resolve asset_type. Prefer the new `asset_type` field. Fall back to
  // legacy `ad_type` ('video' → 'video_ad', 'image' → 'image_ad',
  // 'both' → 'video_ad' per migration 0074's backfill rule).
  const incomingAssetType = typeof body.asset_type === 'string' ? body.asset_type as AssetType : null;
  const incomingAdType    = typeof body.ad_type    === 'string' ? body.ad_type    : null;
  const assetType: AssetType =
    incomingAssetType && VALID_ASSET_TYPES.has(incomingAssetType) ? incomingAssetType
    : incomingAdType === 'image' ? 'image_ad'
    : 'video_ad';

  const row = {
    name:       String(body.name ?? '').trim() || `Run ${new Date().toISOString().slice(0, 10)}`,
    ad_type:    legacyAdTypeForAsset(assetType),
    asset_type: assetType,
    quantity:   Math.max(1, Math.min(20, Number(body.quantity ?? 5))),
    category:   body.category ? String(body.category) : null,
    industry:   body.industry ? String(body.industry) : null,
    notes:      body.notes ? String(body.notes) : null,
    status:     'configuring' as const,
    reference_image_urls: referenceImageUrls && referenceImageUrls.length > 0 ? referenceImageUrls : null,
  };

  const { data, error } = await supa
    .from('t40_ad_generations')
    .insert(row)
    .select('id')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, id: data.id });
}
