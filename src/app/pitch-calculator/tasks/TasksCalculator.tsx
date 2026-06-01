'use client';

import { useMemo, useState } from 'react';
import {
  Field,
  HeroReveal,
  PageShell,
  PeriodToggle,
  Recovery,
  Section,
  ShareBar,
  StatTile,
  num,
  usd,
  usdK,
  useUrlState,
  type Period,
} from '../_shared';

const FULL_TIME_HOURS = 2000; // 40hr × 50wk

type State = {
  taskHoursPerWeek: number;
  reductionPct: number;
  hourlyRate: number;
  revenuePerHour: number;
};

const DEFAULTS: State = {
  taskHoursPerWeek: 10,
  reductionPct: 80,
  hourlyRate: 35,
  revenuePerHour: 250,
};

const KEY_MAP: Record<keyof State, string> = {
  taskHoursPerWeek: 'thw',
  reductionPct: 'red',
  hourlyRate: 'hr',
  revenuePerHour: 'rph',
};

export default function TasksCalculator() {
  const [state, set] = useUrlState<State>(DEFAULTS, KEY_MAP);
  const [period, setPeriod] = useState<Period>(1);

  const calcs = useMemo(() => {
    const annualTaskHours = state.taskHoursPerWeek * 50;
    const annualCurrentCost = annualTaskHours * state.hourlyRate;
    const hoursSavedYr = annualTaskHours * (state.reductionPct / 100);
    const hoursSavedPeriod = hoursSavedYr * period;
    const dollarsSavedPeriod = hoursSavedPeriod * state.hourlyRate;
    const weeksFreedYr = hoursSavedYr / 40;
    const fteEquivalent = hoursSavedYr / FULL_TIME_HOURS;
    const revenueRedirectPeriod = hoursSavedPeriod * state.revenuePerHour;
    return {
      annualTaskHours,
      annualCurrentCost,
      hoursSavedYr,
      hoursSavedPeriod,
      dollarsSavedPeriod,
      weeksFreedYr,
      fteEquivalent,
      revenueRedirectPeriod,
    };
  }, [state, period]);

  return (
    <PageShell
      tint="sky"
      eyebrow="Calculator 03 · Task Time Reduction"
      title="Hours AI hands back to the business"
      subtitle="Capacity is the asset they don't see. Show them the hours, the dollars, and what those hours unlock when they get pointed at growth instead of admin."
    >
      {/* Inputs */}
      <Section eyebrow="Their Numbers" title="The math, with their inputs" tint="sky">
        <div className="grid grid-cols-1 gap-6 rounded-2xl border border-white/6 bg-[#11141a] p-6 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Hours on task per week"
            value={state.taskHoursPerWeek}
            onChange={(v) => set({ taskHoursPerWeek: v })}
            min={1}
            max={80}
            step={1}
            suffix="hrs"
            tint="sky"
          />
          <Field
            label="% AI takes off their plate"
            value={state.reductionPct}
            onChange={(v) => set({ reductionPct: v })}
            min={0}
            max={100}
            step={5}
            suffix="%"
            tint="sky"
          />
          <Field
            label="Loaded hourly rate"
            value={state.hourlyRate}
            onChange={(v) => set({ hourlyRate: v })}
            min={10}
            max={300}
            step={5}
            prefix="$"
            suffix="/hr"
            tint="sky"
          />
          <Field
            label="Revenue/hr if redirected"
            value={state.revenuePerHour}
            onChange={(v) => set({ revenuePerHour: v })}
            min={0}
            max={5000}
            step={25}
            prefix="$"
            suffix="/hr"
            tint="sky"
          />
        </div>
      </Section>

      {/* Reveal */}
      <Section>
        <div className="mb-4 flex items-center justify-between">
          <div className="text-xs uppercase tracking-[0.18em] text-gray-500">
            The reveal · {period}-year view
          </div>
          <PeriodToggle value={period} onChange={setPeriod} tint="sky" />
        </div>
        <HeroReveal
          tint="sky"
          label={`${period}-year capacity recovered`}
          primary={`${num(calcs.hoursSavedPeriod)} hrs`}
          secondary={
            <>
              That&apos;s <strong className="text-white">{usd(calcs.dollarsSavedPeriod)}</strong>{' '}
              in payroll&nbsp;back —{' '}
              <strong className="text-white">
                {calcs.fteEquivalent.toFixed(2)} full-time employees
              </strong>{' '}
              worth of capacity every year, pointed at growth instead of busywork.
            </>
          }
        />
      </Section>

      {/* Stats */}
      <Section eyebrow="What That Capacity Means" title="Translation" tint="sky">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile
            tint="sky"
            label={`${period}-year payroll back`}
            value={usdK(calcs.dollarsSavedPeriod)}
            hint="Pure labor recovery"
          />
          <StatTile
            tint="sky"
            label="Hours saved / year"
            value={num(calcs.hoursSavedYr)}
            hint={`Of ${num(calcs.annualTaskHours)} currently spent`}
          />
          <StatTile
            tint="sky"
            label="Working weeks freed"
            value={`${calcs.weeksFreedYr.toFixed(1)} wks`}
            hint="40-hour weeks per year"
          />
          <StatTile
            tint="sky"
            label="FTE equivalent"
            value={calcs.fteEquivalent.toFixed(2)}
            hint="Headcount returned to the org"
          />
        </div>
      </Section>

      {/* Revenue redirect */}
      <Section
        eyebrow="The Real Multiplier"
        title="What if those hours went to revenue?"
        tint="sky"
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-white/6 bg-[#11141a] p-6 sm:p-8">
            <div className="text-[10px] uppercase tracking-[0.22em] text-gray-500">
              At their revenue-per-hour…
            </div>
            <div className="mt-3 text-5xl font-semibold tracking-tight tabular-nums bg-gradient-to-br from-sky-200 via-sky-300 to-sky-500 bg-clip-text text-transparent">
              {usd(calcs.revenueRedirectPeriod)}
            </div>
            <div className="mt-3 text-sm text-gray-400">
              If every recovered hour gets pointed at {usd(state.revenuePerHour)}/hr work
              (selling, building, fulfilling), that&apos;s the {period}-year top-line
              opportunity.
            </div>
          </div>
          <div className="rounded-2xl border border-sky-400/20 bg-gradient-to-br from-sky-500/6 to-transparent p-6 sm:p-8">
            <div className="text-[10px] uppercase tracking-[0.22em] font-semibold text-sky-300">
              The frame
            </div>
            <p className="mt-3 text-base leading-relaxed text-gray-200">
              Capacity is the constraint most operators don&apos;t see. Hand the team back{' '}
              <strong className="text-white">{calcs.fteEquivalent.toFixed(2)} FTEs</strong> of
              breathing room and the bottleneck stops being staffing — it&apos;s back to being
              strategy.
            </p>
            <p className="mt-3 text-sm text-gray-400">
              Conservative ranges are fine: even if only half this capacity gets redirected to
              revenue work, the math still makes the AI install a layup.
            </p>
          </div>
        </div>
      </Section>

      {/* Recovery slider — same control surface as Payroll page */}
      <Section eyebrow="Adjust Live" title="Move the slider on the call" tint="sky">
        <Recovery
          tint="sky"
          reductionPct={state.reductionPct}
          onReductionChange={(v) => set({ reductionPct: v })}
          recoveryLabel={`${period}-year payroll back`}
          recoveryValue={usd(calcs.dollarsSavedPeriod)}
          recoverySubline={`${num(calcs.hoursSavedPeriod)} hours redirected over ${period} year${period === 1 ? '' : 's'}. Same headcount, more output.`}
        />
      </Section>

      <ShareBar />
    </PageShell>
  );
}
