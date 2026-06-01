// GET /api/data/audits/share-token
//
// Returns the env-configured AUDITS_PUBLIC_TOKEN so the dashboard's "Share
// with team" button can build a public URL the team can use without the
// dashboard password. The token is a long random string set in Vercel env.
//
// This endpoint is gated by the normal cookie auth (only the operator who
// is logged in can fetch the share token). The team uses the resulting URL
// (with ?team_token=...) — the middleware allows that token to bypass auth
// for /audits and /api/data/audits paths.

import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const token = process.env.AUDITS_PUBLIC_TOKEN ?? '';
  return NextResponse.json({ token });
}
