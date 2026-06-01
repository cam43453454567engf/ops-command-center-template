'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sparkles, ArrowLeft, ArrowRight, Loader2, ChevronDown, Check, X, Video,
  Image as ImageIcon, Zap, Upload, Trash2, Mail, Clapperboard, ThumbsUp, Target,
} from 'lucide-react';
import { useMarketingToken } from '@/hooks/useMarketingToken';
import type { Concept, Generation, AssetType } from '@/lib/ad-factory/types';

const ASSET_TYPES = [
  { value: 'video_ad'            as const, label: 'Video Ads',          desc: '60-180s Meta ad scripts',                Icon: Video },
  { value: 'image_ad'            as const, label: 'Image Ads',          desc: 'Copy + AI-rendered visuals',             Icon: ImageIcon },
  { value: 'email_batch'         as const, label: 'Email Batch',        desc: 'Subject + preview + body + CTA',         Icon: Mail },
  { value: 'vsl'                 as const, label: 'VSL',                desc: 'Long-form video sales letters',          Icon: Clapperboard },
  { value: 'thank_you_video'     as const, label: 'Thank-You Video',    desc: '45-90s post-conversion video',           Icon: ThumbsUp },
  { value: 'retargeting_content' as const, label: 'Retargeting',        desc: 'Warm-audience ads (30-60s)',             Icon: Target },
] satisfies ReadonlyArray<{ value: AssetType; label: string; desc: string; Icon: typeof Video }>;

/** Map legacy / shorthand `?type=…` query values to the canonical
    AssetType. Keeps the dashboard's Quick Actions backwards compatible. */
function resolveQueryAssetType(t: string | null): AssetType {
  if (!t) return 'video_ad';
  if (t === 'video' || t === 'both') return 'video_ad';
  if (t === 'image') return 'image_ad';
  if ((ASSET_TYPES as ReadonlyArray<{ value: string }>).some((a) => a.value === t)) return t as AssetType;
  return 'video_ad';
}

const QUANTITIES = [3, 5, 6, 8, 10, 15];

// Email-type options for the Email Batch asset. These replace the
// category-focus dropdown when assetType === 'email_batch'. Sent over the
// wire in the same `category` field so the backend schema doesn't fork —
// the emailBatch builder reads it and tailors the prompt.
const EMAIL_TYPES = [
  { value: 'daily',         label: 'Daily emails',           desc: 'Short, consistent value drops sent regularly to the list' },
  { value: 'case_study',    label: 'Case study email',       desc: 'Specific client story → result → CTA. Proof-heavy.' },
  { value: 'value',         label: 'Value email',            desc: 'Pure education + insight, no hard pitch. Builds trust.' },
  { value: 'promo',         label: 'Promo email',            desc: 'Direct sales push with offer, urgency, CTA.' },
  { value: 'welcome',       label: 'Welcome series',         desc: 'New-subscriber onboarding sequence. Origin + offer + nurture.' },
  { value: 'reengagement',  label: 'Re-engagement',          desc: 'Win-back cold/inactive subscribers. Pattern-interrupt opener.' },
  { value: 'launch',        label: 'Launch sequence',        desc: 'Pre-launch → launch → cart-close. Tension + urgency arc.' },
];

const CATEGORIES = [
  { value: 'mixed', label: 'Mixed (Andromeda-optimized)',     desc: 'Spreads across categories A–F. Excludes Cat G — pick G explicitly if you want Higgsfield multi-hook.' },
  { value: 'A',     label: 'Category A — Clean Direct',        desc: 'Qualifier-led, offer-heavy, product-aware audience' },
  { value: 'B',     label: 'Category B — Polarizing Hook',     desc: 'Scroll-stopping, cold audience, controversial throughout' },
  { value: 'C',     label: 'Category C — Quote-Woven',         desc: 'ICP language woven into the body, warm audiences' },
  { value: 'D',     label: 'Category D — Storytelling',        desc: 'Story-led, proof-heavy, math/analogy openers' },
  { value: 'E',     label: 'Category E — In-Feed VSL',         desc: 'Long-form 3-5 min mini-VSLs (~450-750 words)' },
  { value: 'F',     label: 'Category F — Screen Recording',    desc: 'Cam screen-recording showing AI agents in action' },
  { value: 'G',     label: 'Category G — Higgsfield Multi-Hook', desc: '1 reusable body + 5 swappable hooks for AI image-gen tooling' },
];

type Step = 'configure' | 'ideating' | 'review' | 'generating' | 'done';
const STEP_ORDER: Step[] = ['configure', 'ideating', 'review', 'generating', 'done'];
const STEP_LABELS: Record<Step, string> = {
  configure:  'Configure',
  ideating:   'Ideate',
  review:     'Review',
  generating: 'Generate',
  done:       'Done',
};

export default function GeneratePage() {
  const router = useRouter();
  const params = useSearchParams();
  const { apiUrl, pageHref } = useMarketingToken();

  // Wizard state
  const [step, setStep] = useState<Step>('configure');
  const [genId, setGenId] = useState<string | null>(null);

  // Form state — `?type=…` pre-fills the Asset Type cards from the
  // dashboard's Quick Actions panel. Accepts both new AssetType values
  // and legacy 'video' | 'image' | 'both' shorthands.
  const initialType = resolveQueryAssetType(params?.get('type') ?? null);
  const [name, setName]               = useState('');
  const [assetType, setAssetType]     = useState<AssetType>(initialType);
  const [quantity, setQuantity]       = useState(6);
  const [category, setCategory]       = useState('mixed');
  const [notes, setNotes]             = useState('');
  const [error, setError]             = useState<string | null>(null);

  // Image-ad reference uploads — only meaningful when assetType is image_ad.
  // The operator drops PNG/JPG/WebP files; they upload to Supabase Storage
  // and the URLs get attached to the generation row so the script-gen step
  // passes them to Claude as vision blocks.
  const [referenceUrls, setReferenceUrls] = useState<string[]>([]);
  const [referenceUploading, setReferenceUploading] = useState(false);
  const [referenceError, setReferenceError] = useState<string | null>(null);

  // Live data while generation is in flight
  const [concepts, setConcepts]   = useState<Concept[]>([]);
  const [generation, setGen]      = useState<Generation | null>(null);

  /* ── Configure → Ideate ───────────────────────────────────────────── */
  const handleIdeate = useCallback(async () => {
    setError(null);
    try {
      // VSL + Thank-You are single-asset generators — hard-lock to 1 so a
      // stale `quantity` carried over from a prior Image Ad run doesn't
      // spawn 6 VSLs.
      const noConceptPhase = assetType === 'vsl' || assetType === 'thank_you_video';
      const effectiveQty = noConceptPhase ? 1 : quantity;
      // category sanity — for VSL/Thank-You, send 'A' as a default (the
      // synthetic concept needs a category column populated). For email
      // batch, the value is one of EMAIL_TYPES instead of A–G.
      const effectiveCategory = noConceptPhase ? 'A' : category;

      const createRes = await fetch(apiUrl('/api/marketing/generations'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim() || `Run ${new Date().toLocaleDateString('en-US')}`,
          asset_type: assetType,
          quantity: effectiveQty,
          category: effectiveCategory,
          notes: notes.trim() || undefined,
          reference_image_urls: assetType === 'image_ad' && referenceUrls.length > 0
            ? referenceUrls
            : undefined,
        }),
      });
      if (!createRes.ok) throw new Error((await createRes.json())?.error ?? 'Failed to create generation');
      const { id } = await createRes.json();
      setGenId(id);
      setStep('ideating');
      // Fire-and-forget — we'll poll for status
      fetch(apiUrl(`/api/marketing/generations/${id}/generate-concepts`), { method: 'POST' })
        .catch((e) => console.error('[generate] concept POST failed:', e));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unknown error');
    }
  }, [name, assetType, quantity, category, notes, apiUrl, referenceUrls]);

  /** Upload one or more reference image ads. Multipart upload to
      /api/marketing/references/upload, then we append the returned
      public URLs to local state — they get attached to the generation
      row when the operator hits "Start ideation". */
  const uploadReferences = useCallback(async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setReferenceError(null);
    setReferenceUploading(true);
    try {
      const form = new FormData();
      for (const f of arr) form.append('files', f);
      const res = await fetch(apiUrl('/api/marketing/references/upload'), {
        method: 'POST',
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      const urls: string[] = Array.isArray(data.urls) ? data.urls : [];
      const errs = (Array.isArray(data.results) ? data.results : []).filter((r: { ok: boolean }) => !r.ok);
      if (urls.length > 0) {
        setReferenceUrls((prev) => [...prev, ...urls].slice(0, 10));
      }
      if (errs.length > 0) {
        setReferenceError(`${errs.length} file${errs.length === 1 ? '' : 's'} couldn’t be uploaded.`);
      }
    } catch (e) {
      setReferenceError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setReferenceUploading(false);
    }
  }, [apiUrl]);

  const removeReference = (url: string) => {
    setReferenceUrls((prev) => prev.filter((u) => u !== url));
  };

  /* ── Review → Generate Scripts ─────────────────────────────────────── */
  const handleGenerateScripts = useCallback(async () => {
    if (!genId) return;
    setError(null);
    setStep('generating');
    fetch(apiUrl(`/api/marketing/generations/${genId}/generate-scripts`), { method: 'POST' })
      .catch((e) => console.error('[generate] script POST failed:', e));
  }, [genId, apiUrl]);

  /* ── Polling: while a generation is in flight, refresh status + concepts ── */
  const pollerRef = useRef<NodeJS.Timeout | null>(null);
  useEffect(() => {
    if (!genId) return;
    const inFlight = step === 'ideating' || step === 'generating';
    if (!inFlight) {
      if (pollerRef.current) { clearInterval(pollerRef.current); pollerRef.current = null; }
      return;
    }
    const tick = async () => {
      try {
        const res = await fetch(apiUrl(`/api/marketing/generations/${genId}`), { cache: 'no-store' });
        if (!res.ok) return;
        const d = await res.json();
        setGen(d.generation as Generation);
        setConcepts((d.concepts ?? []) as Concept[]);
      } catch { /* swallow — next tick will retry */ }
    };
    tick(); // first tick immediately
    pollerRef.current = setInterval(tick, 4000);
    return () => { if (pollerRef.current) clearInterval(pollerRef.current); };
  }, [genId, step, apiUrl]);

  /* ── Step transitions driven by generation.status ──────────────────── */
  useEffect(() => {
    if (!generation) return;
    // VSL + Thank-You Video skip the concept-review step. When the
    // backend transitions them to 'reviewing' with a single synthetic
    // concept, fire script generation immediately and jump the wizard
    // straight from 'ideating' to 'generating'.
    const skipsReview =
      generation.asset_type === 'vsl' || generation.asset_type === 'thank_you_video';
    if (step === 'ideating' && generation.status === 'reviewing') {
      if (skipsReview) {
        setStep('generating');
        fetch(apiUrl(`/api/marketing/generations/${generation.id}/generate-scripts`), { method: 'POST' })
          .catch((e) => console.error('[generate] auto-script POST failed:', e));
      } else {
        setStep('review');
      }
    }
    if (step === 'ideating' && generation.status === 'error') {
      setStep('configure'); setError(generation.error ?? 'Concept generation failed');
    }
    if (step === 'generating' && generation.status === 'complete') {
      setStep('done');
      // Drop the user into the detail page when scripts are ready
      if (genId) router.push(pageHref(`/marketing/generation/${genId}`));
    }
    if (step === 'generating' && generation.status === 'error') {
      setStep('review'); setError(generation.error ?? 'Script generation failed');
    }
  }, [generation, step, genId, router, pageHref, apiUrl]);

  /* ── Concept toggling (during Review) ──────────────────────────────── */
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

  const approvedCount = concepts.filter((c) => c.approved).length;

  return (
    <div className="px-6 py-6 max-w-4xl mx-auto">
      <Link href={pageHref('/marketing')} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 mb-3">
        <ArrowLeft size={12} /> Asset Factory
      </Link>

      <h1 className="text-2xl font-bold text-white flex items-center gap-2">
        <Sparkles size={22} className="text-fuchsia-400" />
        {step === 'configure'  ? 'New Generation'
         : step === 'ideating'  ? 'Generating Concepts…'
         : step === 'review'    ? 'Review Concepts'
         : step === 'generating'? 'Generating Scripts…'
         : 'Generation Complete'}
      </h1>
      <p className="text-sm text-gray-400 mt-1 mb-6">
        {step === 'configure'
          ? 'Configure your ad generation parameters.'
          : step === 'ideating'
          ? 'AI is brainstorming unique ad concepts based on your knowledge base.'
          : step === 'review'
          ? 'Toggle off concepts you don\'t want. All are auto-selected.'
          : step === 'generating'
          ? 'Writing full scripts for each approved concept…'
          : 'Your ad scripts are ready!'}
      </p>

      {/* Stepper */}
      <Stepper step={step} />

      {error && (
        <div className="mt-4 mb-2 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
          ⚠ {error}
        </div>
      )}

      {step === 'configure' && (
        <ConfigureForm
          name={name} setName={setName}
          assetType={assetType} setAssetType={setAssetType}
          quantity={quantity} setQuantity={setQuantity}
          category={category} setCategory={setCategory}
          notes={notes} setNotes={setNotes}
          referenceUrls={referenceUrls}
          referenceUploading={referenceUploading}
          referenceError={referenceError}
          onUploadReferences={uploadReferences}
          onRemoveReference={removeReference}
          onSubmit={handleIdeate}
        />
      )}

      {step === 'ideating' && <IdeatingPanel quantity={quantity} />}

      {step === 'review' && (
        <ReviewPanel
          concepts={concepts}
          approvedCount={approvedCount}
          onToggle={toggleApproved}
          onSelectAll={() => setAllApproved(true)}
          onDeselectAll={() => setAllApproved(false)}
          onGenerate={handleGenerateScripts}
        />
      )}

      {step === 'generating' && <GeneratingPanel approvedCount={approvedCount} />}
    </div>
  );
}

/* ── Stepper ─────────────────────────────────────────────────────────── */
function Stepper({ step }: { step: Step }) {
  const currentIdx = STEP_ORDER.indexOf(step);
  return (
    <div className="flex items-center gap-2 mb-6">
      {STEP_ORDER.map((s, i) => {
        const done = i < currentIdx;
        const current = i === currentIdx;
        const tone = current ? 'border-fuchsia-500 bg-fuchsia-500/15 text-fuchsia-300'
                   : done    ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300'
                              : 'border-gray-700 bg-gray-900/40 text-gray-500';
        return (
          <div key={s} className="flex items-center gap-2 flex-1 min-w-0">
            <div className={`flex items-center gap-2 ${current ? 'text-fuchsia-300' : done ? 'text-emerald-300' : 'text-gray-500'}`}>
              <div className={`size-6 rounded-full flex items-center justify-center text-[11px] font-bold border ${tone}`}>
                {done ? <Check size={11} /> : i + 1}
              </div>
              <span className="text-xs font-medium hidden sm:inline truncate">{STEP_LABELS[s]}</span>
            </div>
            {i < STEP_ORDER.length - 1 && (
              <div className={`flex-1 h-px ${i < currentIdx ? 'bg-emerald-500/40' : 'bg-gray-800'}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ── Step 1: Configure form ─────────────────────────────────────────── */
function ConfigureForm({
  name, setName, assetType, setAssetType, quantity, setQuantity,
  category, setCategory, notes, setNotes,
  referenceUrls, referenceUploading, referenceError,
  onUploadReferences, onRemoveReference, onSubmit,
}: {
  name: string; setName: (v: string) => void;
  assetType: AssetType; setAssetType: (v: AssetType) => void;
  quantity: number; setQuantity: (v: number) => void;
  category: string; setCategory: (v: string) => void;
  notes: string; setNotes: (v: string) => void;
  referenceUrls: string[];
  referenceUploading: boolean;
  referenceError: string | null;
  onUploadReferences: (files: FileList | File[]) => void;
  onRemoveReference: (url: string) => void;
  onSubmit: () => void;
}) {
  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-6 space-y-5">
      <Field label="Generation name (optional)">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. May testing batch — plumbers"
          className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-fuchsia-500"
        />
      </Field>

      <Field label="Asset type">
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {ASSET_TYPES.map((t) => {
            const Icon = t.Icon;
            const active = assetType === t.value;
            return (
              <button
                key={t.value}
                type="button"
                onClick={() => setAssetType(t.value)}
                className={`p-3 rounded-lg border text-left transition-all ${
                  active
                    ? 'bg-fuchsia-500/10 border-fuchsia-500 ring-1 ring-fuchsia-500/30'
                    : 'bg-gray-900/40 border-gray-700 hover:border-gray-600'
                }`}
              >
                <Icon size={16} className={`${active ? 'text-fuchsia-400' : 'text-gray-500'} mb-1.5`} />
                <div className={`font-semibold text-sm ${active ? 'text-white' : 'text-gray-200'}`}>{t.label}</div>
                <div className="text-[11px] mt-0.5 text-gray-500">{t.desc}</div>
              </button>
            );
          })}
        </div>
      </Field>

      {/* Asset-type-conditional config row. Three shapes:
            • VSL + Thank-You Video — no concepts/category. The brief field
              alone drives generation. quantity hard-locked to 1.
            • Email Batch — "Number of emails" + "Email type" (daily / case
              study / value / etc.) instead of concepts + category.
            • Everything else (video_ad, image_ad, retargeting) — original
              concepts + category-focus shape.                              */}
      {assetType === 'vsl' || assetType === 'thank_you_video' ? (
        <div className="rounded-lg border border-fuchsia-500/20 bg-fuchsia-500/5 p-3 text-[12px] text-gray-300">
          {assetType === 'vsl' ? (
            <>📽️ <strong>VSL</strong> generates ONE long-form video sales letter direct from your brief — no concept review step. Use the <em>Additional notes</em> field below to give as much offer, audience, and proof context as possible.</>
          ) : (
            <>👍 <strong>Thank-You Video</strong> generates ONE 45-90s post-conversion script direct from your brief — no concept review step. Use the <em>Additional notes</em> field below to describe what they just bought and what you want them to do next.</>
          )}
        </div>
      ) : assetType === 'email_batch' ? (
        <div className="grid grid-cols-2 gap-4">
          <Field label="Number of emails">
            <CustomSelect
              value={String(quantity)}
              options={QUANTITIES.map((n) => ({ value: String(n), label: n === 6 ? '6 emails (recommended)' : `${n} emails` }))}
              onChange={(v) => setQuantity(Number(v))}
            />
            <div className="text-[11px] text-gray-500 mt-1.5">How many emails to draft in this batch.</div>
          </Field>
          <Field label="Email type">
            <CustomSelect
              value={EMAIL_TYPES.some((t) => t.value === category) ? category : 'daily'}
              options={EMAIL_TYPES.map((t) => ({ value: t.value, label: t.label, desc: t.desc }))}
              onChange={setCategory}
            />
          </Field>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <Field label="Number of concepts">
            <CustomSelect
              value={String(quantity)}
              options={QUANTITIES.map((n) => ({ value: String(n), label: n === 6 ? '6 concepts (recommended)' : `${n} concepts` }))}
              onChange={(v) => setQuantity(Number(v))}
            />
            <div className="text-[11px] text-gray-500 mt-1.5">More concepts = more diversity for Andromeda optimization.</div>
          </Field>
          <Field label="Category focus">
            <CustomSelect
              value={CATEGORIES.some((c) => c.value === category) ? category : 'mixed'}
              options={CATEGORIES.map((c) => ({ value: c.value, label: c.label, desc: c.desc }))}
              onChange={setCategory}
            />
          </Field>
        </div>
      )}

      {/* Reference image-ads — only meaningful when image_ad is the
          chosen asset type. The model receives these as vision blocks so it
          mimics their visual language. */}
      {assetType === 'image_ad' && (
        <ReferenceImageUpload
          urls={referenceUrls}
          uploading={referenceUploading}
          error={referenceError}
          onUpload={onUploadReferences}
          onRemove={onRemoveReference}
        />
      )}

      <Field label="Additional notes (optional)">
        <textarea
          value={notes}
          rows={3}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Any specific angles, pain points, or constraints you want the AI to focus on…"
          className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-fuchsia-500 resize-y"
        />
      </Field>

      <div className="flex justify-end pt-2">
        <button
          onClick={onSubmit}
          className="inline-flex items-center gap-2 bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-sm font-semibold px-5 py-2.5 rounded-lg"
        >
          <Sparkles size={14} /> Start ideation <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}

/* ── Step 2: Ideating (loading) ─────────────────────────────────────── */
function IdeatingPanel({ quantity }: { quantity: number }) {
  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-xl py-16 text-center">
      <div className="inline-flex items-center justify-center size-16 rounded-full bg-fuchsia-500/10 mb-6 ring-1 ring-fuchsia-500/30">
        <Loader2 size={28} className="text-fuchsia-400 animate-spin" />
      </div>
      <h3 className="text-lg font-semibold text-white mb-2">AI is brainstorming…</h3>
      <p className="text-sm text-gray-400 max-w-md mx-auto">
        Generating {quantity} diverse ad concepts using your knowledge base + Pat's V5 Ad Writer skill.
      </p>
      <div className="mt-6 flex items-center justify-center gap-3 text-[11px] text-gray-500">
        <span className="inline-flex items-center gap-1"><Zap size={11} /> Reading KB</span>
        <span>→</span>
        <span className="inline-flex items-center gap-1"><Sparkles size={11} /> Building angles</span>
        <span>→</span>
        <span className="inline-flex items-center gap-1"><Check size={11} /> Diversifying hooks</span>
      </div>
    </div>
  );
}

/* ── Step 3: Review concepts ────────────────────────────────────────── */
function ReviewPanel({
  concepts, approvedCount, onToggle, onSelectAll, onDeselectAll, onGenerate,
}: {
  concepts: Concept[];
  approvedCount: number;
  onToggle: (c: Concept) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onGenerate: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm text-gray-400">
          <span className="font-semibold text-white">{approvedCount}</span> of {concepts.length} concepts selected
        </p>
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
              <div
                className={`flex-shrink-0 size-7 rounded border-2 flex items-center justify-center ${
                  c.approved
                    ? 'bg-emerald-500 border-emerald-500 text-white'
                    : 'border-gray-600 text-gray-600'
                }`}
              >
                {c.approved ? <Check size={14} /> : <X size={14} className="opacity-40" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-white">{c.title}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300">
                    Cat {c.category}
                  </span>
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
        {concepts.length === 0 && (
          <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-8 text-center text-gray-500 text-sm">
            <Loader2 size={14} className="inline animate-spin mr-2" /> Loading concepts…
          </div>
        )}
      </div>

      <div className="flex justify-end pt-3">
        <button
          onClick={onGenerate}
          disabled={approvedCount === 0}
          className="inline-flex items-center gap-2 bg-fuchsia-600 hover:bg-fuchsia-500 disabled:bg-gray-700 disabled:cursor-not-allowed text-white text-sm font-semibold px-5 py-2.5 rounded-lg"
        >
          <Sparkles size={14} /> Generate {approvedCount} script{approvedCount === 1 ? '' : 's'} <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}

/* ── Step 4: Generating scripts ─────────────────────────────────────── */
function GeneratingPanel({ approvedCount }: { approvedCount: number }) {
  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-xl py-16 text-center">
      <div className="inline-flex items-center justify-center size-16 rounded-full bg-purple-500/10 mb-6 ring-1 ring-purple-500/30">
        <Loader2 size={28} className="text-purple-400 animate-spin" />
      </div>
      <h3 className="text-lg font-semibold text-white mb-2">Writing scripts…</h3>
      <p className="text-sm text-gray-400 max-w-md mx-auto">
        Generating {approvedCount} full ad{approvedCount === 1 ? '' : 's'} (and AI-rendered images for image concepts). This usually takes 60–120s.
      </p>
    </div>
  );
}

/* ── Helpers ────────────────────────────────────────────────────────── */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-xs text-gray-400 mb-1.5 font-medium">{label}</div>
      {children}
    </label>
  );
}

/** Themed dropdown — replaces native <select> which renders the OS UI. */
function CustomSelect({
  value, options, onChange,
}: {
  value: string;
  options: { value: string; label: string; desc?: string }[];
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [open]);
  const selected = options.find((o) => o.value === value);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full bg-gray-900/60 hover:bg-gray-900 border border-gray-700 hover:border-gray-600 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-fuchsia-500 flex items-center justify-between"
      >
        <span className="truncate">{selected?.label ?? '—'}</span>
        <ChevronDown size={14} className={`flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute top-full left-0 right-0 mt-1 z-50 bg-[#0d0f12] border border-gray-700 rounded-lg shadow-2xl py-1 max-h-[280px] overflow-y-auto">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => { onChange(o.value); setOpen(false); }}
              className={`w-full text-left px-3 py-2 text-sm hover:bg-gray-800/60 ${o.value === value ? 'text-fuchsia-300' : 'text-gray-200'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">{o.label}</span>
                {o.value === value && <Check size={14} className="text-fuchsia-400 flex-shrink-0" />}
              </div>
              {o.desc && <div className="text-[11px] text-gray-500 mt-0.5">{o.desc}</div>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Reference image upload (image-ad mimicry) ──────────────────────── */
function ReferenceImageUpload({
  urls, uploading, error, onUpload, onRemove,
}: {
  urls: string[];
  uploading: boolean;
  error: string | null;
  onUpload: (files: FileList | File[]) => void;
  onRemove: (url: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length > 0) onUpload(e.dataTransfer.files);
  };
  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); setDragging(true); };
  const onDragLeave = (e: React.DragEvent) => { e.preventDefault(); setDragging(false); };

  return (
    <div>
      <div className="text-xs text-gray-400 mb-1.5 font-medium flex items-center gap-2">
        <span>Reference image ads (optional)</span>
        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300">
          AI vision
        </span>
      </div>
      <div className="text-[11px] text-gray-500 mb-2">
        Drop image ads you want the AI to model. The script-gen step shows them to Claude as visual references so it mimics the layout, typography, and color logic for this batch.
      </div>

      {/* Drop zone */}
      <div
        onClick={() => inputRef.current?.click()}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        className={`border-2 border-dashed rounded-lg py-6 text-center cursor-pointer transition-all ${
          dragging
            ? 'border-fuchsia-500 bg-fuchsia-500/5'
            : 'border-gray-700 hover:border-fuchsia-500/40 hover:bg-fuchsia-500/[0.02]'
        }`}
      >
        <Upload size={20} className={`mx-auto mb-1 ${dragging ? 'text-fuchsia-400' : 'text-gray-500'}`} />
        <div className="text-sm text-gray-200">Drop image ads here, or click to browse</div>
        <div className="text-[10px] text-gray-500 mt-0.5">PNG, JPG, WebP · Up to 10 files · 10 MB each</div>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) onUpload(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {uploading && (
        <div className="mt-2 text-xs text-fuchsia-300 flex items-center gap-1.5">
          <Loader2 size={12} className="animate-spin" /> Uploading…
        </div>
      )}
      {error && (
        <div className="mt-2 text-xs text-red-300">⚠ {error}</div>
      )}

      {urls.length > 0 && (
        <div className="mt-3 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
          {urls.map((url) => (
            <div key={url} className="relative group rounded-lg overflow-hidden border border-gray-800 bg-gray-950/40 aspect-square">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onRemove(url); }}
                className="absolute top-1.5 right-1.5 rounded-md bg-black/60 hover:bg-red-600 text-white p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                title="Remove"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
