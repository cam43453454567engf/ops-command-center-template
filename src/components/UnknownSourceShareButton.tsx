'use client';

/**
 * One-click "Copy share link" for the Unknown Source attribution queue.
 *
 * Pat 2026-05-18: mirrors CloserNeedsReviewShareButton — same
 * t41_hotlist_share_tokens infrastructure, scope='manager'. The
 * sales team gets a URL where they can fix lead attribution without
 * dashboard login.
 *
 * URL: /h/<manager-token>/unknown-source
 */

import { useState } from 'react';
import { Share2, Check, Loader2 } from 'lucide-react';

export default function UnknownSourceShareButton({
  className = '',
}: {
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function copyManagerLink() {
    setBusy(true);
    setErr(null);
    try {
      // Try GET (existing manager token); fall back to POST (mint a new one).
      let token: string | null = null;
      const g = await fetch('/api/hotlist/share?scope=manager');
      if (g.ok) {
        const j = await g.json();
        token = j.token ?? null;
      }
      if (!token) {
        const m = await fetch('/api/hotlist/share', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ scope: 'manager' }),
        });
        if (!m.ok) {
          const j = await m.json().catch(() => ({}));
          setErr(`Mint failed: ${j.error || m.statusText}`);
          return;
        }
        const mj = await m.json();
        token = mj.token ?? null;
      }
      if (!token) { setErr('No token available'); return; }
      const url = `${window.location.origin}/h/${token}/unknown-source`;
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch (e) {
      setErr(`Copy failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`inline-flex flex-col items-end gap-1 ${className}`}>
      <button
        onClick={copyManagerLink}
        disabled={busy}
        className={`inline-flex items-center gap-1.5 text-xs font-medium rounded-md px-3 py-1.5 transition-colors border ${
          copied
            ? 'bg-emerald-700/40 border-emerald-700/60 text-emerald-100'
            : 'bg-cyan-700/30 hover:bg-cyan-700/50 border-cyan-800/60 text-cyan-200 disabled:opacity-50'
        }`}
        title="Copy a shareable link for the team — anyone with the link can fix lead attribution"
      >
        {busy
          ? <><Loader2 size={12} className="animate-spin" />Copying…</>
          : copied
            ? <><Check size={12} />Link copied — paste in Slack</>
            : <><Share2 size={12} />Copy share link</>}
      </button>
      {err && <span className="text-[10px] text-rose-300">{err}</span>}
    </div>
  );
}
