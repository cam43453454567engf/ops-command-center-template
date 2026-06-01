// Avatar upload.
//
// Auth: behind the regular dashboard cookie middleware. The public closer
// page hits this with ?t=<share_token> AND the request also has to go
// through PUBLIC_PATHS in middleware (we add /api/avatars there) — so
// we double-check the token here before accepting the upload.
//
// Files go to the public `avatars` Supabase storage bucket. Bucket
// creation lives in migration 0053_avatars_bucket.sql (or applied
// directly via admin_exec_sql on 2026-05-12).

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { resolveShareTokenFull } from '@/lib/hotlist/validate-share-token';
import { isCookieValid, AUTH_COOKIE_NAME } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
]);

export async function POST(req: NextRequest) {
  // This route is in PUBLIC_PATHS so the public /h/<token> page can
  // upload without a dashboard cookie. We enforce auth here ourselves —
  // EITHER a valid hot-list share token OR a valid dashboard cookie.
  const url = new URL(req.url);
  const token = url.searchParams.get('t');
  let authed = false;
  if (token) {
    // Accept either closer-scope (avatar upload from /h/<closer-token>)
    // OR manager-scope (avatar upload from the team-overview admin UI
    // on the manager share link). Pat 2026-05-18.
    const resolved = await resolveShareTokenFull(token);
    if (resolved) authed = true;
  }
  if (!authed) {
    const password = (process.env.DASHBOARD_AUTH_PASS ?? '').trim();
    const secret = ((process.env.DASHBOARD_AUTH_SECRET ?? '').trim()) || password;
    const cookieValue = req.cookies.get(AUTH_COOKIE_NAME)?.value;
    if (password && secret && cookieValue) {
      authed = await isCookieValid(cookieValue, password, secret);
    }
  }
  if (!authed) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'invalid_form' }, { status: 400 });
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'no_file' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'file_too_large' }, { status: 400 });
  if (!ALLOWED_MIME.has(file.type)) {
    return NextResponse.json({ error: 'unsupported_mime', got: file.type }, { status: 400 });
  }

  const ext = file.type.split('/')[1] || 'jpg';
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  const { error: upErr } = await sb.storage.from('avatars').upload(path, buffer, {
    contentType: file.type,
    cacheControl: '31536000',
    upsert: false,
  });
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });

  const { data: urlData } = sb.storage.from('avatars').getPublicUrl(path);
  return NextResponse.json({ url: urlData.publicUrl, path });
}
