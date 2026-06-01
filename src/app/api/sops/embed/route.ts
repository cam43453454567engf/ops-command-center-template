// POST /api/sops/embed
//
// Generates OpenAI text-embedding-3-small embeddings for every SOP /
// vault entry / bootcamp module that doesn't have one yet, and writes
// them back to the embedding column. Idempotent + safe to re-run on a
// cron — only embeds rows where embedding IS NULL.
//
// Cost: ~$0.02 per 1M tokens. The full SOP corpus (~140 rows × ~50
// tokens each = 7K tokens) costs <$0.01 to embed once.

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const OPENAI_EMBEDDING_API = 'https://api.openai.com/v1/embeddings';
const MODEL = 'text-embedding-3-small';
const BATCH_SIZE = 64; // OpenAI accepts up to 2048 inputs per call; 64 keeps individual calls fast

interface OngoingRow {
  id: string;
  name: string;
  position: string | null;
  software: string | null;
  department: string | null;
  tags: string[] | null;
}
interface VaultRow {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
}
interface ModuleRow {
  id: string;
  name: string;
  description: string | null;
}

export async function POST() {
  return runEmbed();
}
export async function GET() {
  return runEmbed();
}

async function runEmbed() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: 'OPENAI_API_KEY_not_set' }, { status: 500 });
  }
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  let totalEmbedded = 0;
  const perTable: Record<string, number> = {};

  // 1. Ongoing SOPs
  const { data: ongoingRows } = await supa
    .from('t56_sop_ongoing')
    .select('id, name, position, software, department, tags')
    .is('embedding', null);
  if (ongoingRows && ongoingRows.length > 0) {
    const texts = (ongoingRows as OngoingRow[]).map((r) =>
      [r.name, r.position, r.software, r.department, ...(r.tags ?? [])].filter(Boolean).join(' · '),
    );
    const ids = (ongoingRows as OngoingRow[]).map((r) => r.id);
    const embedded = await embedAndUpsert(apiKey, supa, 't56_sop_ongoing', ids, texts);
    perTable['t56_sop_ongoing'] = embedded;
    totalEmbedded += embedded;
  }

  // 2. CEO Vault
  const { data: vaultRows } = await supa
    .from('t57_sop_ceo_vault')
    .select('id, name, category, description')
    .is('embedding', null);
  if (vaultRows && vaultRows.length > 0) {
    const texts = (vaultRows as VaultRow[]).map((r) =>
      [r.name, r.category, r.description].filter(Boolean).join(' · '),
    );
    const ids = (vaultRows as VaultRow[]).map((r) => r.id);
    const embedded = await embedAndUpsert(apiKey, supa, 't57_sop_ceo_vault', ids, texts);
    perTable['t57_sop_ceo_vault'] = embedded;
    totalEmbedded += embedded;
  }

  // 3. Bootcamp modules
  const { data: moduleRows } = await supa
    .from('t54_sop_bootcamp_modules')
    .select('id, name, description')
    .is('embedding', null);
  if (moduleRows && moduleRows.length > 0) {
    const texts = (moduleRows as ModuleRow[]).map((r) =>
      [r.name, r.description].filter(Boolean).join(' · '),
    );
    const ids = (moduleRows as ModuleRow[]).map((r) => r.id);
    const embedded = await embedAndUpsert(apiKey, supa, 't54_sop_bootcamp_modules', ids, texts);
    perTable['t54_sop_bootcamp_modules'] = embedded;
    totalEmbedded += embedded;
  }

  return NextResponse.json({ ok: true, totalEmbedded, perTable });
}

async function embedAndUpsert(
  apiKey: string,
  supa: NonNullable<Awaited<ReturnType<typeof getServerSupabaseAsync>>>,
  tableName: string,
  ids: string[],
  texts: string[],
): Promise<number> {
  let embedded = 0;
  for (let offset = 0; offset < ids.length; offset += BATCH_SIZE) {
    const batchIds   = ids.slice(offset, offset + BATCH_SIZE);
    const batchTexts = texts.slice(offset, offset + BATCH_SIZE);

    const r = await fetch(OPENAI_EMBEDDING_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: MODEL, input: batchTexts }),
    });
    if (!r.ok) {
      const err = await r.text().catch(() => '');
      console.error(`[sops:embed] OpenAI ${r.status}:`, err.slice(0, 200));
      continue;
    }
    const json = await r.json() as { data: Array<{ embedding: number[] }> };
    const vectors = json.data.map((d) => d.embedding);

    // Update each row individually (Supabase doesn't have a bulk
    // case/when update; small N here so the round-trip count is fine)
    await Promise.all(batchIds.map((id, i) =>
      supa.from(tableName).update({ embedding: vectors[i] }).eq('id', id),
    ));
    embedded += batchIds.length;
  }
  return embedded;
}
