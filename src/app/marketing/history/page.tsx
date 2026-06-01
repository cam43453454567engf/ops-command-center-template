'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, Clock, ArrowRight, Loader2 } from 'lucide-react';
import type { Generation } from '@/lib/ad-factory/types';
import { StatusPill } from '@/components/ad-factory/StatusPill';
import { useMarketingToken } from '@/hooks/useMarketingToken';

export default function HistoryPage() {
  const { apiUrl, pageHref } = useMarketingToken();
  const [rows, setRows] = useState<Generation[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const res = await fetch(apiUrl('/api/marketing/generations'), { cache: 'no-store' });
      if (res.ok) setRows((await res.json()).rows ?? []);
      setLoading(false);
    })();
  }, [apiUrl]);

  return (
    <div className="px-6 py-6 max-w-5xl mx-auto">
      <Link href={pageHref('/marketing')} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 mb-3">
        <ArrowLeft size={12} /> Asset Factory
      </Link>
      <h1 className="text-2xl font-bold text-white flex items-center gap-2">
        <Clock size={22} className="text-amber-400" /> History
      </h1>
      <p className="text-sm text-gray-400 mt-1 mb-6">Every past generation, newest first.</p>

      {loading && <div className="text-sm text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</div>}
      {!loading && rows.length === 0 && (
        <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-8 text-center text-gray-500">
          No generations yet.
        </div>
      )}
      <div className="space-y-2">
        {rows.map((g) => (
          <Link
            key={g.id}
            href={pageHref(`/marketing/generation/${g.id}`)}
            className="flex items-center justify-between bg-gray-900/40 hover:bg-gray-800/60 border border-gray-800 rounded-lg px-4 py-3 transition-colors"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-white truncate">{g.name}</span>
                <StatusPill status={g.status} />
              </div>
              <div className="text-xs text-gray-500 mt-0.5">
                {new Date(g.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: '2-digit', hour: 'numeric', minute: '2-digit' })}
                {' · '}{g.ad_type} · {g.quantity} concepts
                {g.category ? ` · cat ${g.category}` : ''}
                {g.industry ? ` · ${g.industry}` : ''}
              </div>
            </div>
            <ArrowRight size={16} className="text-gray-500 flex-shrink-0 ml-3" />
          </Link>
        ))}
      </div>
    </div>
  );
}
