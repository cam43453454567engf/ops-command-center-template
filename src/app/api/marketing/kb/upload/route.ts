// POST /api/marketing/kb/upload
//
// Accepts multipart/form-data uploads from the Knowledge Base file-drop
// zone. Per-file handling:
//   - txt / md / csv  → read raw text, store as-is
//   - pdf             → send to Claude as a document block, extract to
//                        clean text, store
//   - docx / doc      → not supported (would require mammoth or similar);
//                        we tell the user to copy-paste manually
//
// Each accepted file becomes one row in `t43_ad_knowledge_base` with
// title = filename (sans extension), type = 'custom', content = extracted.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import Anthropic from '@anthropic-ai/sdk';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

interface PerFileResult {
  name: string;
  ok: boolean;
  error?: string;
  id?: string;
  size?: number;
}

const TEXT_EXTENSIONS = ['.txt', '.md', '.markdown', '.csv', '.json'];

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
    const lower = f.name.toLowerCase();
    const titleBase = f.name.replace(/\.[^.]+$/, '');
    try {
      let content = '';

      if (TEXT_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
        content = await f.text();
      } else if (lower.endsWith('.pdf')) {
        content = await extractPdfText(f);
      } else if (lower.endsWith('.docx') || lower.endsWith('.doc')) {
        results.push({ name: f.name, ok: false, error: 'docx_not_supported_paste_manually', size: f.size });
        continue;
      } else {
        // Unknown — try as text. Many random formats parse cleanly.
        content = await f.text();
      }

      if (!content.trim()) {
        results.push({ name: f.name, ok: false, error: 'empty_or_unreadable', size: f.size });
        continue;
      }

      const { data, error } = await supa
        .from('t43_ad_knowledge_base')
        .insert({ title: titleBase, content, type: 'custom' })
        .select('id')
        .single();
      if (error) throw new Error(error.message);
      results.push({ name: f.name, ok: true, id: data.id, size: f.size });
    } catch (e) {
      results.push({ name: f.name, ok: false, error: e instanceof Error ? e.message : 'unknown_error', size: f.size });
    }
  }

  const okCount = results.filter((r) => r.ok).length;
  return NextResponse.json({ ok: okCount > 0, results, count: okCount });
}

/* Use Claude's document content block to extract text from a PDF.
   Sticks with Haiku 4.5 for speed — we just want clean text, not a deep
   transformation. */
async function extractPdfText(file: File): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY_not_set_for_pdf_extraction');
  const client = new Anthropic({ apiKey });

  const buf = Buffer.from(await file.arrayBuffer());
  const b64 = buf.toString('base64');

  const res = await client.messages.create({
    model: process.env.AD_FACTORY_MODEL || 'claude-opus-4-7',
    max_tokens: 8192,
    messages: [{
      role: 'user',
      content: [
        {
          type: 'document',
          source: { type: 'base64', media_type: 'application/pdf', data: b64 },
        },
        {
          type: 'text',
          text: 'Extract the complete text content of this PDF as clean markdown. Preserve headings, lists, and paragraph structure. Do NOT summarize, paraphrase, or add commentary — return the literal content. If the PDF is image-only and you cannot read it, return the single word UNREADABLE.',
        },
      ],
    }],
  });

  const txt = res.content
    .filter((b) => b.type === 'text')
    .map((b) => (b as { type: 'text'; text: string }).text)
    .join('\n')
    .trim();

  if (txt === 'UNREADABLE' || !txt) {
    throw new Error('pdf_unreadable_or_image_only');
  }
  return txt;
}
