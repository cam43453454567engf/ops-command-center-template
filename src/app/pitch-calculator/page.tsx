import Link from 'next/link';

export const metadata = {
  title: 'ROI Pitch Calculators · Pro Plan',
  description:
    'Three focused calculators closers screen-share with prospects during the Quantitative Pain section. Each one quantifies a different angle of the financial impact.',
};

const CARDS = [
  {
    href: '/pitch-calculator/payroll',
    eyebrow: 'Calculator 01',
    title: 'Time & Payroll Cost',
    blurb:
      'How much your team currently bleeds doing a manual process — by the hour, by the year, by the 5-year horizon.',
    tint: 'amber' as const,
  },
  {
    href: '/pitch-calculator/conversion',
    eyebrow: 'Calculator 02',
    title: 'Conversion Rate Uplift',
    blurb:
      'Revenue (and profit) left on the table at the current close rate vs. what a small lift would actually unlock.',
    tint: 'green' as const,
  },
  {
    href: '/pitch-calculator/tasks',
    eyebrow: 'Calculator 03',
    title: 'Task Time Reduction',
    blurb:
      'Hours AI hands back every week, what those hours are worth in payroll, and what the team could redirect them to.',
    tint: 'sky' as const,
  },
];

const TINT_STYLES = {
  amber: {
    eyebrow: 'text-amber-300',
    border: 'hover:border-amber-400/40',
    glow:
      'hover:shadow-[0_30px_60px_-30px_rgba(251,191,36,0.35),0_0_0_1px_rgba(251,191,36,0.12)]',
    arrow: 'text-amber-300',
  },
  green: {
    eyebrow: 'text-emerald-300',
    border: 'hover:border-emerald-400/40',
    glow:
      'hover:shadow-[0_30px_60px_-30px_rgba(34,197,94,0.35),0_0_0_1px_rgba(34,197,94,0.12)]',
    arrow: 'text-emerald-300',
  },
  sky: {
    eyebrow: 'text-sky-300',
    border: 'hover:border-sky-400/40',
    glow:
      'hover:shadow-[0_30px_60px_-30px_rgba(56,189,248,0.35),0_0_0_1px_rgba(56,189,248,0.12)]',
    arrow: 'text-sky-300',
  },
};

export default function Page() {
  return (
    <div className="min-h-screen bg-[#0a0c0f] text-gray-100 font-sans">
      <div className="mx-auto max-w-7xl px-6 py-14 sm:py-20">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/8 bg-[#11141a] px-3 py-1 text-[10px] uppercase tracking-[0.22em] text-amber-300">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
            Pro Plan · Pitch Tool
          </div>
          <h1 className="mt-6 text-4xl sm:text-5xl font-semibold tracking-tight text-white">
            ROI Pitch Calculators
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-gray-400">
            Three screen-share-ready calculators for the Quantitative Pain section of the
            discovery script. Anchor the cost of inaction in real numbers — not vibes.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {CARDS.map((c) => {
            const s = TINT_STYLES[c.tint];
            return (
              <Link
                key={c.href}
                href={c.href}
                className={`group block rounded-2xl border border-white/8 bg-[#11141a] p-7 transition ${s.border} ${s.glow}`}
              >
                <div
                  className={`text-[10px] uppercase tracking-[0.22em] font-semibold ${s.eyebrow}`}
                >
                  {c.eyebrow}
                </div>
                <div className="mt-3 text-2xl font-semibold text-white">{c.title}</div>
                <p className="mt-4 text-sm leading-relaxed text-gray-400">{c.blurb}</p>
                <div
                  className={`mt-8 inline-flex items-center gap-1 text-xs font-medium uppercase tracking-[0.18em] ${s.arrow} transition group-hover:gap-2`}
                >
                  Open calculator
                  <span aria-hidden>→</span>
                </div>
              </Link>
            );
          })}
        </div>

        <div className="mt-16 rounded-xl border border-white/6 bg-[#0e1115] p-6">
          <div className="text-[10px] uppercase tracking-[0.22em] font-semibold text-gray-500">
            How to run it on a call
          </div>
          <ol className="mt-4 grid grid-cols-1 gap-4 text-sm text-gray-300 sm:grid-cols-3">
            <li className="flex gap-3">
              <span className="text-2xl font-semibold text-amber-300 tabular-nums">1</span>
              <span>
                During Quantitative Pain, ask the prospect their numbers and drop them into the
                relevant calculator live on screen.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="text-2xl font-semibold text-emerald-300 tabular-nums">2</span>
              <span>
                Anchor the reveal — the big number is the same number you&apos;ll re-use in the
                Cost of Inaction section.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="text-2xl font-semibold text-sky-300 tabular-nums">3</span>
              <span>
                Hit <em>Copy share link</em> and text it to the prospect after the call. The URL
                holds their numbers — the math doesn&apos;t reset.
              </span>
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
