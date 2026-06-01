// POST /api/marketing/kb/seed
//
// Idempotent seed of the knowledge base.
// Inserts the placeholder entries from src/lib/ad-factory/kb-seed.json IF the
// table is empty. No-op when the table already has rows. Replace kb-seed.json
// with your own offer, proof, and frameworks before generating real ads.

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import seed from '@/lib/ad-factory/kb-seed.json';

export const dynamic = 'force-dynamic';

interface SeedEntry {
  title: string;
  content: string;
  type: 'skill' | 'competitor_breakdown' | 'image_ad_example' | 'video_ad_example' | 'custom';
}

export async function POST() {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { count } = await supa.from('t43_ad_knowledge_base').select('id', { count: 'exact', head: true });
  if ((count ?? 0) > 0) {
    return NextResponse.json({ ok: true, skipped: true, existing: count });
  }

  const entries = (seed as SeedEntry[]).map((e) => ({
    title: e.title,
    content: e.content,
    type: e.type,
  }));
  const { error } = await supa.from('t43_ad_knowledge_base').insert(entries);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, seeded: entries.length });
}

export const GET = POST;
