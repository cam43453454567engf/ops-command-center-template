// Shared helper — resolve a hotlist share token to its scope.
//
// Returns:
//   { scope: 'closer', closer_email: 'jordan.avery@…' } — per-closer link
//   { scope: 'manager' }                              — manager-wide link (overview + all closers)
//   null                                              — invalid / revoked
//
// Used by:
//   - /h/[token]/page.tsx          (renders the public hotlist)
//   - /h/[token]/[closer]/page.tsx (manager drilling into a closer)
//   - /api/hotlist/public/*        (CRUD)
//   - /api/avatars/upload          (token-based auth path)

import 'server-only';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export type ResolvedToken =
  | { scope: 'closer'; closer_email: string }
  | { scope: 'manager' };

export async function resolveShareTokenFull(token: string | null | undefined): Promise<ResolvedToken | null> {
  if (!token || token.length < 8) return null;
  const sb = await getServerSupabaseAsync();
  if (!sb) return null;
  const { data, error } = await sb
    .from('t41_hotlist_share_tokens')
    .select('closer_email, revoked_at, scope')
    .eq('token', token)
    .maybeSingle();
  if (error || !data || data.revoked_at) return null;
  if (data.scope === 'manager') return { scope: 'manager' };
  const closer = (data.closer_email ?? '').toLowerCase().trim();
  if (!closer) return null;
  return { scope: 'closer', closer_email: closer };
}

// Back-compat shim. Older callers got just the closer email back.
// Manager-scope tokens now return null here (callers that should also
// accept manager tokens must migrate to resolveShareTokenFull).
export async function resolveShareToken(token: string | null | undefined): Promise<string | null> {
  const r = await resolveShareTokenFull(token);
  if (r && r.scope === 'closer') return r.closer_email;
  return null;
}
