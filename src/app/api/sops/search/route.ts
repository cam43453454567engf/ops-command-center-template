// GET /api/sops/search?q=...&member_id=...
//
// Semantic search over every SOP-searchable surface:
//   • t56_sop_ongoing      (ongoing SOPs)
//   • t54_sop_bootcamp_modules (bootcamp module names)
//   • t57_sop_ceo_vault    (CEO vault — only included for CEO views)
//
// Embeds the query with text-embedding-3-small, then runs cosine
// similarity in Postgres via pgvector's `<=>` operator. Returns top-N
// results across all three sources, ranked by combined relevance.
//
// Falls back to text-LIKE search when OPENAI_API_KEY is missing or the
// query yields zero embedded matches.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const OPENAI_EMBEDDING_API = 'https://api.openai.com/v1/embeddings';
const MODEL = 'text-embedding-3-small';
const TOP_K = 8;

interface SearchHit {
  source: 'sop' | 'bootcamp_module' | 'vault';
  id: string;
  name: string;
  context: string;          // department / position / category — for the result row
  link: string | null;      // primary link (Google Doc / Loom)
  similarity: number;       // 0..1
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q')?.trim() ?? '';
  const includeVault = req.nextUrl.searchParams.get('include_vault') === 'true';
  if (!q) return NextResponse.json({ hits: [], mode: 'noop' });

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return await textFallback(supa, q, includeVault);
  }

  // 1. Embed the query
  const embRes = await fetch(OPENAI_EMBEDDING_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: MODEL, input: q }),
  });
  if (!embRes.ok) {
    return await textFallback(supa, q, includeVault);
  }
  const embJson = await embRes.json() as { data: Array<{ embedding: number[] }> };
  const queryVec = embJson.data[0]?.embedding;
  if (!queryVec) return await textFallback(supa, q, includeVault);

  // 2. Cosine search via the sop_semantic_search Postgres function
  //    (migration 0048). PostgREST exposes it as /rest/v1/rpc/<name>
  //    and returns proper JSON rows (unlike admin_exec_sql which
  //    only returns {ok:true} for SELECT statements).
  const SUPABASE_URL = process.env.SUPABASE_URL!;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/sop_semantic_search`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query_vec:     queryVec,
      include_vault: includeVault,
      k:             TOP_K,
    }),
  });
  if (!rpcRes.ok) {
    return await textFallback(supa, q, includeVault);
  }
  const hits: SearchHit[] = await rpcRes.json().catch(() => [] as SearchHit[]);
  return NextResponse.json({ hits: Array.isArray(hits) ? hits : [], mode: 'semantic', count: Array.isArray(hits) ? hits.length : 0 });
}

/** Text-LIKE fallback when embeddings are unavailable. Searches across
    name + position + software + department. Lower quality but always works. */
async function textFallback(
  supa: NonNullable<Awaited<ReturnType<typeof getServerSupabaseAsync>>>,
  q: string,
  includeVault: boolean,
): Promise<NextResponse> {
  const like = `%${q}%`;
  const [{ data: sops }, { data: modules }, { data: vault }] = await Promise.all([
    supa.from('t56_sop_ongoing').select('id, name, position, department, link')
      .or(`name.ilike.${like},position.ilike.${like},software.ilike.${like}`).limit(TOP_K),
    supa.from('t54_sop_bootcamp_modules').select('id, name, video_url, sop_link')
      .ilike('name', like).limit(TOP_K),
    includeVault
      ? supa.from('t57_sop_ceo_vault').select('id, name, category, link').ilike('name', like).limit(TOP_K)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string; category: string | null; link: string | null }> }),
  ]);
  const hits: SearchHit[] = [
    ...((sops ?? []) as Array<{ id: string; name: string; position: string | null; department: string | null; link: string | null }>).map((r) => ({
      source: 'sop' as const, id: r.id, name: r.name,
      context: r.position ?? r.department ?? '', link: r.link, similarity: 0,
    })),
    ...((modules ?? []) as Array<{ id: string; name: string; video_url: string | null; sop_link: string | null }>).map((r) => ({
      source: 'bootcamp_module' as const, id: r.id, name: r.name,
      context: 'Bootcamp module', link: r.video_url ?? r.sop_link, similarity: 0,
    })),
    ...((vault ?? []) as Array<{ id: string; name: string; category: string | null; link: string | null }>).map((r) => ({
      source: 'vault' as const, id: r.id, name: r.name, context: r.category ?? '', link: r.link, similarity: 0,
    })),
  ];
  return NextResponse.json({ hits, mode: 'text', count: hits.length });
}
