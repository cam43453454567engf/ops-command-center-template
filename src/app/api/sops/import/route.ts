// POST /api/sops/import — bulk-import SOPs from a pasted CSV/TSV.
//
// Accepts JSON body { csv: string, mode: 'upsert' | 'append' }
// Headers row REQUIRED. Recognised columns (case-insensitive):
//   name, position, department, offer, link, link_type, software, tags
// `name` is required. Unknown columns are dropped.
//
// mode='upsert' — match on (name, department) and update the link/
//                 software/etc. on existing rows. Use this to backfill
//                 the seeded SOP rows that came in with link=NULL.
// mode='append' — straight insert; allows duplicates.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const DEPARTMENTS  = new Set(['ceo', 'ops', 'sales', 'creative', 'client', 'marketing']);
const OFFERS       = new Set(['ai_installation', 'coaching', 'all']);
const LINK_TYPES   = new Set(['google_doc', 'loom', 'notion', 'other']);
const VALID_FIELDS = new Set(['name', 'position', 'department', 'offer', 'link', 'link_type', 'software', 'tags']);

interface ParsedRow {
  name?: string;
  position?: string | null;
  department?: string;
  offer?: string;
  link?: string | null;
  link_type?: string | null;
  software?: string | null;
  tags?: string[];
}

export async function POST(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const body = await req.json().catch(() => null) as { csv?: string; mode?: 'upsert' | 'append' } | null;
  if (!body?.csv) return NextResponse.json({ error: 'csv_required' }, { status: 400 });

  const mode = body.mode === 'append' ? 'append' : 'upsert';

  // Parse — supports comma OR tab; auto-detect by inspecting the header
  const lines = body.csv.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return NextResponse.json({ error: 'need_header_plus_one_row' }, { status: 400 });

  const sep = lines[0].includes('\t') ? '\t' : ',';
  const headers = splitCsvRow(lines[0], sep).map((h) => h.toLowerCase().trim());

  const rows: ParsedRow[] = [];
  const errors: string[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvRow(lines[i], sep);
    const row: ParsedRow = {};
    for (let j = 0; j < headers.length; j++) {
      const h = headers[j];
      const cell = (cells[j] ?? '').trim();
      if (!VALID_FIELDS.has(h)) continue;
      if (cell === '') continue;
      if (h === 'tags') {
        row.tags = cell.split(/[,;|]/).map((t) => t.trim()).filter(Boolean);
      } else {
        (row as Record<string, unknown>)[h] = cell;
      }
    }
    if (!row.name) {
      errors.push(`Row ${i + 1}: missing name`);
      continue;
    }
    if (row.department && !DEPARTMENTS.has(row.department)) {
      errors.push(`Row ${i + 1}: invalid department "${row.department}"`);
      continue;
    }
    if (row.offer && !OFFERS.has(row.offer))           row.offer = 'all';
    if (row.link_type && !LINK_TYPES.has(row.link_type)) row.link_type = 'other';
    if (!row.department) row.department = 'ops'; // safest fallback
    if (!row.offer)      row.offer = 'all';
    rows.push(row);
  }

  if (rows.length === 0) {
    return NextResponse.json({ error: 'no_valid_rows', errors }, { status: 400 });
  }

  let upserted = 0;
  let inserted = 0;
  if (mode === 'upsert') {
    // Match each row on (name, department); update if exists, insert otherwise.
    for (const row of rows) {
      const { data: existing } = await supa
        .from('t56_sop_ongoing')
        .select('id')
        .eq('name',       row.name!)
        .eq('department', row.department!)
        .limit(1);
      if (existing && existing.length > 0) {
        await supa.from('t56_sop_ongoing').update({ ...row, updated_at: new Date().toISOString() }).eq('id', existing[0].id);
        upserted += 1;
      } else {
        const { error: e } = await supa.from('t56_sop_ongoing').insert(row);
        if (!e) inserted += 1;
        else errors.push(`Insert failed for "${row.name}": ${e.message}`);
      }
    }
  } else {
    const { error: e } = await supa.from('t56_sop_ongoing').insert(rows);
    if (e) return NextResponse.json({ error: e.message }, { status: 500 });
    inserted = rows.length;
  }

  return NextResponse.json({
    ok:       true,
    mode,
    inserted,
    upserted,
    skipped:  errors.length,
    errors:   errors.slice(0, 10),
  });
}

/** Tiny CSV parser — handles quoted cells with embedded commas. Good
    enough for paste-from-Google-Sheets; not a full RFC4180 implementation. */
function splitCsvRow(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i += 1; }
      else inQuotes = !inQuotes;
    } else if (c === sep && !inQuotes) {
      out.push(cur); cur = '';
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out;
}
