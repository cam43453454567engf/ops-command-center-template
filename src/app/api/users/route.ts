import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/users — list all dashboard users.
 *
 * POST /api/users — create a new user.
 *   Body: { email, full_name, role, password, roster_name? }
 *   Server hashes the password with bcrypt before storing.
 *
 * 2026-05-02 (Pat): foundation for multi-user auth. The actual
 * login flow + per-role view gating ships in a separate sprint —
 * this endpoint just lets the team be added to t92_dashboard_users.
 */

export const ROLES = [
  'admin',           // Full access — Pat, co-founders
  'sales_manager',   // Full sales team views + setter / closer leaderboards
  'cmo',             // Marketing + qualitative reports
  'marketing',       // Content / ad data
  'closer',          // Their own calls + leaderboard row only
  'setter',          // Their own setter activity only
  'csm',             // Their own clients + upsell tracking only
] as const;
export type Role = typeof ROLES[number];

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  roster_name: string | null;
  active: boolean;
  created_at: string;
  last_login_at: string | null;
}

export async function GET() {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ users: [], configured: false }, { status: 500 });

  const { data, error } = await supa
    .from('t92_dashboard_users')
    .select('id, email, full_name, role, roster_name, active, created_at, last_login_at')
    .order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ users: (data ?? []) as UserRow[], roles: ROLES });
}

export async function POST(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  let body: { email?: string; full_name?: string; role?: string; password?: string; roster_name?: string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: 'invalid json' }, { status: 400 }); }

  const email = (body.email ?? '').trim().toLowerCase();
  const fullName = (body.full_name ?? '').trim();
  const role = (body.role ?? 'admin').trim();
  const password = body.password ?? '';
  const rosterName = body.roster_name?.trim() || null;

  if (!email || !fullName) return NextResponse.json({ error: 'email and full_name required' }, { status: 400 });
  if (password && password.length < 6) return NextResponse.json({ error: 'password must be at least 6 chars' }, { status: 400 });
  if (!ROLES.includes(role as Role)) return NextResponse.json({ error: `role must be one of: ${ROLES.join(', ')}` }, { status: 400 });

  // Hash password if provided. Lazy-import bcryptjs so the module doesn't
  // bloat the cold-start of every other route.
  let passwordHash: string | null = null;
  if (password) {
    const bcrypt = await import('bcryptjs');
    passwordHash = await bcrypt.hash(password, 10);
  }

  const { data, error } = await supa
    .from('t92_dashboard_users')
    .insert({
      email,
      full_name: fullName,
      role,
      password_hash: passwordHash,
      roster_name: rosterName,
      active: true,
    })
    .select('id, email, full_name, role, roster_name, active, created_at, last_login_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'email already exists' }, { status: 409 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ user: data as UserRow }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const url = new URL(req.url);
  const id = url.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const { error } = await supa.from('t92_dashboard_users').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
