'use client';

import { useEffect, useState } from 'react';
import { Sparkles, ExternalLink, FileText, Video, BookOpen, Loader2, Lock } from 'lucide-react';

interface SearchHit {
  source: 'sop' | 'bootcamp_module' | 'vault';
  id: string;
  name: string;
  context: string;
  link: string | null;
  similarity: number;
}

const ICONS = {
  sop:             FileText,
  bootcamp_module: Video,
  vault:           BookOpen,
} as const;

const SOURCE_LABELS = {
  sop:             'SOP',
  bootcamp_module: 'Bootcamp module',
  vault:           'CEO Vault',
} as const;

/**
 * Semantic search results panel.
 *
 * Hits /api/sops/search?q= with a 250ms debounce so we're not making
 * an OpenAI call per keystroke. Renders the top 6 matches with their
 * source, context, and a deep link. Mode badge ("ai" vs "text") tells
 * the user whether they're getting embedding-quality matches or the
 * text-LIKE fallback (e.g. when OPENAI_API_KEY is missing).
 *
 * Hidden when query is < 3 chars or no results.
 */
export function AISearchResults({ query, includeVault }: { query: string; includeVault: boolean }) {
  const [hits, setHits]       = useState<SearchHit[]>([]);
  const [mode, setMode]       = useState<'semantic' | 'text' | 'noop'>('noop');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) { setHits([]); setMode('noop'); return; }
    setLoading(true);
    const timeout = setTimeout(async () => {
      try {
        const r = await fetch(
          `/api/sops/search?q=${encodeURIComponent(q)}${includeVault ? '&include_vault=true' : ''}`,
          { cache: 'no-store' },
        );
        if (!r.ok) { setHits([]); setLoading(false); return; }
        const d = await r.json();
        setHits((d.hits ?? []).slice(0, 6));
        setMode(d.mode ?? 'noop');
      } catch {
        setHits([]);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(timeout);
  }, [query, includeVault]);

  if (query.trim().length < 3) return null;

  return (
    <div className="mt-2 bg-gray-900/40 border border-gray-800 rounded-xl">
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-800/60">
        <div className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold inline-flex items-center gap-1.5">
          <Sparkles size={11} className="text-fuchsia-400" /> AI search
          {loading && <Loader2 size={10} className="animate-spin text-fuchsia-400" />}
        </div>
        {mode === 'text' && (
          <span className="text-[10px] text-amber-300/80 inline-flex items-center gap-1">
            <Lock size={9} /> Text-only (no OpenAI key)
          </span>
        )}
      </div>
      {hits.length === 0 ? (
        <div className="px-3 py-4 text-xs text-gray-500 text-center">
          {loading ? 'Searching…' : 'No matches yet — try different wording.'}
        </div>
      ) : (
        <div className="py-1">
          {hits.map((h) => {
            const Icon = ICONS[h.source] ?? FileText;
            const inner = (
              <div className="flex items-center gap-2.5 px-3 py-2 hover:bg-gray-800/40 transition-colors group">
                <div className="bg-gray-800/60 rounded p-1 flex-shrink-0">
                  <Icon size={12} className="text-fuchsia-300" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-white truncate">{h.name}</div>
                  <div className="text-[11px] text-gray-500 truncate">
                    {SOURCE_LABELS[h.source]} {h.context && `· ${h.context}`}
                  </div>
                </div>
                {h.similarity > 0 && (
                  <span className="text-[10px] text-gray-600 font-mono flex-shrink-0">
                    {Math.round(h.similarity * 100)}%
                  </span>
                )}
                {h.link && <ExternalLink size={11} className="text-gray-500 flex-shrink-0 group-hover:text-fuchsia-300" />}
              </div>
            );
            return h.link ? (
              <a key={`${h.source}:${h.id}`} href={h.link} target="_blank" rel="noopener noreferrer" className="block">
                {inner}
              </a>
            ) : (
              <div key={`${h.source}:${h.id}`}>{inner}</div>
            );
          })}
        </div>
      )}
    </div>
  );
}
