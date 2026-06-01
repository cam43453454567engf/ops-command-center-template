import { NextResponse } from 'next/server';
import { getLeads } from '@/lib/dataSources';

export const maxDuration = 120; // Allow up to 2 min for full GHL pull
export const dynamic = 'force-dynamic';

// Pat 2026-05-08: dropped the 10-minute in-memory cache that was
// causing the X button on the Unknown Source queue to "fail". The flow:
//   1. Team clicks X → /api/leads/remove writes a t16_overrides removed_at row
//   2. Page refreshes → /api/data/leads returns CACHED data (without
//      the override applied) → lead reappears for up to 10 min.
// The cache existed because the GHL fallback path took ~30s. Supabase
// is now the primary path and completes in <1s, so the cache hurts
// (stale data after edits) more than it helps. force-dynamic + no-store
// also blocks browser-level caching.
export async function GET() {
  try {
    const leads = await getLeads();
    return new NextResponse(JSON.stringify(leads), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? 'Failed to load leads' }, { status: 500 });
  }
}
