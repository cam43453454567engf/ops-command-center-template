// GET /api/marketing/share-token
//
// Returns the env-configured MARKETING_PUBLIC_TOKEN so Pat's "Public
// review link" button on the Ad Factory dashboard can build a URL the
// marketing team can use without the dashboard password.
//
// Gated by normal cookie auth. The team uses the resulting URL
// (with ?team_token=...) — the middleware allows that token to bypass
// auth for /marketing and /api/marketing paths only.

import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const token = process.env.MARKETING_PUBLIC_TOKEN ?? '';
  return NextResponse.json({ token });
}
