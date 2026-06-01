'use client';

import { useMemo, useState } from 'react';
import {
  Field,
  HeroReveal,
  PageShell,
  PeriodToggle,
  Section,
  ShareBar,
  StatTile,
  usd,
  usdK,
  useUrlState,
  type Period,
} from '../_shared';

type State = {
  leadsPerMonth: number;
  currentClosePct: number;
  targetClosePct: number;
  averageDealValue: number;
  profitMarginPct: number;
};

const DEFAULTS: State = {
  leadsPerMonth: 100,
  currentClosePct: 10,
  targetClosePct: 20,
  averageDealValue: 5000,
  profitMarginPct: 40,
};

const KEY_MAP: Record<keyof State, string> = {
  leadsPerMonth: 'lpm',
  currentClosePct: 'cc',
  targetClosePct: 'tc',
  averageDealValue: 'av',
  profitMarginPct: 'pm',
};

export default function ConversionCalculator() {
  const [state, set] = useUrlState<State>(DEFAULTS, KEY_MAP);
  const [period, setPeriod] = useState<Period>(1);

  const calcs = useMemo(() => {
    const currentDealsPerMonth = state.leadsPerMonth * (state.currentClosePct / 100);
    const targetDealsPerMonth = state.leadsPerMonth * (state.targetClosePct / 100);
    const currentRevenueMo = currentDealsPerMonth * state.averageDealValue;
    const targetRevenueMo = targetDealsPerMonth * state.averageDealValue;
    const monthlyDelta = targetRevenueMo - currentRevenueMo;
    const annualDelta = monthlyDelta * 12;
    const periodRevenueDelta = annualDelta * period;
    const periodProfitDelta = periodRevenueDelta * (state.profitMarginPct / 100);
    const extraDealsPerMonth = targetDealsPerMonth - currentDealsPerMonth;
    const extraDealsPerYear = extraDealsPerMonth * 12;
    const liftMultiplier =
      state.currentClosePct > 0 ? state.targetClosePct / state.currentClosePct : 0;
    return {
      currentRevenueMo,
      targetRevenueMo,
      monthlyDelta,
      annualDelta,
      periodRevenueDelta,
      periodProfitDelta,
      extraDealsPerMonth,
      extraDealsPerYear,
      liftMultiplier,
    };
  }, [state, period]);

  const isNegative = calcs.monthlyDelta < 0;

  return (
    <PageShell
      tint="green"
      eyebrow="Calculator 02 · Conversion Rate Uplift"
      title="Revenue (and profit) left on the table"
      subtitle="Every percentage point of close-rate uplift translates into pure new revenue with no extra ad spend. Drop in their numbers and show them the gap."
    >
      {/* Inputs */}
      <Section eyebrow="Their Numbers" title="The math, with their inputs" tint="green">
        <div className="grid grid-cols-1 gap-6 rounded-2xl border border-white/6 bg-[#11141a] p-6 sm:grid-cols-2 lg:grid-cols-5">
          <Field
            label="Leads per month"
            value={state.leadsPerMonth}
            onChange={(v) => set({ leadsPerMonth: v })}
            min={1}
            max={5000}
            step={10}
            tint="green"
          />
          <Field
            label="Current close rate"
            value={state.currentClosePct}
            onChange={(v) => set({ currentClosePct: v })}
            min={0}
            max={100}
            step={1}
            suffix="%"
            tint="green"
          />
          <Field
            label="Target close rate"
            value={state.targetClosePct}
            onChange={(v) => set({ targetClosePct: v })}
            min={0}
            max={100}
            step={1}
            suffix="%"
            tint="green"
          />
          <Field
            label="Avg deal value"
            value={state.averageDealValue}
            onChange={(v) => set({ averageDealValue: v })}
            min={50}
            max={500000}
            step={250}
            prefix="$"
            tint="green"
          />
          <Field
            label="Profit margin"
            value={state.profitMarginPct}
            onChange={(v) => set({ profitMarginPct: v })}
            min={0}
            max={100}
            step={1}
            suffix="%"
            tint="green"
          />
        </div>
      </Section>

      {/* Current vs Target visual */}
      <Section
        eyebrow="Side By Side"
        title="What they have vs. what's right there"
        tint="green"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-white/6 bg-[#11141a] p-6">
            <div className="text-[10px] uppercase tracking-[0.22em] text-gray-500">
              Current state
            </div>
            <div className="mt-3 text-4xl font-semibold tabular-nums text-gray-200">
              {usd(calcs.currentRevenueMo)}
              <span className="ml-1 text-sm font-normal text-gray-500">/mo</span>
            </div>
            <div className="mt-2 text-sm text-gray-500">
              {state.currentClosePct}% close × {state.leadsPerMonth} leads ×{' '}
              {usdK(state.averageDealValue)} AOV
            </div>
          </div>
          <div className="rounded-2xl border border-emerald-400/30 bg-gradient-to-br from-emerald-500/8 to-transparent p-6">
            <div className="text-[10px] uppercase tracking-[0.22em] text-emerald-300">
              Target state
            </div>
            <div className="mt-3 text-4xl font-semibold tabular-nums text-emerald-200">
              {usd(calcs.targetRevenueMo)}
              <span className="ml-1 text-sm font-normal text-emerald-300/70">/mo</span>
            </div>
            <div className="mt-2 text-sm text-emerald-300/70">
              {state.targetClosePct}% close ×{' '}
              {calcs.liftMultiplier ? calcs.liftMultiplier.toFixed(2) : '0.00'}× their current rate
            </div>
          </div>
        </div>
      </Section>

      {/* The reveal */}
      <Section>
        <div className="mb-4 flex items-center justify-between">
          <div className="text-xs uppercase tracking-[0.18em] text-gray-500">
            The reveal · {period}-year view
          </div>
          <PeriodToggle value={period} onChange={setPeriod} tint="green" />
        </div>
        <HeroReveal
          tint="green"
          label={`${period}-year revenue they're walking past`}
          primary={isNegative ? '—' : usd(Math.max(0, calcs.periodRevenueDelta))}
          secondary={
            isNegative ? (
              <>Target close rate is below current — flip the inputs so the lift goes positive.</>
            ) : (
              <>
                That&apos;s <strong className="text-white">{usd(calcs.monthlyDelta)}</strong> in
                new revenue per month — <strong className="text-white">{usd(calcs.annualDelta)}</strong> a year — without spending a single extra dollar on ads or
                more leads.
              </>
            )
          }
        />
      </Section>

      {/* Translation */}
      <Section eyebrow="What That Means In Profit" title="Strip out cost of delivery" tint="green">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile
            tint="green"
            label={`${period}-year revenue lift`}
            value={usdK(Math.max(0, calcs.periodRevenueDelta))}
            hint="Top line, gross"
          />
          <StatTile
            tint="green"
            label={`${period}-year profit lift`}
            value={usdK(Math.max(0, calcs.periodProfitDelta))}
            hint={`At ${state.profitMarginPct}% margin`}
          />
          <StatTile
            tint="green"
            label="Extra deals / month"
            value={`+${calcs.extraDealsPerMonth.toFixed(1)}`}
            hint="Closed off the same lead flow"
          />
          <StatTile
            tint="green"
            label="Extra deals / year"
            value={`+${Math.round(calcs.extraDealsPerYear).toLocaleString()}`}
            hint="Same ad spend. Same team."
          />
        </div>
      </Section>

      {/* Frame */}
      <Section>
        <div className="rounded-2xl border border-emerald-400/20 bg-gradient-to-br from-emerald-500/6 to-transparent p-6 sm:p-8">
          <div className="text-[10px] uppercase tracking-[0.22em] font-semibold text-emerald-300">
            The frame
          </div>
          <p className="mt-3 text-base sm:text-lg leading-relaxed text-gray-200">
            Every lead you don&apos;t close today is paid-for traffic going to waste. At your
            margin, that&apos;s{' '}
            <strong className="text-emerald-300">
              {usd(Math.max(0, calcs.periodProfitDelta))}
            </strong>{' '}
            in pure profit over {period} year{period === 1 ? '' : 's'} that AI-assisted follow-up,
            qualification, and triage is built to capture.
          </p>
        </div>
      </Section>

      <ShareBar />
    </PageShell>
  );
}
