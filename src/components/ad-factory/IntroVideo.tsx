'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Play, X } from 'lucide-react';

/**
 * Loom walkthrough video that pops up at the top of the Asset Factory
 * dashboard the first time someone loads it. They can:
 *   - close it (becomes a small "Watch tutorial" button)
 *   - reopen it any time after closing
 *
 * Closed state persists in localStorage so they don't see it expanded
 * on every refresh — but the small reopen button stays visible so
 * they can revisit at any time.
 *
 * Pat 2026-05-06: Loom share URL is
 *   https://www.loom.com/share/<id>
 * The embed URL is
 *   https://www.loom.com/embed/<id>
 */
const LOOM_VIDEO_ID = '1ff80ba381574d98bff61b6aae593060';
const STORAGE_KEY = 'ad-factory-intro-collapsed';

export function IntroVideo() {
  // Default to closed during SSR so we don't get a hydration mismatch
  // between server (no localStorage) and client. We expand on the
  // client only after reading the storage flag.
  const [open, setOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const dismissed = window.localStorage.getItem(STORAGE_KEY);
      // First-time visitors → expanded by default
      if (dismissed === null) {
        setOpen(true);
      } else if (dismissed === 'open') {
        setOpen(true);
      }
    } catch { /* localStorage might be blocked — default to closed */ }
    setHydrated(true);
  }, []);

  const setOpenAndPersist = (next: boolean) => {
    setOpen(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? 'open' : 'closed');
    } catch { /* noop */ }
  };

  // Until we've read localStorage, render nothing — avoids the brief
  // flash of the expanded panel on a returning visitor.
  if (!hydrated) {
    return <div className="mb-4 h-[42px]" />;
  }

  return (
    <div className="mb-6">
      {open ? (
        <div className="bg-gray-900/40 border border-gray-800 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-gray-800/80">
            <div className="flex items-center gap-2 min-w-0">
              <Play size={14} className="text-fuchsia-400 flex-shrink-0" />
              <div className="text-sm font-semibold text-white truncate">
                How the Asset Factory works
              </div>
              <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-300 flex-shrink-0">
                Tutorial
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setOpenAndPersist(false)}
                className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-gray-800"
                title="Collapse"
              >
                <ChevronUp size={12} /> Hide
              </button>
              <button
                onClick={() => setOpenAndPersist(false)}
                className="text-gray-500 hover:text-white p-1.5 rounded hover:bg-gray-800"
                title="Close"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="relative" style={{ paddingTop: '56.25%' /* 16:9 */ }}>
            <iframe
              src={`https://www.loom.com/embed/${LOOM_VIDEO_ID}?hideEmbedTopBar=true`}
              allowFullScreen
              className="absolute inset-0 w-full h-full"
              title="Asset Factory walkthrough"
            />
          </div>
        </div>
      ) : (
        <button
          onClick={() => setOpenAndPersist(true)}
          className="inline-flex items-center gap-2 text-xs font-medium text-gray-300 hover:text-white bg-gray-900/40 hover:bg-gray-800/60 border border-gray-800 hover:border-fuchsia-500/40 rounded-lg px-3 py-2 transition-colors"
          title="Replay tutorial"
        >
          <Play size={12} className="text-fuchsia-400" />
          Watch tutorial
          <ChevronDown size={12} />
        </button>
      )}
    </div>
  );
}
