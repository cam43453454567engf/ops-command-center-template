// Shared helpers for the closer-profile master record.
// Backs /api/sales/closer-profiles (CRUD) and is joined into every
// team-overview / closer-profile request that needs avatar + full name.

import type { SupabaseClient } from '@supabase/supabase-js';

export interface CloserProfile {
  closer_email: string;
  full_name: string;
  avatar_url: string | null;
  role: 'closer' | 'setter' | 'csm' | 'manager';
  offer: string | null;
  start_date: string | null;
  is_active: boolean;
  /** Alternative names the EOD parsers may capture for this person.
   *  E.g. "Jay" for "Devin Gicquel". Used by the closer-name match
   *  logic in team-overview / closer-stats / etc. */
  nicknames: string[];
}

/** Fallback name derivation when no t60 row exists yet. */
export function deriveFullName(email: string): string {
  const local = email.split('@')[0] ?? email;
  return local.split(/[.\-_]/).filter(Boolean)
    .map(p => p[0].toUpperCase() + p.slice(1))
    .join(' ');
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('');
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache');
}

/** Bulk fetch — returns a Map keyed by closer_email. Missing → derive defaults. */
export async function fetchCloserProfiles(
  sb: SupabaseClient,
  emails: string[],
): Promise<{ profiles: Map<string, CloserProfile>; schema_missing: boolean }> {
  const lower = emails.map(e => e.toLowerCase());
  const out = new Map<string, CloserProfile>();
  // Seed with derived defaults so callers never get a miss on a known email.
  for (const e of lower) {
    out.set(e, {
      closer_email: e,
      full_name: deriveFullName(e),
      avatar_url: null,
      role: 'closer',
      offer: null,
      start_date: null,
      is_active: true,
      nicknames: [],
    });
  }
  if (lower.length === 0) return { profiles: out, schema_missing: false };

  const { data, error } = await sb
    .from('t60_closer_profiles')
    .select('*')
    .in('closer_email', lower);

  if (error) {
    if (isMissingTableError(error)) return { profiles: out, schema_missing: true };
    throw error;
  }
  for (const row of (data ?? []) as CloserProfile[]) {
    out.set(row.closer_email.toLowerCase(), row);
  }
  return { profiles: out, schema_missing: false };
}

export async function upsertCloserProfile(
  sb: SupabaseClient,
  input: Partial<CloserProfile> & { closer_email: string },
): Promise<{ ok: true; profile: CloserProfile } | { ok: false; error: string; schema_missing?: boolean }> {
  const row = {
    closer_email: input.closer_email.toLowerCase(),
    full_name: input.full_name ?? deriveFullName(input.closer_email),
    avatar_url: input.avatar_url ?? null,
    role: input.role ?? 'closer',
    offer: input.offer ?? null,
    start_date: input.start_date ?? null,
    is_active: input.is_active ?? true,
    nicknames: Array.isArray(input.nicknames) ? input.nicknames : [],
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await sb
    .from('t60_closer_profiles')
    .upsert(row, { onConflict: 'closer_email' })
    .select('*')
    .single();

  if (error) {
    if (isMissingTableError(error)) return { ok: false, error: 'schema_missing', schema_missing: true };
    return { ok: false, error: error.message };
  }
  return { ok: true, profile: data as CloserProfile };
}
