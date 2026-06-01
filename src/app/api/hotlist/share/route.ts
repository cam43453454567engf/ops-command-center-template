// Mint / fetch / revoke a per-closer share token.
//
// POST   /api/hotlist/share  { closer_email }  → mint (or return existing).
// GET    /api/hotlist/share?closer_email=…     → return existing token (or 404).
// DELETE /api/hotlist/share?closer_email=…     → revoke (sets revoked_at).
//
// Internal-auth only (the regular dashboard cookie). Closers themselves use
// the token via the public /h/<token> URL.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { randomBytes } from 'crypto';
import { requireManagerOrCookie } from '@/lib/auth/manager-or-cookie';

export const dynamic = 'force-dynamic';

function newToken(): string {
  return randomBytes(24).toString('base64url');
}

function closerLabelFor(email: string): string {
  const local = email.split('@')[0];
  return local.split(/[.\-_]/).filter(Boolean).map(p => p[0].toUpperCase() + p.slice(1)).join(' ');
}

export async function POST(req: NextRequest) {
  if (!(await requireManagerOrCookie(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => null) as {
    closer_email?: string;
    scope?: 'closer' | 'manager';
  } | null;
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // ─── Manager scope ──────────────────────────────────────────────────
  // One active manager token at a time (enforced by partial unique idx).
  // Reuse if not revoked.
  if (body?.scope === 'manager') {
    const { data: existing } = await sb
      .from('t41_hotlist_share_tokens')
      .select('token, revoked_at')
      .eq('scope', 'manager')
      .is('revoked_at', null)
      .maybeSingle();
    if (existing && !existing.revoked_at) {
      return NextResponse.json({ token: existing.token, scope: 'manager', reused: true });
    }
    const token = newToken();
    const { error } = await sb
      .from('t41_hotlist_share_tokens')
      .insert({
        token,
        scope: 'manager',
        // Sentinel value — schema still requires closer_email NOT NULL.
        // Partial unique index on scope='closer' ignores this row, so no
        // collision with real closer rows. ('*manager*' prefix makes it
        // obvious in pg).
        closer_email: '*manager*',
        closer_label: 'Sales Manager Overview',
        revoked_at: null,
      });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ token, scope: 'manager', reused: false });
  }

  // ─── Closer scope ──────────────────────────────────────────────────
  // Pat 2026-05-15: migration 0054 dropped the unique constraint on
  // closer_email and replaced it with a partial unique index where
  // scope='closer'. PostgREST .upsert(onConflict:'closer_email') can't
  // match a partial index, so the old upsert path silently 500'd when a
  // closer had a revoked row from a previous mint. Split into branches:
  //   - no row at all      → insert
  //   - revoked row exists → update it (recycle the slot)
  //   - active row exists  → return reused token
  const closer = (body?.closer_email ?? '').toLowerCase().trim();
  if (!closer) return NextResponse.json({ error: 'closer_email required' }, { status: 400 });

  const { data: existing } = await sb
    .from('t41_hotlist_share_tokens')
    .select('token, revoked_at')
    .eq('closer_email', closer)
    .eq('scope', 'closer')
    .maybeSingle();

  if (existing && !existing.revoked_at) {
    return NextResponse.json({ token: existing.token, closer_email: closer, scope: 'closer', reused: true });
  }

  const token = newToken();
  if (existing) {
    // Revoked row exists — recycle the same row with a fresh token.
    const { error } = await sb
      .from('t41_hotlist_share_tokens')
      .update({ token, revoked_at: null, created_at: new Date().toISOString() })
      .eq('closer_email', closer)
      .eq('scope', 'closer');
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ token, closer_email: closer, scope: 'closer', reused: false, recycled: true });
  }

  // No row at all — insert a fresh one.
  const { error } = await sb
    .from('t41_hotlist_share_tokens')
    .insert({
      token,
      closer_email: closer,
      closer_label: closerLabelFor(closer),
      scope: 'closer',
      revoked_at: null,
    });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ token, closer_email: closer, scope: 'closer', reused: false });
}

export async function GET(req: NextRequest) {
  if (!(await requireManagerOrCookie(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  const scope = url.searchParams.get('scope');
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  if (scope === 'manager') {
    const { data } = await sb
      .from('t41_hotlist_share_tokens')
      .select('token, revoked_at, created_at')
      .eq('scope', 'manager')
      .is('revoked_at', null)
      .maybeSingle();
    if (!data) return NextResponse.json({ token: null });
    return NextResponse.json({ token: data.token, scope: 'manager', created_at: data.created_at });
  }

  const closer = (url.searchParams.get('closer_email') ?? '').toLowerCase().trim();
  if (!closer) return NextResponse.json({ error: 'closer_email or scope=manager required' }, { status: 400 });

  const { data } = await sb
    .from('t41_hotlist_share_tokens')
    .select('token, revoked_at, created_at')
    .eq('closer_email', closer)
    .eq('scope', 'closer')
    .maybeSingle();
  if (!data || data.revoked_at) return NextResponse.json({ token: null });
  return NextResponse.json({ token: data.token, closer_email: closer, scope: 'closer', created_at: data.created_at });
}

export async function DELETE(req: NextRequest) {
  if (!(await requireManagerOrCookie(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  const scope = url.searchParams.get('scope');
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  if (scope === 'manager') {
    const { error } = await sb
      .from('t41_hotlist_share_tokens')
      .update({ revoked_at: new Date().toISOString() })
      .eq('scope', 'manager')
      .is('revoked_at', null);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  const closer = (url.searchParams.get('closer_email') ?? '').toLowerCase().trim();
  if (!closer) return NextResponse.json({ error: 'closer_email or scope=manager required' }, { status: 400 });
  const { error } = await sb
    .from('t41_hotlist_share_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('closer_email', closer)
    .eq('scope', 'closer');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
