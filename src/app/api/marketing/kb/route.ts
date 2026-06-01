// GET  /api/marketing/kb  — list knowledge-base entries
// POST /api/marketing/kb  — create entry
//
// Knowledge base feeds every AI prompt. Entries are concatenated as
// `## Title\n\n<content>` blocks (see fetchKBContext in lib/ad-factory/ai).

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const VALID_TYPES = new Set(['skill', 'competitor_breakdown', 'image_ad_example', 'video_ad_example', 'custom']);

export async function GET() {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ rows: [], configured: false });
  const { data, error } = await supa
    .from('t43_ad_knowledge_base')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ rows: data ?? [], configured: true });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });

  const title   = String(body.title ?? '').trim();
  const content = String(body.content ?? '').trim();
  const type    = String(body.type ?? 'custom').trim();
  if (!title)   return NextResponse.json({ error: 'title_required' }, { status: 400 });
  if (!content) return NextResponse.json({ error: 'content_required' }, { status: 400 });
  if (!VALID_TYPES.has(type)) return NextResponse.json({ error: 'invalid_type' }, { status: 400 });

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  const { data, error } = await supa
    .from('t43_ad_knowledge_base')
    .insert({ title, content, type })
    .select('id')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, id: data.id });
}
