'use client';

/**
 * Status badge for an ad-factory generation. Shared by the dashboard
 * page, history page, and generation-detail page — extracted out of
 * src/app/marketing/page.tsx because Next.js doesn't allow non-page
 * exports from a `page.tsx` file (TS2344).
 */
export function StatusPill({ status }: { status: string }) {
  const COLORS: Record<string, string> = {
    configuring: 'bg-gray-500/15 text-gray-300 border-gray-500/30',
    ideating:    'bg-blue-500/15 text-blue-300 border-blue-500/30',
    reviewing:   'bg-amber-500/15 text-amber-300 border-amber-500/30',
    generating:  'bg-purple-500/15 text-purple-300 border-purple-500/30',
    complete:    'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    error:       'bg-red-500/15 text-red-300 border-red-500/30',
  };
  const cls = COLORS[status] ?? 'bg-gray-500/15 text-gray-300 border-gray-500/30';
  return (
    <span className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${cls}`}>
      {status}
    </span>
  );
}
