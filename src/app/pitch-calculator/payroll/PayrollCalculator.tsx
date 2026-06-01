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

const FULL_TIME_HOURS = 2000; // 40hr × 50wk benchmark

type State = {
  hourlyRate: number;
  hoursPerWeek: number;
  weeksPerYear: number;
  peopleOnTask: number;
  aiReductionPct: number;
};

const DEFAULTS: State = {
  hourlyRate: 35,
  hoursPerWeek: 20,
  weeksPerYear: 50,
  peopleOnTask: 1,
  aiReductionPct: 80,
};

const KEY_MAP: Record<keyof State, string> = {
  hourlyRate: 'hr',
  hoursPerWeek: 'hpw',
  weeksPerYear: 'wpy',
  peopleOnTask: 'pp',
  aiReductionPct: 'red',
};

export default function PayrollCalculator() {
  const [state, set] = useUrlState<State>(DEFAULTS, KEY_MAP);
  const [period, setPeriod] = useState<Period>(1);

  const {
    annualHours,
    annualCost,
    periodCost,
    fteEquivalent,
    weeksLostPerYear,
    recoveredDollars,
    recoveredHours,
  } = useMemo(() => {
    const annualHours = state.hoursPerWeek * state.weeksPerYear * state.peopleOnTask;
    const annualCost = annualHours * state.hourlyRate;
    const periodCost = annualCost * period;
    const fteEquivalent = annualHours / FULL_TIME_HOURS;
    const weeksLostPerYear = annualHours / 40;
    const recoveredHours = annualHours * (state.aiReductionPct / 100) * period;
    const recoveredDollars = recoveredHours * state.hourlyRate;
    return {
      annualHours,
      annualCost,
      periodCost,
      fteEquivalent,
      weeksLostPerYear,
      recoveredDollars,
      recoveredHours,
    };
  }, [state, period]);

  return (
    <PageShell
      tint="amber"
      eyebrow="Calculator 01 · Time & Payroll Cost"
      title="What this work is costing the business"
      subtitle="Drop in the rate, the weekly hours, and how many people touch it. The number you see is real labor dollars being spent on one bottleneck — every year, on autopilot."
    >
      {/* Inputs */}
      <Section eyebrow="Their Numbers" title="The math, with their inputs" tint="amber">
        <div className="grid grid-cols-1 gap-6 rounded-2xl border border-white/6 bg-[#11141a] p-6 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Loaded hourly rate"
            value={state.hourlyRate}
            onChange={(v) => set({ hourlyRate: v })}
            min={10}
            max={300}
            step={5}
            prefix="$"
            suffix="/hr"
            tint="amber"
          />
          <Field
            label="Hours per week"
            value={state.hoursPerWeek}
            onChange={(v) => set({ hoursPerWeek: v })}
            min={1}
            max={80}
            step={1}
            suffix="hrs"
            tint="amber"
          />
          <Field
            label="Weeks per year"
            value={state.weeksPerYear}
            onChange={(v) => set({ weeksPerYear: v })}
            min={1}
            max={52}
            step={1}
            suffix="wks"
            tint="amber"
          />
          <Field
            label="People on this task"
            value={state.peopleOnTask}
            onChange={(v) => set({ peopleOnTask: v })}
            min={1}
            max={50}
            step={1}
            tint="amber"
          />
        </div>
      </Section>

      {/* The Reveal */}
      <Section>
        <div className="mb-4 flex items-center justify-between">
          <div className="text-xs uppercase tracking-[0.18em] text-gray-500">
            The reveal · {period}-year view
          </div>
          <PeriodToggle value={period} onChange={setPeriod} tint="amber" />
        </div>
        <HeroReveal
          tint="amber"
          label={`${period}-year payroll cost on this one task`}
          primary={usd(periodCost)}
          secondary={
            <>
              That&apos;s <strong className="text-white">{num(annualHours * period)}</strong>{' '}
              hours of human time, every {period}-year cycle, locked into a process AI is built
              to absorb.
            </>
          }
        />
      </Section>

      {/* Translation stats */}
      <Section eyebrow="What That Actually Means" title="Translation" tint="amber">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile
            tint="amber"
            label="Annual cost"
            value={usdK(annualCost)}
            hint={`${num(annualHours)} hours/year`}
          />
          <StatTile
            tint="amber"
            label="5-year cost"
            value={usdK(annualCost * 5)}
            hint="Compounding labor spend"
          />
          <StatTile
            tint="amber"
            label="FTE equivalent"
            value={fteEquivalent.toFixed(2)}
            hint="Full-time employees burned"
          />
          <StatTile
            tint="amber"
            label="Working weeks lost"
            value={`${weeksLostPerYear.toFixed(1)} wks`}
            hint="40-hour weeks per year"
          />
        </div>
      </Section>

      {/* AI Recovery */}
      <Section eyebrow="Now The Other Side" title="What you get back" tint="amber">
        <Recovery
          tint="amber"
          reductionPct={state.aiReductionPct}
          onReductionChange={(v) => set({ aiReductionPct: v })}
          recoveryLabel={`${period}-year capital recovered`}
          recoveryValue={usd(recoveredDollars)}
          recoverySubline={`${num(recoveredHours)} human hours redirected to higher-leverage work over ${period} year${period === 1 ? '' : 's'}. Conservative — even half this is a layup ROI.`}
        />
      </Section>

      <ShareBar />
    </PageShell>
  );
}
