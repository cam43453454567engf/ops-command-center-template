'use client';

import { useEffect, useState } from 'react';

// ─── Formatters ────────────────────────────────────────────────────────

export const usd = (n: number) =>
  n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  });

export const usdK = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  if (abs >= 10_000) return `$${Math.round(n / 1000)}k`;
  return usd(n);
};

export const num = (n: number) => Math.round(n).toLocaleString('en-US');

export type Period = 1 | 3 | 5;

export const periodLabel = (p: Period) => (p === 1 ? '1-Year' : `${p}-Year`);

// ─── URL state hook ────────────────────────────────────────────────────

import { useRouter, useSearchParams, usePathname } from 'next/navigation';

export function useUrlState<T extends Record<string, number | string>>(
  defaults: T,
  keyMap: Record<keyof T, string>,
): [T, (next: Partial<T>) => void] {
  const router = useRouter();
  const sp = useSearchParams();
  const pathname = usePathname();

  const [state, setState] = useState<T>(() => {
    const next = { ...defaults };
    (Object.keys(keyMap) as (keyof T)[]).forEach((field) => {
      const v = sp.get(keyMap[field]);
      if (v === null) return;
      if (typeof defaults[field] === 'number') {
        const n = Number(v);
        if (Number.isFinite(n)) (next as Record<string, number | string>)[field as string] = n;
      } else {
        (next as Record<string, number | string>)[field as string] = v;
      }
    });
    return next;
  });

  useEffect(() => {
    const id = setTimeout(() => {
      const params = new URLSearchParams();
      (Object.keys(keyMap) as (keyof T)[]).forEach((field) => {
        const v = state[field];
        if (typeof v === 'string') {
          if (v.trim().length > 0) params.set(keyMap[field], v);
        } else if (v !== defaults[field]) {
          params.set(keyMap[field], String(v));
        }
      });
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }, 250);
    return () => clearTimeout(id);
  }, [state, router, pathname, keyMap, defaults]);

  const set = (next: Partial<T>) => setState((prev) => ({ ...prev, ...next }));

  return [state, set];
}

// ─── Components ────────────────────────────────────────────────────────

type Tint = 'amber' | 'green' | 'sky';

const TINT_STYLES: Record<
  Tint,
  {
    eyebrow: string;
    revealText: string;
    revealGlow: string;
    accentBar: string;
    statValue: string;
    sliderAccent: string;
    cardRing: string;
    ctaBg: string;
    ctaBgHover: string;
  }
> = {
  amber: {
    eyebrow: 'text-amber-300',
    revealText:
      'bg-gradient-to-br from-amber-200 via-amber-300 to-amber-500 bg-clip-text text-transparent',
    revealGlow:
      'shadow-[0_0_120px_-20px_rgba(251,191,36,0.45),inset_0_1px_0_rgba(251,191,36,0.12)]',
    accentBar: 'bg-amber-400',
    statValue: 'text-amber-300',
    sliderAccent: 'accent-amber-400',
    cardRing: 'shadow-[0_0_0_1px_rgba(251,191,36,0.10)]',
    ctaBg: 'bg-amber-400',
    ctaBgHover: 'hover:bg-amber-300',
  },
  green: {
    eyebrow: 'text-emerald-300',
    revealText:
      'bg-gradient-to-br from-emerald-200 via-emerald-300 to-emerald-500 bg-clip-text text-transparent',
    revealGlow:
      'shadow-[0_0_120px_-20px_rgba(34,197,94,0.45),inset_0_1px_0_rgba(34,197,94,0.12)]',
    accentBar: 'bg-emerald-400',
    statValue: 'text-emerald-300',
    sliderAccent: 'accent-emerald-400',
    cardRing: 'shadow-[0_0_0_1px_rgba(34,197,94,0.10)]',
    ctaBg: 'bg-emerald-400',
    ctaBgHover: 'hover:bg-emerald-300',
  },
  sky: {
    eyebrow: 'text-sky-300',
    revealText:
      'bg-gradient-to-br from-sky-200 via-sky-300 to-sky-500 bg-clip-text text-transparent',
    revealGlow:
      'shadow-[0_0_120px_-20px_rgba(56,189,248,0.45),inset_0_1px_0_rgba(56,189,248,0.12)]',
    accentBar: 'bg-sky-400',
    statValue: 'text-sky-300',
    sliderAccent: 'accent-sky-400',
    cardRing: 'shadow-[0_0_0_1px_rgba(56,189,248,0.10)]',
    ctaBg: 'bg-sky-400',
    ctaBgHover: 'hover:bg-sky-300',
  },
};

export function PageShell({
  eyebrow,
  title,
  subtitle,
  tint,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  tint: Tint;
  children: React.ReactNode;
}) {
  const s = TINT_STYLES[tint];
  return (
    <div className="min-h-screen bg-[#0a0c0f] text-gray-100 font-sans">
      <div className="mx-auto max-w-7xl px-6 py-10 sm:py-14">
        {/* Top nav */}
        <div className="mb-10 flex items-center justify-between">
          <a
            href="/pitch-calculator"
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.16em] text-gray-500 hover:text-gray-300"
          >
            ← Back to calculators
          </a>
          <div className="text-[10px] uppercase tracking-[0.22em] text-gray-600">
            Pro Plan · Pitch Tool
          </div>
        </div>

        {/* Title */}
        <div className="mb-10">
          <div className={`flex items-center gap-3`}>
            <span className={`inline-block h-2 w-2 rounded-full ${s.accentBar}`} />
            <span
              className={`text-xs uppercase tracking-[0.22em] font-semibold ${s.eyebrow}`}
            >
              {eyebrow}
            </span>
          </div>
          <h1 className="mt-3 text-3xl sm:text-4xl font-semibold tracking-tight text-white">
            {title}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-gray-400">{subtitle}</p>
        </div>

        {children}

        <p className="mt-10 text-center text-[11px] uppercase tracking-[0.16em] text-gray-700">
          Pro Plan · ROI Pitch Tool
        </p>
      </div>
    </div>
  );
}

export function PeriodToggle({
  value,
  onChange,
  tint = 'amber',
}: {
  value: Period;
  onChange: (v: Period) => void;
  tint?: Tint;
}) {
  const s = TINT_STYLES[tint];
  return (
    <div className="inline-flex items-center rounded-lg border border-white/8 bg-[#11141a] p-1">
      {[1, 3, 5].map((p) => {
        const active = value === (p as Period);
        return (
          <button
            key={p}
            onClick={() => onChange(p as Period)}
            className={[
              'rounded-md px-4 py-1.5 text-sm font-medium tabular-nums transition',
              active ? `${s.ctaBg} text-[#0b0d10] shadow-sm` : 'text-gray-400 hover:text-gray-200',
            ].join(' ')}
          >
            {p}-year
          </button>
        );
      })}
    </div>
  );
}

export function HeroReveal({
  label,
  primary,
  secondary,
  tint,
}: {
  label: string;
  primary: string;
  secondary?: string;
  tint: Tint;
}) {
  const s = TINT_STYLES[tint];
  return (
    <div
      className={`relative overflow-hidden rounded-3xl border border-white/8 bg-[#0e1115] px-8 py-12 sm:px-14 sm:py-16 ${s.revealGlow}`}
    >
      <div
        className={`pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 h-72 w-[120%] rounded-full opacity-30 blur-3xl ${s.accentBar}`}
      />
      <div className="relative">
        <div className={`text-xs uppercase tracking-[0.22em] font-semibold ${s.eyebrow}`}>
          {label}
        </div>
        <div
          className={`mt-4 text-[64px] sm:text-[96px] lg:text-[120px] leading-[0.95] font-semibold tracking-tighter tabular-nums ${s.revealText}`}
        >
          {primary}
        </div>
        {secondary && (
          <div className="mt-4 max-w-3xl text-base sm:text-lg text-gray-300">{secondary}</div>
        )}
      </div>
    </div>
  );
}

export function StatTile({
  label,
  value,
  hint,
  tint,
}: {
  label: string;
  value: string;
  hint?: string;
  tint: Tint;
}) {
  const s = TINT_STYLES[tint];
  return (
    <div className={`rounded-2xl border border-white/6 bg-[#11141a] p-5 ${s.cardRing}`}>
      <div className="text-[10px] uppercase tracking-[0.18em] text-gray-500">{label}</div>
      <div className={`mt-2 text-2xl sm:text-3xl font-semibold tabular-nums ${s.statValue}`}>
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-gray-500">{hint}</div>}
    </div>
  );
}

export function Field({
  label,
  value,
  onChange,
  min,
  max,
  step,
  prefix,
  suffix,
  tint = 'amber',
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  prefix?: string;
  suffix?: string;
  tint?: Tint;
}) {
  const s = TINT_STYLES[tint];
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const commit = (raw: string) => {
    if (raw === '' || raw === '-') {
      onChange(min);
      return;
    }
    const n = Number(raw.replace(/[^0-9.\-]/g, ''));
    if (!Number.isFinite(n)) return;
    onChange(Math.min(max, Math.max(min, n)));
  };

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label className="text-xs font-medium uppercase tracking-wider text-gray-400">
          {label}
        </label>
        <div className="flex items-center gap-1 rounded-md border border-white/8 bg-[#0a0c0f] px-2 py-1.5">
          {prefix && <span className="text-xs text-gray-500">{prefix}</span>}
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            inputMode="numeric"
            className="w-24 bg-transparent text-right text-base font-semibold tabular-nums text-white outline-none"
          />
          {suffix && <span className="text-xs text-gray-500">{suffix}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`mt-3 w-full ${s.sliderAccent}`}
      />
      <div className="mt-1 flex justify-between text-[10px] text-gray-600 tabular-nums">
        <span>
          {prefix}
          {min.toLocaleString()}
          {suffix}
        </span>
        <span>
          {prefix}
          {max.toLocaleString()}
          {suffix}
        </span>
      </div>
    </div>
  );
}

export function ShareBar({ note }: { note?: string }) {
  const [copied, setCopied] = useState(false);
  const onCopy = async () => {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };
  return (
    <div className="mt-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/6 bg-[#0e1115] px-5 py-4">
      <div className="text-sm text-gray-400">
        {note ??
          "Numbers are baked into the URL — paste it into the prospect's follow-up to anchor the math after the call."}
      </div>
      <button
        onClick={onCopy}
        className="rounded-md bg-white px-4 py-2 text-xs font-semibold text-[#0b0d10] hover:bg-gray-200"
      >
        {copied ? 'Copied!' : 'Copy share link'}
      </button>
    </div>
  );
}

export function Section({
  eyebrow,
  title,
  children,
  tint,
}: {
  eyebrow?: string;
  title?: string;
  children: React.ReactNode;
  tint?: Tint;
}) {
  const s = tint ? TINT_STYLES[tint] : null;
  return (
    <section className="mt-10">
      {(eyebrow || title) && (
        <div className="mb-5">
          {eyebrow && (
            <div
              className={`text-[10px] uppercase tracking-[0.22em] font-semibold ${
                s?.eyebrow ?? 'text-gray-500'
              }`}
            >
              {eyebrow}
            </div>
          )}
          {title && (
            <h2 className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-white">
              {title}
            </h2>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

export function Recovery({
  reductionPct,
  onReductionChange,
  recoveryLabel,
  recoveryValue,
  recoverySubline,
  tint,
}: {
  reductionPct: number;
  onReductionChange: (v: number) => void;
  recoveryLabel: string;
  recoveryValue: string;
  recoverySubline: string;
  tint: Tint;
}) {
  const s = TINT_STYLES[tint];
  return (
    <div
      className={`relative overflow-hidden rounded-3xl border border-white/8 bg-gradient-to-br from-[#0f1216] to-[#11141a] p-8 sm:p-10 ${s.revealGlow}`}
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div>
          <div className={`text-xs uppercase tracking-[0.22em] font-semibold ${s.eyebrow}`}>
            The AI Recovery Scenario
          </div>
          <h3 className="mt-2 text-2xl font-semibold text-white">
            If AI handled {reductionPct}% of this&hellip;
          </h3>
          <p className="mt-3 text-sm text-gray-400">
            Drag the slider as you walk the prospect through it. Even at a conservative
            reduction, the recovered capital and capacity compound fast.
          </p>
          <div className="mt-6">
            <div className="flex items-baseline justify-between">
              <span className="text-xs uppercase tracking-wider text-gray-500">% handled by AI</span>
              <span className={`text-2xl font-semibold tabular-nums ${s.statValue}`}>
                {reductionPct}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={reductionPct}
              onChange={(e) => onReductionChange(Number(e.target.value))}
              className={`mt-3 w-full ${s.sliderAccent}`}
            />
          </div>
        </div>
        <div className="rounded-2xl border border-white/6 bg-[#0a0c0f] p-6 sm:p-8">
          <div className="text-[10px] uppercase tracking-[0.18em] text-gray-500">
            {recoveryLabel}
          </div>
          <div
            className={`mt-3 text-5xl sm:text-6xl font-semibold tracking-tight tabular-nums ${s.revealText}`}
          >
            {recoveryValue}
          </div>
          <div className="mt-3 text-sm text-gray-400">{recoverySubline}</div>
        </div>
      </div>
    </div>
  );
}
