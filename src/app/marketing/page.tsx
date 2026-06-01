'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Megaphone, Plus, ArrowRight, Sparkles, Clock, BookOpen, Loader2, Share2, Check, Zap,
  FileText, Image as ImageIcon, Mail, Clapperboard, ThumbsUp, Target,
} from 'lucide-react';
import type { Generation } from '@/lib/ad-factory/types';
import { useMarketingToken } from '@/hooks/useMarketingToken';
import { StatusPill } from '@/components/ad-factory/StatusPill';
import { IntroVideo } from '@/components/ad-factory/IntroVideo';

export default function AdFactoryDashboardPage() {
  const { apiUrl, pageHref, isTeamMode } = useMarketingToken();
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [kbCount, setKbCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [seedBusy, setSeedBusy] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [gRes, kRes] = await Promise.all([
        fetch(apiUrl('/api/marketing/generations'), { cache: 'no-store' }),
        fetch(apiUrl('/api/marketing/kb'), { cache: 'no-store' }),
      ]);
      if (gRes.ok) setGenerations((await gRes.json()).rows ?? []);
      if (kRes.ok) {
        const kb = (await kRes.json()).rows ?? [];
        setKbCount(kb.length);
        // Auto-seed on first visit (operator only — team-mode shouldn't trigger this)
        if (kb.length === 0 && !seedBusy && !isTeamMode) {
          setSeedBusy(true);
          await fetch(apiUrl('/api/marketing/kb/seed'), { method: 'POST' });
          const k2 = await fetch(apiUrl('/api/marketing/kb'), { cache: 'no-store' });
          if (k2.ok) setKbCount(((await k2.json()).rows ?? []).length);
          setSeedBusy(false);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  /** Build the "Public review link" for the marketing team. The token
      lives in MARKETING_PUBLIC_TOKEN (Vercel env). The middleware lets
      that token bypass auth for /marketing + /api/marketing only. */
  const copyShareLink = async () => {
    try {
      const res = await fetch('/api/marketing/share-token', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { token } = await res.json();
      if (!token) throw new Error('No token configured');
      const url = `${window.location.origin}/marketing?team_token=${encodeURIComponent(token)}`;
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
    } catch (e) {
      console.error('[marketing] share-token fetch failed:', e);
      alert('Public review link is not configured. Set MARKETING_PUBLIC_TOKEN in Vercel env and redeploy.');
    }
  };

  useEffect(() => { fetchAll(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const totalGenerations = generations.length;
  const completeCount = generations.filter((g) => g.status === 'complete').length;
  const inFlight = totalGenerations - completeCount;
  const recent = generations.slice(0, 5);

  // Aggregate counts from generations for the stat cards
  const totalConcepts = generations.reduce((acc, g) => acc + (g.quantity || 0), 0);

  return (
    <div className="px-6 py-6 max-w-[1700px] mx-auto">
      <IntroVideo />
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Megaphone size={24} className="text-fuchsia-400" />
            Asset Factory
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            AI-generated Meta ad concepts, scripts, and images for the AI Installation offer.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isTeamMode && (
            <button
              onClick={copyShareLink}
              className="inline-flex items-center gap-2 bg-gray-900 hover:bg-gray-800 border border-gray-700 hover:border-fuchsia-500/40 text-gray-200 text-sm font-medium px-4 py-2 rounded-lg"
              title="Copy a link your marketing team can use without dashboard access"
            >
              {shareCopied
                ? <><Check size={14} className="text-emerald-400" /> Link copied</>
                : <><Share2 size={14} /> Public review link</>
              }
            </button>
          )}
          <Link
            href={pageHref('/marketing/generate')}
            className="inline-flex items-center gap-2 bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-sm font-medium px-4 py-2 rounded-lg"
          >
            <Plus size={16} /> New generation
          </Link>
        </div>
      </div>

      {/* Stats — hero row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Stat label="Total Generations"  value={String(totalGenerations)} accent="text-fuchsia-400" Icon={Zap} />
        <Stat label="Complete"            value={String(completeCount)}    accent="text-emerald-400" Icon={Check} />
        <Stat label="In Progress"         value={String(inFlight)}         accent="text-amber-400"   Icon={Loader2} spin={inFlight > 0} />
        <Stat label="Knowledge Base"      value={seedBusy ? '…' : String(kbCount)} accent="text-blue-400" Icon={BookOpen} />
      </div>

      {/* Quick Actions + Recent — two-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* LEFT: Quick Actions panel */}
        <Panel
          title="Quick actions"
          subtitle="Generate ad scripts and manage your creative library"
          Icon={Zap}
        >
          <div className="space-y-2">
            <QuickAction
              href={pageHref('/marketing/generate?type=video_ad')}
              icon={<FileText size={18} className="text-fuchsia-400" />}
              title="Generate video scripts"
              subtitle="60-180s scripts with on-screen text cues"
            />
            <QuickAction
              href={pageHref('/marketing/generate?type=image_ad')}
              icon={<ImageIcon size={18} className="text-amber-400" />}
              title="Generate image ads"
              subtitle="Headline + on-image text + AI-rendered visual"
            />
            <QuickAction
              href={pageHref('/marketing/generate?type=email_batch')}
              icon={<Mail size={18} className="text-sky-400" />}
              title="Generate email batch"
              subtitle="Subject + preview + body + CTA per email"
            />
            <QuickAction
              href={pageHref('/marketing/generate?type=vsl')}
              icon={<Clapperboard size={18} className="text-purple-400" />}
              title="Generate VSL"
              subtitle="Long-form video sales letter (opener + body + close)"
            />
            <QuickAction
              href={pageHref('/marketing/generate?type=thank_you_video')}
              icon={<ThumbsUp size={18} className="text-emerald-400" />}
              title="Generate thank-you video"
              subtitle="45-90s post-conversion next-step nudge"
            />
            <QuickAction
              href={pageHref('/marketing/generate?type=retargeting_content')}
              icon={<Target size={18} className="text-rose-400" />}
              title="Generate retargeting content"
              subtitle="Warm-audience ads tuned to segment + friction"
            />
            <QuickAction
              href={pageHref('/marketing/knowledge-base')}
              icon={<BookOpen size={18} className="text-blue-400" />}
              title="Knowledge base"
              subtitle={`${kbCount} entr${kbCount === 1 ? 'y' : 'ies'} feeding the AI`}
            />
          </div>
        </Panel>

        {/* RIGHT: Recent Generations */}
        <Panel
          title="Recent generations"
          subtitle="Your latest ad generation batches"
          Icon={Clock}
          rightSlot={
            generations.length > 5 && (
              <Link href={pageHref('/marketing/history')} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1">
                View all <ArrowRight size={12} />
              </Link>
            )
          }
        >
          {loading && <div className="text-sm text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</div>}
          {!loading && recent.length === 0 && (
            <div className="text-center text-gray-500 text-sm py-6">
              No generations yet. Click <span className="text-fuchsia-300">New generation</span> to start.
            </div>
          )}
          <div className="space-y-1.5">
            {recent.map((g) => (
              <Link
                key={g.id}
                href={pageHref(`/marketing/generation/${g.id}`)}
                className="flex items-center justify-between bg-gray-950/40 hover:bg-gray-800/40 border border-gray-800 hover:border-gray-700 rounded-lg px-3 py-2.5 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-white text-sm truncate">{g.name}</span>
                    <StatusPill status={g.status} />
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    {g.ad_type} · {g.quantity} concept{g.quantity === 1 ? '' : 's'}
                    {g.category ? ` · cat ${g.category}` : ''}
                  </div>
                </div>
                <ArrowRight size={14} className="text-gray-600 flex-shrink-0 ml-2" />
              </Link>
            ))}
          </div>
        </Panel>
      </div>

      {/* Footer hint when totals exist */}
      {totalConcepts > 0 && (
        <div className="mt-6 text-[11px] text-gray-600 text-center">
          {totalConcepts} concept{totalConcepts === 1 ? '' : 's'} generated across {totalGenerations} run{totalGenerations === 1 ? '' : 's'}.
        </div>
      )}
    </div>
  );
}

function Stat({
  label, value, accent, Icon, spin,
}: {
  label: string; value: string; accent?: string;
  Icon?: React.ComponentType<{ size?: number; className?: string }>;
  spin?: boolean;
}) {
  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-4 relative overflow-hidden">
      <div className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${accent ?? 'text-white'}`}>{value || '—'}</div>
      {Icon && (
        <Icon size={16} className={`absolute top-3 right-3 opacity-30 ${accent ?? 'text-gray-500'} ${spin ? 'animate-spin' : ''}`} />
      )}
    </div>
  );
}

function Panel({
  title, subtitle, Icon, rightSlot, children,
}: {
  title: string;
  subtitle: string;
  Icon: React.ComponentType<{ size?: number; className?: string }>;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Icon size={14} className="text-fuchsia-400" />
            {title}
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>
        </div>
        {rightSlot}
      </div>
      {children}
    </div>
  );
}

function QuickAction({ href, icon, title, subtitle }: { href: string; icon: React.ReactNode; title: string; subtitle: string }) {
  return (
    <Link
      href={href}
      className="bg-gray-950/40 hover:bg-gray-800/40 border border-gray-800 hover:border-gray-700 rounded-lg p-3 flex items-start gap-3 group transition-colors"
    >
      <div className="bg-gray-800/60 rounded-lg p-2">{icon}</div>
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-white text-sm group-hover:text-fuchsia-300 transition-colors">{title}</div>
        <div className="text-xs text-gray-500 mt-0.5">{subtitle}</div>
      </div>
      <ArrowRight size={14} className="text-gray-600 group-hover:text-fuchsia-300 transition-colors mt-2.5" />
    </Link>
  );
}

