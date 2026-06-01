'use client';

import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Check, X, Sparkles, Loader2, Copy, Trash2, Video, Image as ImageIcon,
  Clock, ClipboardList, Download, FileText, ChevronDown, ChevronRight, BookOpen,
} from 'lucide-react';
import type { Generation, Concept, Script } from '@/lib/ad-factory/types';
import { StatusPill } from '@/components/ad-factory/StatusPill';
import { useMarketingToken } from '@/hooks/useMarketingToken';

type Filter = 'all' | 'video' | 'image';

export default function GenerationDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();
  const { apiUrl, pageHref, isTeamMode } = useMarketingToken();

  const [gen, setGen]           = useState<Generation | null>(null);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [scripts, setScripts]   = useState<Script[]>([]);
  const [loading, setLoading]   = useState(true);
  const [scriptBusy, setScriptBusy] = useState(false);
  const [pollingInterval, setPollingInterval] = useState<NodeJS.Timeout | null>(null);

  const [filter, setFilter]                 = useState<Filter>('all');
  const [selectedScriptId, setSelectedId]   = useState<string | null>(null);
  const [copiedField, setCopiedField]       = useState<string | null>(null);
  const [bulkCopied, setBulkCopied]         = useState(false);
  const [zipping, setZipping]               = useState(false);

  const refetch = useCallback(async () => {
    const res = await fetch(apiUrl(`/api/marketing/generations/${id}`), { cache: 'no-store' });
    if (!res.ok) return;
    const d = await res.json();
    setGen(d.generation);
    setConcepts(d.concepts ?? []);
    setScripts(d.scripts ?? []);
    setLoading(false);
  }, [id, apiUrl]);

  useEffect(() => { refetch(); }, [refetch]);

  /* Auto-poll while AI is in flight */
  useEffect(() => {
    if (!gen) return;
    const inFlight = gen.status === 'ideating' || gen.status === 'generating';
    if (inFlight && !pollingInterval) {
      const t = setInterval(refetch, 4000);
      setPollingInterval(t);
    }
    if (!inFlight && pollingInterval) {
      clearInterval(pollingInterval);
      setPollingInterval(null);
    }
    return () => { if (pollingInterval) clearInterval(pollingInterval); };
  }, [gen, pollingInterval, refetch]);

  /* Concept toggling — only used when status is `reviewing` */
  const toggleApproved = async (c: Concept) => {
    setConcepts((prev) => prev.map((x) => x.id === c.id ? { ...x, approved: !x.approved } : x));
    await fetch(apiUrl(`/api/marketing/concepts/${c.id}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approved: !c.approved }),
    });
  };
  const setAllApproved = async (approved: boolean) => {
    const targets = concepts.filter((c) => c.approved !== approved);
    if (targets.length === 0) return;
    setConcepts((prev) => prev.map((x) => ({ ...x, approved })));
    await Promise.allSettled(targets.map((c) =>
      fetch(apiUrl(`/api/marketing/concepts/${c.id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved }),
      }),
    ));
  };

  const generateScripts = async () => {
    setScriptBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/marketing/generations/${id}/generate-scripts`), { method: 'POST' });
      if (!res.ok) {
        const err = (await res.json())?.error ?? 'Script generation failed';
        alert(err);
      }
      await refetch();
    } finally {
      setScriptBusy(false);
    }
  };

  const deleteRun = async () => {
    if (!confirm('Delete this generation and all concepts + scripts? Cannot be undone.')) return;
    await fetch(apiUrl(`/api/marketing/generations/${id}`), { method: 'DELETE' });
    router.push(pageHref('/marketing/history'));
  };

  /* Filter + active script */
  const filteredScripts = useMemo(
    () => filter === 'all' ? scripts : scripts.filter((s) => s.ad_type === filter),
    [scripts, filter],
  );
  const activeScript = useMemo(
    () => scripts.find((s) => s.id === selectedScriptId) ?? filteredScripts[0],
    [scripts, selectedScriptId, filteredScripts],
  );
  const activeConcept = useMemo(
    () => activeScript ? concepts.find((c) => c.id === activeScript.concept_id) : undefined,
    [activeScript, concepts],
  );

  /* Copy helpers */
  const copyField = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 1500);
    } catch { /* noop */ }
  };

  const copyAllScripts = async () => {
    if (scripts.length === 0) return;
    const blocks = scripts.map((s, i) => {
      const concept = concepts.find((c) => c.id === s.concept_id);
      const header =
        `═══════════════════════════════════════════════\n` +
        `AD ${i + 1} of ${scripts.length}: ${s.title}\n` +
        `Category ${s.category} · ${s.ad_type.toUpperCase()} · ${s.word_count} words` +
        (s.est_duration_sec ? ` · ~${Math.round(s.est_duration_sec)}s` : '') + `\n` +
        `═══════════════════════════════════════════════`;
      const conceptBlock = concept
        ? `\nCONCEPT: ${concept.hook}\nANGLE:   ${concept.angle}\n`
        : '';
      if (s.ad_type === 'video') {
        return [header, conceptBlock, s.content].filter(Boolean).join('\n');
      }
      const parts = [
        header,
        conceptBlock,
        `HEADLINE:\n${s.headline ?? ''}`,
        '',
        `ON-IMAGE TEXT:\n${s.image_text ?? ''}`,
        '',
        `FACEBOOK PRIMARY COPY:\n${s.content}`,
        '',
        `VISUAL DIRECTION:\n${s.visual_direction ?? ''}`,
      ];
      if (s.image_url) parts.push('', `IMAGE URL: ${s.image_url}`);
      return parts.filter(Boolean).join('\n');
    });
    try {
      await navigator.clipboard.writeText(blocks.join('\n\n\n'));
      setBulkCopied(true);
      setTimeout(() => setBulkCopied(false), 1800);
    } catch { /* noop */ }
  };

  /** Zip up every generated image for image-ads. Lazy-loads JSZip so the
      bundle stays small on the operator's normal page-load. */
  const downloadAllImages = async () => {
    const imageScripts = scripts.filter((s) => s.ad_type === 'image' && s.image_url);
    if (imageScripts.length === 0) return;
    setZipping(true);
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const folderName = (gen?.name ?? 'image-ads').replace(/[^a-zA-Z0-9 _-]/g, '');
      const folder = zip.folder(folderName) ?? zip;
      await Promise.all(imageScripts.map(async (s, i) => {
        try {
          const r = await fetch(s.image_url!);
          const blob = await r.blob();
          const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
          const safe = s.title.replace(/[^a-zA-Z0-9 _-]/g, '').replace(/\s+/g, '_').slice(0, 50);
          folder.file(`${i + 1}_${safe}.${ext}`, blob);
        } catch (e) {
          console.error('[detail] zip image fetch failed:', e);
        }
      }));
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `${folderName || 'image-ads'}.zip`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally {
      setZipping(false);
    }
  };

  if (loading || !gen) {
    return (
      <div className="px-6 py-12 max-w-4xl mx-auto text-gray-500 flex items-center gap-2">
        <Loader2 size={14} className="animate-spin" /> Loading…
      </div>
    );
  }

  const approvedCount = concepts.filter((c) => c.approved).length;
  const showConceptReview = scripts.length === 0 && concepts.length > 0;
  const showScripts = scripts.length > 0;
  const videoCount = scripts.filter((s) => s.ad_type === 'video').length;
  const imageCount = scripts.filter((s) => s.ad_type === 'image').length;
  const hasImages = scripts.some((s) => s.ad_type === 'image' && s.image_url);

  return (
    <div className="px-6 py-6 max-w-[1500px] mx-auto">
      <Link href={pageHref('/marketing')} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 mb-3">
        <ArrowLeft size={12} /> Asset Factory
      </Link>

      <div className="flex items-start justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-white flex items-center gap-2 truncate">
            {gen.name}
            <StatusPill status={gen.status} />
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            {gen.ad_type} · {gen.quantity} concepts · cat {gen.category ?? 'mixed'}
            {' · '}{new Date(gen.created_at).toLocaleDateString()}
          </p>
          {gen.error && <div className="text-xs text-red-400 mt-2">⚠ {gen.error}</div>}
        </div>

        <div className="flex items-center gap-2">
          {showScripts && (
            <button
              onClick={copyAllScripts}
              className="inline-flex items-center gap-2 text-xs font-semibold text-gray-200 bg-gray-900 hover:bg-gray-800 border border-gray-700 hover:border-fuchsia-500/50 px-3 py-2 rounded-lg"
              title="Copy every script (with headers) to clipboard"
            >
              {bulkCopied
                ? <><Check size={12} className="text-emerald-400" /> Copied {scripts.length}</>
                : <><ClipboardList size={12} /> Copy all scripts</>}
            </button>
          )}
          {showScripts && hasImages && (
            <button
              onClick={downloadAllImages}
              disabled={zipping}
              className="inline-flex items-center gap-2 text-xs font-semibold text-gray-200 bg-gray-900 hover:bg-gray-800 border border-gray-700 hover:border-fuchsia-500/50 px-3 py-2 rounded-lg disabled:opacity-60"
            >
              {zipping ? <><Loader2 size={12} className="animate-spin" /> Zipping…</>
                       : <><Download size={12} /> Download images</>}
            </button>
          )}
          {!isTeamMode && (
            <button onClick={deleteRun} className="text-gray-600 hover:text-rose-400 p-2" title="Delete this run">
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </div>

      {/* In-flight banners */}
      {gen.status === 'ideating' && (
        <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4 text-sm text-blue-200 flex items-center gap-2 mb-4">
          <Loader2 size={14} className="animate-spin" />
          AI is generating concepts… (~30-60s, polling every 4s)
        </div>
      )}
      {gen.status === 'generating' && (
        <div className="bg-purple-500/10 border border-purple-500/30 rounded-lg p-4 text-sm text-purple-200 flex items-center gap-2 mb-4">
          <Loader2 size={14} className="animate-spin" />
          AI is writing scripts + generating images for {approvedCount} concepts…
        </div>
      )}

      {/* Concept review (only when scripts haven't been generated yet) */}
      {showConceptReview && (
        <ConceptReviewSection
          concepts={concepts}
          approvedCount={approvedCount}
          scriptBusy={scriptBusy}
          onToggle={toggleApproved}
          onSelectAll={() => setAllApproved(true)}
          onDeselectAll={() => setAllApproved(false)}
          onGenerate={generateScripts}
          showGenerateBtn={approvedCount > 0}
        />
      )}

      {/* Split-pane scripts viewer */}
      {showScripts && (
        <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6">
          {/* LEFT: filter + script list */}
          <div className="space-y-3">
            {gen.ad_type === 'both' && (
              <div className="flex gap-1 p-1 bg-gray-900/40 border border-gray-800 rounded-lg">
                {([
                  { value: 'all'   as const, label: `All (${scripts.length})` },
                  { value: 'video' as const, label: `Video (${videoCount})` },
                  { value: 'image' as const, label: `Image (${imageCount})` },
                ]).map((tab) => (
                  <button
                    key={tab.value}
                    onClick={() => { setFilter(tab.value); setSelectedId(null); }}
                    className={`flex-1 text-xs font-medium py-1.5 rounded transition-colors ${
                      filter === tab.value
                        ? 'bg-gray-800 text-white shadow-sm'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2 lg:max-h-[calc(100vh-220px)] lg:overflow-y-auto pr-1">
              {filteredScripts.map((s) => {
                const isActive = activeScript?.id === s.id;
                return (
                  <button
                    key={s.id}
                    onClick={() => setSelectedId(s.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-all ${
                      isActive
                        ? 'border-fuchsia-500/50 bg-fuchsia-500/5 ring-1 ring-fuchsia-500/20'
                        : 'border-gray-800 hover:border-gray-700 hover:bg-gray-900/40'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {s.ad_type === 'video' ? (
                        <Video size={14} className="text-emerald-400 mt-0.5 flex-shrink-0" />
                      ) : (
                        <ImageIcon size={14} className="text-amber-400 mt-0.5 flex-shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white truncate">{s.title}</p>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                          <CategoryChip cat={s.category} />
                          <span className="text-[10px] text-gray-500">{s.word_count}w</span>
                          {s.est_duration_sec ? (
                            <span className="text-[10px] text-gray-500 flex items-center gap-0.5">
                              <Clock size={10} />{Math.round(s.est_duration_sec)}s
                            </span>
                          ) : null}
                        </div>
                      </div>
                      {s.ad_type === 'image' && s.image_url && (
                        <img src={s.image_url} alt="" className="size-10 rounded object-cover flex-shrink-0 border border-gray-700" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* RIGHT: active script detail */}
          <div className="min-w-0">
            {activeScript ? (
              <ScriptDetail
                script={activeScript}
                concept={activeConcept}
                onCopy={copyField}
                copiedField={copiedField}
              />
            ) : (
              <div className="text-center py-16 text-gray-500 bg-gray-900/40 border border-gray-800 rounded-xl">
                <FileText size={32} className="mx-auto mb-3 opacity-50" />
                <p className="text-sm">Select a script from the list.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* No concepts + no scripts (fresh ideating, or error) */}
      {!showConceptReview && !showScripts && gen.status !== 'ideating' && gen.status !== 'generating' && (
        <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-8 text-center text-gray-500">
          {gen.status === 'error'
            ? <span className="text-red-400">⚠ {gen.error ?? 'Generation failed'}</span>
            : 'No content yet.'}
        </div>
      )}
    </div>
  );
}

/* ── Concept review section (only shown pre-script) ─────────────────── */
function ConceptReviewSection({
  concepts, approvedCount, scriptBusy, onToggle, onSelectAll, onDeselectAll, onGenerate, showGenerateBtn,
}: {
  concepts: Concept[];
  approvedCount: number;
  scriptBusy: boolean;
  onToggle: (c: Concept) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onGenerate: () => void;
  showGenerateBtn: boolean;
}) {
  return (
    <section className="mb-8">
      <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
        <h2 className="text-sm font-bold uppercase tracking-wider text-gray-400">
          Concepts ({concepts.length}) · {approvedCount} approved
        </h2>
        <div className="flex items-center gap-2">
          <button
            onClick={onSelectAll}
            className="inline-flex items-center gap-1 text-xs font-medium text-gray-400 hover:text-emerald-300 px-3 py-1.5 border border-gray-700 hover:border-emerald-500/40 rounded-lg"
          >
            <Check size={12} /> Select all
          </button>
          <button
            onClick={onDeselectAll}
            className="inline-flex items-center gap-1 text-xs font-medium text-gray-400 hover:text-red-300 px-3 py-1.5 border border-gray-700 hover:border-red-500/40 rounded-lg"
          >
            <X size={12} /> Deselect all
          </button>
          {showGenerateBtn && (
            <button
              onClick={onGenerate}
              disabled={scriptBusy}
              className="inline-flex items-center gap-2 bg-fuchsia-600 hover:bg-fuchsia-500 disabled:bg-gray-700 text-white text-sm font-semibold px-4 py-2 rounded-lg"
            >
              {scriptBusy
                ? <><Loader2 size={14} className="animate-spin" /> Generating…</>
                : <><Sparkles size={14} /> Generate scripts ({approvedCount})</>}
            </button>
          )}
        </div>
      </div>
      <div className="space-y-2">
        {concepts.map((c) => (
          <button
            key={c.id}
            onClick={() => onToggle(c)}
            className={`w-full text-left bg-gray-900/40 border rounded-lg p-4 transition-colors ${
              c.approved ? 'border-emerald-500/40 hover:border-emerald-400' : 'border-gray-800 hover:border-gray-700'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className={`flex-shrink-0 size-7 rounded border-2 flex items-center justify-center ${
                c.approved ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-600 text-gray-600'
              }`}>
                {c.approved ? <Check size={14} /> : <X size={14} className="opacity-40" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-white">{c.title}</span>
                  <CategoryChip cat={c.category} />
                  <span className="text-[10px] uppercase tracking-wider text-gray-500">{c.ad_type}</span>
                </div>
                <div className="mt-2 text-sm text-gray-200">
                  <span className="text-gray-500 text-xs uppercase tracking-wider">Hook:</span> {c.hook}
                </div>
                <div className="mt-1 text-xs text-gray-400">
                  <span className="text-gray-500 uppercase tracking-wider">Angle:</span> {c.angle}
                </div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

/* ── Active script detail card ──────────────────────────────────────── */
function ScriptDetail({
  script, concept, onCopy, copiedField,
}: {
  script: Script;
  concept: Concept | undefined;
  onCopy: (key: string, text: string) => void;
  copiedField: string | null;
}) {
  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5 space-y-4">
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            {script.ad_type === 'video'
              ? <Video size={14} className="text-emerald-400" />
              : <ImageIcon size={14} className="text-amber-400" />}
            <CategoryChip cat={script.category} />
            {script.image_format && <ImageFormatChip format={script.image_format} />}
            <span className="text-[10px] uppercase tracking-wider text-gray-500">{script.ad_type}</span>
            <span className="text-[10px] text-gray-500">{script.word_count} words</span>
            {script.est_duration_sec ? (
              <span className="text-[10px] text-gray-500 flex items-center gap-0.5">
                <Clock size={10} />~{Math.round(script.est_duration_sec)}s
              </span>
            ) : null}
          </div>
          <h2 className="text-lg font-semibold text-white truncate">{script.title}</h2>
        </div>
      </div>

      {concept && (
        <div className="bg-gray-950/40 border border-gray-800 rounded-lg p-3">
          <div className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold mb-1">Original concept</div>
          <div className="text-sm text-white">{concept.hook}</div>
          <div className="text-xs text-gray-400 italic mt-1">{concept.angle}</div>
        </div>
      )}

      {script.ad_type === 'image' && (
        <div className="space-y-3">
          {script.image_url ? (
            <a href={script.image_url} target="_blank" rel="noopener noreferrer" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={script.image_url} alt={script.title}
                   className="rounded-lg border border-gray-700 max-w-md mx-auto bg-black/20" />
            </a>
          ) : (
            <div className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded p-3">
              Image not generated. Set <code className="bg-amber-900/30 px-1 rounded">OPENAI_API_KEY</code> in Vercel and re-run scripts.
            </div>
          )}
          <DetailField label="Headline (above image)"
                       value={script.headline ?? ''}
                       copyKey="headline" onCopy={onCopy} copied={copiedField === 'headline'} />
          <DetailField label="On-image text"
                       value={script.image_text ?? ''}
                       copyKey="image_text" onCopy={onCopy} copied={copiedField === 'image_text'} />
          <DetailField label="Visual direction"
                       value={script.visual_direction ?? ''}
                       small
                       copyKey="visual_direction" onCopy={onCopy} copied={copiedField === 'visual_direction'} />
        </div>
      )}

      <DetailField
        label={script.ad_type === 'video' ? 'Script' : 'Facebook primary copy'}
        value={script.content}
        copyKey="content"
        onCopy={onCopy}
        copied={copiedField === 'content'}
      />

      <PromptInspector
        prompt={script.system_prompt}
        copyKey="system_prompt"
        onCopy={onCopy}
        copied={copiedField === 'system_prompt'}
      />
    </div>
  );
}

/* ── Auditor: shows the exact user-message string Claude received for this
   script, including the KB context block. Collapsed by default so it
   doesn't dominate the detail view; expanded on click. Lets the team
   verify which KB entries actually got injected per generation. */
function PromptInspector({
  prompt, copyKey, onCopy, copied,
}: {
  prompt: string | null;
  copyKey: string;
  onCopy: (k: string, v: string) => void;
  copied: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (!prompt) {
    return (
      <div className="bg-gray-950/40 border border-gray-800 rounded-lg p-3">
        <div className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold flex items-center gap-1.5">
          <BookOpen size={11} /> Prompt sent to Claude
        </div>
        <div className="text-[11px] text-gray-500 mt-1.5 italic">
          Not captured — this script ran before the prompt-audit feature shipped.
          Re-run generation to populate.
        </div>
      </div>
    );
  }

  // Count how many `## ` headed KB blocks appear in the prompt so we can
  // surface a quick stat without forcing the user to expand the panel.
  const kbBlockCount = (prompt.match(/(^|\n)## /g) ?? []).length;

  return (
    <div className="bg-gray-950/40 border border-gray-800 rounded-lg p-3">
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-gray-400 hover:text-white font-semibold"
        >
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <BookOpen size={11} /> Prompt sent to Claude
          <span className="text-gray-500 normal-case tracking-normal font-normal">
            · {prompt.length.toLocaleString()} chars · {kbBlockCount} KB blocks
          </span>
        </button>
        {open && (
          <button
            onClick={() => onCopy(copyKey, prompt)}
            className="text-[11px] text-gray-500 hover:text-white inline-flex items-center gap-1"
          >
            {copied ? <><Check size={11} /> Copied</> : <><Copy size={11} /> Copy</>}
          </button>
        )}
      </div>
      {open && (
        <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-gray-300 max-h-[60vh] overflow-auto bg-black/40 border border-gray-800 rounded p-3 leading-relaxed">
          {prompt}
        </pre>
      )}
    </div>
  );
}

/* ── Reusable bits ──────────────────────────────────────────────────── */
function DetailField({
  label, value, copyKey, onCopy, copied, small,
}: {
  label: string; value: string;
  copyKey: string; onCopy: (k: string, v: string) => void; copied: boolean;
  small?: boolean;
}) {
  return (
    <div className="bg-gray-950/40 border border-gray-800 rounded-lg p-3">
      <div className="flex items-center justify-between mb-1.5">
        <div className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">{label}</div>
        <button
          onClick={() => onCopy(copyKey, value)}
          className="text-[11px] text-gray-500 hover:text-white inline-flex items-center gap-1"
        >
          {copied ? <><Check size={11} /> Copied</> : <><Copy size={11} /> Copy</>}
        </button>
      </div>
      <pre className={`whitespace-pre-wrap font-sans ${small ? 'text-xs text-gray-400' : 'text-sm text-gray-200'}`}>{value}</pre>
    </div>
  );
}

function CategoryChip({ cat }: { cat: string }) {
  const tone =
    cat === 'A' ? 'bg-blue-500/15 text-blue-300 border-blue-500/30' :
    cat === 'B' ? 'bg-red-500/15 text-red-300 border-red-500/30' :
    cat === 'C' ? 'bg-purple-500/15 text-purple-300 border-purple-500/30' :
    cat === 'D' ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' :
    cat === 'E' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' :
    cat === 'F' ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' :
    cat === 'G' ? 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30' :
                  'bg-gray-500/15 text-gray-300 border-gray-500/30';
  return (
    <span className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${tone}`}>
      Cat {cat}
    </span>
  );
}

/** Tag showing which of the 4 proven image-ad archetypes this script
    used. Helps the operator A/B test format performance later. */
function ImageFormatChip({ format }: { format: string }) {
  const LABELS: Record<string, string> = {
    bold_poster:     'Bold Poster',
    document_mockup: 'Doc Mockup',
    social_mockup:   'Social Mockup',
    warning_notice:  'Warning Notice',
  };
  const label = LABELS[format] ?? format;
  return (
    <span className="inline-flex items-center text-[10px] font-medium px-1.5 py-0.5 rounded border border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-300">
      {label}
    </span>
  );
}
