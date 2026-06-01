'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { Loader2, ArrowUpRight, Pencil, X, Check } from 'lucide-react';
import CardShell from '@/components/main/CardShell';
import TimeframeFilter from '@/components/main/TimeframeFilter';
import { StaleSyncBanner } from '@/components/StaleSyncBanner';
import { MetricRangeWarning } from '@/components/MetricRangeWarning';
import CloserNeedsReviewShareButton from '@/components/CloserNeedsReviewShareButton';
import { useTimeframe } from '@/lib/useTimeframe';

interface AIFunnelData {
  window: { from: string; to: string; label: string };
  ads: {
    spend: number;
    leads: number;
    costPerLead: number | null;
    bookedCalls: number;
    leadToBookRate: number;
    costPerBookedCall: number | null;
  };
  call1: {
    callsInPast: number;
    booked: number;
    showed: number;
    noShowed: number;
    cancelled: number;
    rescheduled: number;
    needsReview: number;
    showRate: number;
    cancelRate: number;
    costPerShowedCall: number | null;
    auditDepositsSold: number;
    depositsRefundedCount: number;
    depositsRefundedAmount: number;
    depositCloseRate: number;
    depositCash: number;
    depositCashGross?: number;
    avgDepositPrice: number;
    needsReviewList?: Array<{
      id: string; name: string | null; email: string | null;
      date_booked_for: string | null; closer_assigned: string | null;
    }>;
    pastBookingsList?: Array<{
      id: string; name: string | null; email: string | null;
      status: string | null;
      date_booked_for: string | null; closer_assigned: string | null;
    }>;
    auditsList?: Array<{
      id: string; client_name: string | null; email: string | null;
      audit_date: string; deposit: number | null; status: string | null;
    }>;
    depositsRefundedList?: Array<{
      audit_id: string; client_name: string | null; email: string | null;
      audit_date: string; deposit: number | null; status: string | null;
      refund_amount: number; refund_date: string | null;
    }>;
  };
  call2: {
    auditDepositPool: number; fullBuildsClosed: number; fullBuildCloseRate: number; avgBuildPrice: number;
    totalContractValue: number; buildCashIncludingDeposit: number; buildUpfrontNetOfDeposit: number;
    paymentPlanAR: number;
    onboardingCallsBooked: number;
    onboardingCallsAttended: number;
    onboardingNoShowed: number;
    onboardingCancelled: number;
    onboardingRescheduled: number;
    onboardingNeedsReview: number;
    onboardingShowRate: number | null;
    avgSalesCycleDays: number | null;
    onboardingBookingsList?: Array<{
      event_uri: string;
      invitee_name: string; invitee_email: string;
      start_time: string;
      classification: 'Showed' | 'No Showed' | 'Cancelled' | 'Rescheduled' | 'Needs Review' | 'Pending' | 'Cancelled (by invitee)';
      auto_attended: boolean;
      manual_override: string | null;
    }>;
    buildsClosedList?: Array<{
      audit_id: string;
      client_name: string | null;
      email: string | null;
      date_closed: string | null;
      cash_collected: number;
      contracted_revenue: number;
      deposit: number;
      payment_plan_ar: number;
      deal_id: string | null;
    }>;
  };
  summary: {
    totalCashCollected: number; totalContractValue: number; adSpend: number; salesTeamComp: number;
    totalCosts: number; marketingContributionMargin: number;
    refundsTotal: number; grossCashBeforeRefunds: number;
    roasCash: number | null; roasContractValue: number | null;
    netMarginPct: number | null; costPerDeposit: number | null; costPerFullBuild: number | null;
    avgCashPerShowedCall: number | null; avgCashPerDeposit: number | null;
  };
  statusPipeline: Record<string, number>;
  inputs: { salesTeamCompPct: number; upfrontCashPctOnBuild: number };
  actualOverrides?: Record<string, { value: number; monthYear: string }>;
  dataQuality?: {
    closedAudits: number;
    closedAuditsLinkedByDealId: number;
    closedAuditsLinkedByEmailFallback: number;
    closedAuditsUnlinked: number;
  };
  unattributedDeposits?: Array<{
    audit_id: string;
    lead_id: string | null;
    client_name: string | null;
    email: string | null;
    audit_date: string;
    deposit: number | null;
    status: string | null;
  }>;
  closersCall1Breakdown?: Array<{
    closer: string; label: string;
    showed: number; noShowed: number; cancelled: number;
    rescheduled: number; needsReview: number;
    showRate: number;
    cancelRate: number;
  }>;
  closersCall2Breakdown?: Array<{
    closer: string; label: string;
    showed: number;
    closed: number; cashCollected: number;
    closeRate: number;
    cashPerCall: number;
  }>;
  closersDepositBreakdown?: Array<{
    closer: string; label: string;
    showed: number; deposits: number;
    depositCloseRate: number;
  }>;
}

// Maps the 12 base PROJECTION inputs by their projection-field key.
// Inline edits on these rows hit /api/main/ai-funnel/projections.
const PROJECTION_FIELDS: Record<string, keyof Projection> = {
  ad_spend: 'ad_spend',
  total_leads: 'total_leads',
  booked_calls: 'booked_calls',
  showed_calls: 'showed_calls',
  leads_dqd: 'leads_dqd',
  audit_deposits_sold: 'audit_deposits_sold',
  onboarding_calls_attended: 'onboarding_calls_attended',
  full_builds_closed: 'full_builds_closed',
  avg_deposit_price: 'avg_deposit_price',
  avg_full_build_price: 'avg_full_build_price',
  upfront_cash_pct: 'upfront_cash_pct',
  sales_team_comp_pct: 'sales_team_comp_pct',
};

interface Projection {
  month_year: string;
  ad_spend: number;
  total_leads: number;
  booked_calls: number;
  showed_calls: number;
  leads_dqd: number;
  audit_deposits_sold: number;
  onboarding_calls_attended: number;
  full_builds_closed: number;
  avg_deposit_price: number;
  avg_full_build_price: number;
  upfront_cash_pct: number;
  sales_team_comp_pct: number;
}

// ──────── Format helpers ────────
const fmtUSD = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
const fmtUSDc = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(n);
const fmtPct = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? '—' : `${n.toFixed(2)}%`;
const fmtNum = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? '—' : new Intl.NumberFormat('en-US').format(Math.round(n));
const fmtRatio = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? '—' : `${n.toFixed(2)}×`;
const fmtDays = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? '—' : `${n.toFixed(1)} days`;

type FormatKind = 'money' | 'money_cents' | 'percent' | 'count' | 'ratio' | 'days';
function fmt(value: number | null | undefined, kind: FormatKind): string {
  switch (kind) {
    case 'money':       return fmtUSD(value);
    case 'money_cents': return fmtUSDc(value);
    case 'percent':     return fmtPct(value);
    case 'count':       return fmtNum(value);
    case 'ratio':       return fmtRatio(value);
    case 'days':        return fmtDays(value);
  }
}

// Derived-rate calculators (used to compute "projection" values from inputs
// just like the spreadsheet does — match the formulas in the PDF template).
function computeProjection(p: Projection) {
  const costPerLead = p.total_leads > 0 ? p.ad_spend / p.total_leads : null;
  const leadToBook = p.total_leads > 0 ? (p.booked_calls / p.total_leads) * 100 : 0;
  const costPerBookedCall = p.booked_calls > 0 ? p.ad_spend / p.booked_calls : null;
  const showRate = p.booked_calls > 0 ? (p.showed_calls / p.booked_calls) * 100 : 0;
  const costPerShowedCall = p.showed_calls > 0 ? p.ad_spend / p.showed_calls : null;
  const dqRate = p.showed_calls > 0 ? (p.leads_dqd / p.showed_calls) * 100 : 0;
  const qualifiedShowed = Math.max(0, p.showed_calls - p.leads_dqd);
  const costPerQualifiedCall = qualifiedShowed > 0 ? p.ad_spend / qualifiedShowed : null;
  const depositCloseRate = qualifiedShowed > 0 ? (p.audit_deposits_sold / qualifiedShowed) * 100 : 0;
  const onboardingShowRate = p.audit_deposits_sold > 0 ? (p.onboarding_calls_attended / p.audit_deposits_sold) * 100 : 0;
  const buildCloseRate = p.onboarding_calls_attended > 0 ? (p.full_builds_closed / p.onboarding_calls_attended) * 100 : 0;

  const depositCash = p.audit_deposits_sold * p.avg_deposit_price;
  const buildUpfrontCash = p.full_builds_closed * (p.avg_full_build_price - p.avg_deposit_price) * (p.upfront_cash_pct / 100);
  const totalCash = depositCash + buildUpfrontCash;
  const totalContractValue = p.full_builds_closed * p.avg_full_build_price + (p.audit_deposits_sold - p.full_builds_closed) * p.avg_deposit_price;
  const paymentPlanAR = p.full_builds_closed * (p.avg_full_build_price - p.avg_deposit_price) * (1 - p.upfront_cash_pct / 100);
  const salesComp = totalCash * (p.sales_team_comp_pct / 100);
  const totalCosts = p.ad_spend + salesComp;
  const netProfit = totalCash - totalCosts;
  const roasCash = p.ad_spend > 0 ? totalCash / p.ad_spend : null;
  const roasContract = p.ad_spend > 0 ? totalContractValue / p.ad_spend : null;
  const netMargin = totalCash > 0 ? (netProfit / totalCash) * 100 : null;
  const costPerDeposit = p.audit_deposits_sold > 0 ? p.ad_spend / p.audit_deposits_sold : null;
  const costPerFullBuild = p.full_builds_closed > 0 ? p.ad_spend / p.full_builds_closed : null;
  const avgCashPerShowedCall = p.showed_calls > 0 ? totalCash / p.showed_calls : null;
  const avgCashPerDeposit = p.audit_deposits_sold > 0 ? totalCash / p.audit_deposits_sold : null;

  return {
    costPerLead, leadToBook, costPerBookedCall, showRate, costPerShowedCall, dqRate, qualifiedShowed,
    costPerQualifiedCall, depositCloseRate, onboardingShowRate, buildCloseRate,
    depositCash, buildUpfrontCash, totalCash, totalContractValue, paymentPlanAR,
    salesComp, totalCosts, netProfit, roasCash, roasContract, netMargin,
    costPerDeposit, costPerFullBuild, avgCashPerShowedCall, avgCashPerDeposit,
  };
}

// Variance: actual − projection, formatted the same way the metric is.
// Negative is "under projection", positive is "over." For percent / ratio
// types we keep the raw delta. We compute and pass the colour as well.
function variance(actual: number | null | undefined, projected: number | null | undefined, kind: FormatKind, lowerIsBetter = false): { label: string; tone: 'good' | 'bad' | 'neutral' } {
  if (actual == null || projected == null || !Number.isFinite(actual) || !Number.isFinite(projected)) {
    return { label: '—', tone: 'neutral' };
  }
  const delta = actual - projected;
  if (Math.abs(delta) < 1e-9) return { label: fmt(0, kind), tone: 'neutral' };
  const tone: 'good' | 'bad' | 'neutral' = lowerIsBetter
    ? (delta < 0 ? 'good' : 'bad')
    : (delta > 0 ? 'good' : 'bad');
  const sign = delta > 0 ? '+' : '';
  return { label: `${sign}${fmt(delta, kind)}`, tone };
}

// Editable cell — click to edit, blur or Enter to save, Esc to cancel.
function EditableCell({
  value, kind, onSave, onClear, isOverridden, className = '', textAlign = 'right',
}: {
  value: number | null | undefined;
  kind: FormatKind;
  onSave: (next: number) => Promise<void> | void;
  onClear?: () => Promise<void> | void;
  isOverridden?: boolean;
  className?: string;
  textAlign?: 'left' | 'right';
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  function open() {
    setDraft(value == null || !Number.isFinite(value) ? '' : String(value));
    setEditing(true);
  }
  async function save() {
    const n = Number(draft);
    if (!Number.isFinite(n)) { setEditing(false); return; }
    setSaving(true);
    try { await onSave(n); } finally { setSaving(false); setEditing(false); }
  }
  async function clear() {
    if (!onClear) return;
    setSaving(true);
    try { await onClear(); } finally { setSaving(false); setEditing(false); }
  }

  if (editing) {
    return (
      <span className={`inline-flex items-center gap-1 ${className}`}>
        <input
          autoFocus
          type="number"
          step="any"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
            if (e.key === 'Escape') setEditing(false);
          }}
          onFocus={(e) => e.target.select()}
          disabled={saving}
          className="bg-black border border-cyan-500 rounded px-1.5 py-0.5 text-sm text-white tabular-nums w-32 text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        />
        {onClear && isOverridden && (
          <button
            type="button"
            onMouseDown={(e) => { e.preventDefault(); clear(); }}
            title="Clear override (revert to computed)"
            className="text-rose-300 hover:text-rose-200 text-[10px] uppercase tracking-wider px-1"
          >
            clear
          </button>
        )}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={open}
      className={`group inline-flex items-center gap-1 hover:bg-cyan-950/40 hover:rounded px-1 py-0.5 transition-colors ${className} ${textAlign === 'right' ? 'justify-end' : ''}`}
      title={isOverridden ? 'Manual override — click to edit, or clear to revert' : 'Click to edit'}
    >
      <span>{fmt(value, kind)}</span>
      {isOverridden && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" aria-label="overridden" />}
      <Pencil size={9} className="text-gray-600 group-hover:text-cyan-300 opacity-0 group-hover:opacity-100 transition-opacity" />
    </button>
  );
}

function VarianceRow({
  label, projected, actual, kind, lowerIsBetter, notes, sectionHeader,
  projectionField, actualKey, monthYear, isOverridden, onChange,
  rowKind, onLabelClick, isDrilledOpen,
}: {
  label: string;
  projected: number | null;
  actual: number | null;
  kind: FormatKind;
  lowerIsBetter?: boolean;
  notes?: string;
  sectionHeader?: boolean;
  // Edit wiring — when set, the cell becomes clickable
  projectionField?: keyof Projection;
  actualKey?: string;
  monthYear: string;
  isOverridden?: boolean;
  onChange?: () => void;
  // 'input'   = data-pulled from a source table OR a manual base input
  //             → light green row tint (legible: "this is a source-of-truth value")
  // 'derived' = auto-calculated from other cells via formula
  //             → gray row tint (legible: "this number computes itself")
  rowKind?: 'input' | 'derived';
  // When provided, the Metric label becomes a clickable button. Used on
  // Call 1 status rows to drill into the underlying list of bookings.
  onLabelClick?: () => void;
  isDrilledOpen?: boolean;
}) {
  if (sectionHeader) {
    return (
      <tr className="bg-gray-900/40 border-y border-cyan-800/40">
        <td colSpan={5} className="px-4 py-2 text-[11px] uppercase tracking-wider text-cyan-300 font-bold">
          {label}
        </td>
      </tr>
    );
  }

  const v = variance(actual, projected, kind, lowerIsBetter);
  const toneClass = v.tone === 'good' ? 'text-emerald-300' : v.tone === 'bad' ? 'text-rose-300' : 'text-gray-300';

  // Pat 2026-05-11: constraint highlight — if a metric is 15%+ off pace
  // in the WRONG direction, tint the whole row red. This makes the worst
  // constraints jump off the page so Pat can spot biggest leak at a
  // glance. Math: |variance| / projection ≥ 0.15 AND variance is "bad."
  const CONSTRAINT_THRESHOLD = 0.15;
  let isConstraint = false;
  if (
    typeof actual === 'number' && typeof projected === 'number'
    && Number.isFinite(actual) && Number.isFinite(projected)
    && projected !== 0
  ) {
    const pct = Math.abs(actual - projected) / Math.abs(projected);
    isConstraint = pct >= CONSTRAINT_THRESHOLD && v.tone === 'bad';
  }

  // Row tint:
  //   constraint  → red (overrides input/derived)
  //   input       → light green (source / manual)
  //   derived     → gray (auto-calculated)
  const rowBg =
    isConstraint
      ? 'bg-rose-900/25 hover:bg-rose-900/35 border-l-2 border-l-rose-500'
    : rowKind === 'input'
      ? 'bg-emerald-900/10 hover:bg-emerald-900/20'
    : rowKind === 'derived'
      ? 'bg-gray-800/30 hover:bg-gray-700/30'
    : 'hover:bg-black/20';

  return (
    <tr className={`border-b border-gray-800/40 ${rowBg}`}>
      <td className="px-4 py-2 text-sm text-gray-200 font-medium border-r border-gray-700/40">
        {onLabelClick ? (
          <button
            type="button"
            onClick={onLabelClick}
            className={`inline-flex items-center gap-1.5 text-left hover:text-cyan-300 group ${isDrilledOpen ? 'text-cyan-300' : ''}`}
            title="Click to see the underlying leads"
          >
            <span className="underline decoration-dotted decoration-gray-600 group-hover:decoration-cyan-400 underline-offset-2">
              {label}
            </span>
            <span className={`text-[9px] text-gray-500 group-hover:text-cyan-400 transition-transform ${isDrilledOpen ? 'rotate-90 text-cyan-400' : ''}`}>▶</span>
          </button>
        ) : (
          label
        )}
      </td>
      {/* Pat 2026-05-12: cells are READ-ONLY. Inline edits used to write
          to t16_overrides which silently pinned numbers and broke the live
          computation. Projections are edited via the modal at the top. */}
      <td className="px-4 py-2 text-sm tabular-nums text-amber-200 text-right whitespace-nowrap border-r border-gray-700/40">
        {fmt(projected, kind)}
      </td>
      <td className="px-4 py-2 text-sm tabular-nums text-white font-semibold text-right whitespace-nowrap border-r border-gray-700/40">
        {fmt(actual, kind)}
      </td>
      <td className={`px-4 py-2 text-sm tabular-nums font-semibold text-right whitespace-nowrap border-r border-gray-700/40 ${toneClass}`}>{v.label}</td>
      <td className="px-4 py-2 text-xs text-gray-500">{notes}</td>
    </tr>
  );
}

// ─── Edit Projections modal ─────────────────────────────────────────────
function EditModal({
  initial, monthLabel, onClose, onSaved,
}: {
  initial: Projection;
  monthLabel: string;
  onClose: () => void;
  onSaved: (next: Projection) => void;
}) {
  const [draft, setDraft] = useState<Projection>(initial);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const set = (k: keyof Projection, v: string) => setDraft((d) => ({ ...d, [k]: Number(v) || 0 }));

  async function save() {
    setSaving(true); setErr(null);
    try {
      const res = await fetch('/api/main/ai-funnel/projections', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error || 'save failed');
      onSaved(j.projection || draft);
      onClose();
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onEsc);
    return () => { document.body.style.overflow = ''; window.removeEventListener('keydown', onEsc); };
  }, [onClose]);

  const fields: Array<{ key: keyof Projection; label: string; type: 'count' | 'money' | 'percent'; hint?: string }> = [
    { key: 'ad_spend', label: 'Ad Spend', type: 'money', hint: 'Total monthly ad spend for AI Installation' },
    { key: 'total_leads', label: 'Total Leads', type: 'count', hint: 'Opt-ins / leads generated' },
    { key: 'booked_calls', label: 'Booked Calls', type: 'count', hint: 'Leads that booked the audit call' },
    { key: 'showed_calls', label: 'Showed Calls', type: 'count', hint: 'Booked who actually showed up' },
    { key: 'leads_dqd', label: "Leads DQ'd on Demo", type: 'count', hint: 'Showed but disqualified during call' },
    { key: 'audit_deposits_sold', label: 'Audit Deposits Sold', type: 'count', hint: 'Qualified prospects who paid the deposit' },
    { key: 'onboarding_calls_attended', label: 'Onboarding Calls Attended', type: 'count', hint: 'Deposit buyers who showed to 2nd call' },
    { key: 'full_builds_closed', label: 'Full Builds Closed', type: 'count', hint: 'Onboarding attendees who closed full build' },
    { key: 'avg_deposit_price', label: 'Avg Deposit Price', type: 'money', hint: 'Average $ collected per deposit' },
    { key: 'avg_full_build_price', label: 'Avg Full Build Price', type: 'money', hint: 'Average total contract value per build' },
    { key: 'upfront_cash_pct', label: 'Upfront Cash % on Build', type: 'percent', hint: '% of build price paid upfront (rest is AR)' },
    { key: 'sales_team_comp_pct', label: 'Sales Team Comp %', type: 'percent', hint: 'Commission rate on cash collected' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="bg-[#1a1d23] border border-cyan-800/40 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-800 sticky top-0 bg-[#1a1d23]">
          <div>
            <h2 className="text-white font-bold text-lg">Edit Projections — {monthLabel}</h2>
            <p className="text-xs text-gray-400 mt-0.5">All other cells (rates, revenue, profit) compute from these.</p>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-800 text-gray-400 hover:text-white">
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-4 grid grid-cols-1 md:grid-cols-2 gap-3">
          {fields.map((f) => (
            <label key={f.key as string} className="block">
              <div className="text-[11px] uppercase tracking-wider text-gray-400 font-semibold mb-1">{f.label}</div>
              <div className="flex items-center bg-black/30 border border-gray-700 rounded-md focus-within:border-cyan-500">
                {f.type === 'money' && <span className="text-gray-500 pl-2.5">$</span>}
                <input
                  type="number"
                  step={f.type === 'percent' ? '0.1' : f.type === 'money' ? '100' : '1'}
                  value={String(draft[f.key])}
                  onChange={(e) => set(f.key, e.target.value)}
                  onFocus={(e) => e.target.select()}
                  className="bg-transparent w-full px-2.5 py-1.5 text-sm text-white tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                {f.type === 'percent' && <span className="text-gray-500 pr-2.5">%</span>}
              </div>
              {f.hint && <div className="text-[10px] text-gray-500 mt-1">{f.hint}</div>}
            </label>
          ))}
        </div>

        {err && <div className="px-5 pb-2 text-rose-300 text-sm">{err}</div>}

        <div className="px-5 py-4 border-t border-gray-800 flex items-center justify-end gap-2 sticky bottom-0 bg-[#1a1d23]">
          <button onClick={onClose} className="px-4 py-1.5 text-sm text-gray-300 hover:text-white">Cancel</button>
          <button
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-cyan-900/50 border border-cyan-500 hover:bg-cyan-800 text-white text-sm font-semibold rounded-md disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            Save projections
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────
export default function AIFunnelPage() {
  const tf = useTimeframe();
  const [data, setData] = useState<AIFunnelData | null>(null);
  // proj = WINDOW-PRORATED projection (used for the comparison table).
  // editorProj = SINGLE-MONTH projection (used for the Edit modal's defaults).
  const [proj, setProj] = useState<Projection | null>(null);
  const [editorProj, setEditorProj] = useState<Projection | null>(null);
  const [primaryMonth, setPrimaryMonth] = useState<string | null>(null);
  const [windowSpansMonths, setWindowSpansMonths] = useState(false);
  const [pacedThroughToday, setPacedThroughToday] = useState(false);
  const [effectiveTo, setEffectiveTo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // Which Call 1 status row (if any) the user clicked to drill into.
  // 'All' = "Booked Calls (in the past)" — shows every past booking.
  // null = panel closed.
  const [drilledStatus, setDrilledStatus] = useState<
    'All' | 'Showed' | 'No Showed' | 'Cancelled' | 'Needs Review' | 'Rescheduled' | null
  >(null);
  const toggleDrill = useCallback(
    (s: 'All' | 'Showed' | 'No Showed' | 'Cancelled' | 'Needs Review' | 'Rescheduled') => {
      setDrilledStatus(prev => (prev === s ? null : s));
    },
    [],
  );
  // Separate from drilledStatus — Audit Deposits Sold is a different
  // table shape (audits, not bookings), so it gets its own toggle.
  const [auditsDrillOpen, setAuditsDrillOpen] = useState(false);
  const [refundsDrillOpen, setRefundsDrillOpen] = useState(false);
  const [onboardingReviewDrillOpen, setOnboardingReviewDrillOpen] = useState(false);
  const [fullBuildsDrillOpen, setFullBuildsDrillOpen] = useState(false);
  // Per-closer breakdown drill-downs (Pat 2026-05-12)
  const [showRateClosersOpen, setShowRateClosersOpen] = useState(false);
  const [closeRateClosersOpen, setCloseRateClosersOpen] = useState(false);
  const [depositCloseClosersOpen, setDepositCloseClosersOpen] = useState(false);
  const [cancelRateClosersOpen, setCancelRateClosersOpen] = useState(false);
  // "Copy dashboard" — Pat 2026-05-12: button at the top that pulls
  // every row (metric / projection / actual / variance / notes) as TSV
  // so he can paste the whole funnel into a Google Sheet for handoff.
  // Section headers (TOP OF FUNNEL, CALL 1, etc.) get included as
  // blank-line-separated labels. Drill-down panels are skipped.
  const [dashboardCopyState, setDashboardCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const copyDashboard = useCallback(async () => {
    const table = document.querySelector('table.border-separate');
    if (!table) return;
    const lines: string[] = [];
    // Header row
    const ths = table.querySelectorAll('thead th');
    lines.push(Array.from(ths).map(th => (th as HTMLElement).innerText.trim()).join('\t'));
    // Body rows
    const trs = table.querySelectorAll('tbody > tr');
    for (const tr of Array.from(trs)) {
      const tds = tr.querySelectorAll(':scope > td');
      if (tds.length === 1) {
        const td = tds[0] as HTMLElement;
        // Drill panels have a <div> directly inside the colspan cell;
        // section headers have plain text. Skip drills.
        if (td.querySelector(':scope > div')) continue;
        const text = td.innerText.trim();
        if (text) lines.push('', text); // blank line + section name
        continue;
      }
      if (tds.length >= 5) {
        const cells = Array.from(tds).slice(0, 5).map(td => {
          // Strip the ▶ arrow + collapse internal whitespace
          return (td as HTMLElement).innerText
            .replace(/▶/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        });
        lines.push(cells.join('\t'));
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setDashboardCopyState('copied');
    } catch {
      setDashboardCopyState('error');
    }
    setTimeout(() => setDashboardCopyState('idle'), 2000);
  }, []);

  // Editor target month — derived from the timeframe's "primary month"
  // (whichever month has the most days in the current window). Falls back
  // to the FROM-date month if the API didn't tell us yet.
  const monthYear = useMemo(
    () => primaryMonth || (tf.from || '').slice(0, 7) || new Date().toISOString().slice(0, 7),
    [primaryMonth, tf.from],
  );
  const monthLabel = useMemo(() => {
    try {
      const [y, m] = monthYear.split('-').map(Number);
      return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
    } catch { return monthYear; }
  }, [monthYear]);

  const refetch = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);

    // Funnel actuals — pass timeframe params straight through.
    const params = new URLSearchParams();
    if (tf.from) params.set('from', tf.from);
    if (tf.to) params.set('to', tf.to);
    if (tf.preset) params.set('preset', tf.preset);

    // Projections — use WINDOW MODE when we have a from/to so the projection
    // numbers prorate to the timeframe (e.g. "Last 7 days" returns ~1/4 of a
    // monthly projection, "Last 30 days" sums two months by overlap).
    const projParams = new URLSearchParams();
    if (tf.from && tf.to) {
      projParams.set('from', tf.from);
      projParams.set('to', tf.to);
    } else {
      const m = (tf.from || '').slice(0, 7) || new Date().toISOString().slice(0, 7);
      projParams.set('month_year', m);
    }

    Promise.all([
      fetch(`/api/main/ai-funnel?${params.toString()}`).then((r) => r.ok ? r.json() : Promise.reject(r.statusText)),
      fetch(`/api/main/ai-funnel/projections?${projParams.toString()}`).then((r) => r.ok ? r.json() : Promise.reject(r.statusText)),
    ])
      .then(([d, p]) => {
        if (cancelled) return;
        setData(d as AIFunnelData);
        setProj(p.projection as Projection);
        setPrimaryMonth(p.primaryMonth ?? p.projection?.month_year ?? null);
        setWindowSpansMonths(Array.isArray(p.monthsCovered) && p.monthsCovered.length > 1);
        setPacedThroughToday(!!p.pacedThroughToday);
        setEffectiveTo(p.effectiveTo ?? null);
        setLoading(false);
      })
      .catch((e) => { if (!cancelled) { setErr(String(e)); setLoading(false); } });
    return () => { cancelled = true; };
  }, [tf.from, tf.to, tf.preset]);

  useEffect(() => { return refetch(); }, [refetch]);

  const projDerived = useMemo(() => proj ? computeProjection(proj) : null, [proj]);

  // Identify the biggest constraint — the input metric most below pace, by
  // percentage of its target. Surfaced as a banner so Pat sees the
  // worst-performing lever instantly. Excludes derived rates (close%,
  // CPL, ROAS, etc.) since those are downstream consequences.
  const biggestConstraint = useMemo(() => {
    if (!data || !proj || !projDerived) return null;
    const candidates: Array<{ label: string; projected: number; actual: number; lowerIsBetter: boolean; }> = [
      { label: 'Ad Spend',             projected: proj.ad_spend,            actual: data.summary.adSpend,          lowerIsBetter: true },
      { label: 'Total Leads',          projected: proj.total_leads,         actual: data.ads.leads,                lowerIsBetter: false },
      { label: 'Booked Calls',         projected: proj.booked_calls,        actual: data.ads.bookedCalls,          lowerIsBetter: false },
      { label: 'Showed Calls',         projected: proj.showed_calls,        actual: data.call1.showed,             lowerIsBetter: false },
      { label: 'Audit Deposits Sold',  projected: proj.audit_deposits_sold, actual: data.call1.auditDepositsSold,  lowerIsBetter: false },
      { label: 'Full Builds Closed',   projected: proj.full_builds_closed,  actual: data.call2.fullBuildsClosed,   lowerIsBetter: false },
    ];
    let worst: { label: string; pctOff: number; deltaLabel: string } | null = null;
    for (const c of candidates) {
      if (!Number.isFinite(c.projected) || c.projected === 0) continue;
      const delta = c.actual - c.projected;
      const pctOff = Math.abs(delta) / Math.abs(c.projected);
      const isBad = c.lowerIsBetter ? delta > 0 : delta < 0;
      if (!isBad || pctOff < 0.15) continue;
      if (!worst || pctOff > worst.pctOff) {
        worst = {
          label: c.label,
          pctOff,
          deltaLabel: `${delta > 0 ? '+' : ''}${fmtNum(Math.abs(delta))}${c.label.includes('Spend') ? ' (over budget)' : ' (under target)'}`,
        };
      }
    }
    return worst;
  }, [data, proj, projDerived]);

  return (
    <div className="px-6 py-5 space-y-5 max-w-[1400px] mx-auto">
      <StaleSyncBanner />

      {/* Header — Pat 2026-05-12: sticky so the title + timeframe
          selector + edit-projections button stay visible as you scroll
          through the long funnel table. Sits above the table thead
          (which is also sticky at top-[88px] — see <table thead> below). */}
      <div className="sticky top-0 z-30 -mx-6 px-6 py-3 bg-[#0a0c0f]/95 backdrop-blur border-b border-gray-800/60 flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-white font-bold text-2xl tracking-tight">AI Offer — Ad Financial Model</h1>
          <p className="text-sm text-gray-400 mt-1">
            Projection vs Actual vs Variance. End-to-end from ad spend to full build close.
            {data && ` · ${data.window.label}`}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link href="/" className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1">
            <ArrowUpRight size={12} /> Main Dashboard
          </Link>
          <TimeframeFilter />
          <CloserNeedsReviewShareButton />
          <button
            onClick={copyDashboard}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs border transition-colors ${
              dashboardCopyState === 'copied' ? 'text-emerald-200 bg-emerald-900/40 border-emerald-600/60'
              : dashboardCopyState === 'error' ? 'text-rose-200 bg-rose-900/40 border-rose-600/60'
              : 'bg-gray-900/60 border-gray-700 hover:bg-gray-800 text-gray-200 hover:text-white'
            }`}
            title="Copy entire funnel as TSV — paste into Google Sheets or Slack"
          >
            {dashboardCopyState === 'copied' ? '✓ Copied' : dashboardCopyState === 'error' ? '✗ Failed' : 'Copy dashboard'}
          </button>
          <button
            onClick={async () => {
              // Fetch the single-month projection on click FIRST, then open
              // the modal. Without awaiting, the modal would mount with the
              // window-prorated `proj` as initial values, and a Save without
              // changes would overwrite the monthly target with prorated
              // numbers (bug Pat caught 2026-05-11).
              let raw: Projection | null = null;
              try {
                const r = await fetch(`/api/main/ai-funnel/projections?month_year=${monthYear}`);
                const j = await r.json();
                if (j.projection) raw = j.projection as Projection;
              } catch { /* fall back to proj */ }
              setEditorProj(raw);
              setEditing(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-cyan-900/30 border border-cyan-700/50 hover:bg-cyan-800/40 rounded-md text-xs text-cyan-200 hover:text-white"
          >
            <Pencil size={12} /> Edit projections — {monthLabel}
          </button>
        </div>
      </div>

      {/* Headline strip */}
      {data && projDerived && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <HeadlineCard label="Cash Collected" actual={data.summary.totalCashCollected} projection={projDerived.totalCash} kind="money" />
          <HeadlineCard label="Ad Spend" actual={data.summary.adSpend} projection={proj?.ad_spend ?? 0} kind="money" lowerIsBetter />
          <HeadlineCard label="ROAS (Cash)" actual={data.summary.roasCash} projection={projDerived.roasCash} kind="ratio" />
          <HeadlineCard label="Marketing Margin" actual={data.summary.marketingContributionMargin} projection={projDerived.netProfit} kind="money" />
        </div>
      )}

      {loading && !data && (
        <div className="text-gray-400 text-sm flex items-center gap-2 py-8">
          <Loader2 size={14} className="animate-spin" /> Loading funnel…
        </div>
      )}
      {err && <div className="text-rose-300 text-sm">Failed to load: {err}</div>}

      {biggestConstraint && (
        <div className="bg-rose-900/25 border border-rose-700/50 border-l-4 border-l-rose-500 rounded-xl px-4 py-3 flex items-start gap-3">
          <div className="text-rose-300 text-xs uppercase tracking-wider font-bold pt-0.5">Biggest Constraint</div>
          <div className="text-sm text-white flex-1">
            <span className="font-bold text-rose-200">{biggestConstraint.label}</span> is{' '}
            <span className="font-bold text-rose-200">{Math.round(biggestConstraint.pctOff * 100)}%</span> off pace
            <span className="text-gray-400"> · {biggestConstraint.deltaLabel}</span>
          </div>
        </div>
      )}

      {data?.dataQuality && data.dataQuality.closedAudits > 0 && data.dataQuality.closedAuditsUnlinked > 0 && (
        <div className="bg-amber-900/20 border border-amber-700/50 rounded-xl px-4 py-2 text-xs text-amber-200">
          ⚠ {data.dataQuality.closedAuditsUnlinked} of {data.dataQuality.closedAudits} closed audits couldn't link to a t06 deal —
          build cash for those falls back to t30 values. Most common cause: closer used a different email in #new-clients than the audit form.
        </div>
      )}

      {data?.unattributedDeposits && data.unattributedDeposits.length > 0 && (
        <AttributionReviewPanel
          rows={data.unattributedDeposits}
          onChanged={refetch}
        />
      )}

      {data && proj && projDerived && (
        <CardShell
          title="Actuals vs Projection"
          subtitle={
            pacedThroughToday
              ? `Projections show "pace through ${effectiveTo ?? 'today'}" — your monthly targets prorated by days elapsed. Variance answers "are we on pace today?", not "did we hit EOM."`
              : windowSpansMonths
                ? `Projections prorate across the months your window covers. Edit changes the underlying monthly projection for ${monthLabel}.`
                : 'Projection inputs come from the Edit Projections modal. Variance = Actual − Projection.'
          }
          cardId="ai-funnel:vs"
          headerExtra={
            <div className="flex items-center gap-3 text-[10px] text-gray-400">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-900/30 border border-emerald-900/60" />
                <span>Source / manual input</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-gray-800/50 border border-gray-700" />
                <span>Auto-calculated</span>
              </div>
            </div>
          }
        >
          {/* Pat 2026-05-12: sticky column headers. THREE things needed:
              1. table → border-separate border-spacing-0 (sticky doesn't
                 work inside default border-collapse tables)
              2. sticky top-0 on each <th>, not on <thead> (browsers
                 unreliably handle sticky on section/row elements)
              3. NO overflow-x-auto wrapper — overflow-x:auto forces
                 overflow-y:auto per CSS spec, which creates a new scroll
                 context and the sticky anchors to that div's top instead
                 of the viewport's. The previous wrapper killed sticky. */}
          <div>
            <table className="w-full border-separate border-spacing-0">
              <thead>
                <tr className="text-[11px] uppercase tracking-wider text-gray-400 font-bold">
                  <th className="sticky top-[88px] z-20 px-4 py-2.5 text-left border-b border-r border-gray-700 bg-[#0f1115]">Metric</th>
                  <th className="sticky top-[88px] z-20 px-4 py-2.5 text-right border-b border-r border-gray-700 bg-[#0f1115]">Projection</th>
                  <th className="sticky top-[88px] z-20 px-4 py-2.5 text-right border-b border-r border-gray-700 bg-[#0f1115]">Actual</th>
                  <th className="sticky top-[88px] z-20 px-4 py-2.5 text-right border-b border-r border-gray-700 bg-[#0f1115]">Variance</th>
                  <th className="sticky top-[88px] z-20 px-4 py-2.5 text-left border-b border-gray-700 bg-[#0f1115]">Notes</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const ovs = data.actualOverrides ?? {};
                  const isOv = (k: string) => k in ovs;
                  const rowProps = (projField: keyof Projection | undefined, actKey: string | undefined) => ({
                    projectionField: projField,
                    actualKey: actKey,
                    monthYear,
                    isOverridden: actKey ? isOv(actKey) : false,
                    onChange: () => refetch(),
                  });
                  return (
                    <>
                      {/* Pat 2026-05-17 (Rule 4): plausible-range banner.
                          Renders above the table when CAC is wildly off so
                          the May 17 incident pattern ($1,148 vs $208) can't
                          slip past without context. */}
                      <MetricRangeWarning
                        metricKey="ai_funnel_cac_paid_meta"
                        value={data.ads.costPerBookedCall}
                        variant="banner"
                      />
                      <VarianceRow sectionHeader label="Top of Funnel — Ads → Leads → Bookings" projected={null} actual={null} kind="count" monthYear={monthYear} />
                      <VarianceRow rowKind="input"   label="Ad Spend"            projected={proj.ad_spend}                 actual={data.summary.adSpend}            kind="money"       lowerIsBetter  notes="Meta spend on AI Installation campaigns — excludes campaigns matching 'event', 'hiring', or 'ai specialist'" {...rowProps('ad_spend', 'ad_spend')} />
                      <VarianceRow rowKind="input"   label="Total Leads"         projected={proj.total_leads}              actual={data.ads.leads}                  kind="count"       notes="t01_leads WHERE offer = 'AI Installation'" {...rowProps('total_leads', 'total_leads')} />
                      <VarianceRow rowKind="derived" label="Cost Per Lead"       projected={projDerived.costPerLead}       actual={data.ads.costPerLead}            kind="money_cents" lowerIsBetter  notes="Ad spend / leads" {...rowProps(undefined, 'cost_per_lead')} />
                      <VarianceRow rowKind="input"   label="Calls Scheduled"     projected={proj.booked_calls}             actual={data.ads.bookedCalls}            kind="count"       notes="t03_bookings where date_created falls in window — aligns with ad spend so Cost Per Booked Call is mathematically valid. Pat 2026-05-18: renamed from 'Booked Calls' to disambiguate from the Call 1 row below (which uses date_booked_for not date_created)." {...rowProps('booked_calls', 'booked_calls')} />
                      <VarianceRow rowKind="derived" label="Lead → Book Rate"    projected={projDerived.leadToBook}        actual={data.ads.leadToBookRate}         kind="percent"     notes="Booked / leads" {...rowProps(undefined, 'lead_to_book_rate')} />
                      <VarianceRow rowKind="derived" label="Cost Per Booked Call" projected={projDerived.costPerBookedCall} actual={data.ads.costPerBookedCall}     kind="money_cents" lowerIsBetter  notes="Ad spend / booked calls" {...rowProps(undefined, 'cost_per_booked_call')} />

                      <VarianceRow sectionHeader label="Call 1 — Audit Call" projected={null} actual={null} kind="count" monthYear={monthYear} />
                      <VarianceRow rowKind="input"   label="Calls Held (this window)" projected={null} actual={data.call1.callsInPast} kind="count" notes="t03 rows where date_booked_for falls in window AND is in the past — this is the denominator for Show Rate / Cancel Rate below. Differs from 'Calls Scheduled' above because that uses date_created; this uses date_booked_for. Bookings created last month for calls held this month count here, not above. Click to drill in." {...rowProps(undefined, 'calls_in_past')} onLabelClick={() => toggleDrill('All')} isDrilledOpen={drilledStatus === 'All'} />
                      <InlineDrillRow status="All" drilledStatus={drilledStatus} rows={data.call1.pastBookingsList} onClose={() => setDrilledStatus(null)} onChanged={refetch} />
                      <VarianceRow rowKind="input"   label="Showed Calls"        projected={proj.showed_calls}             actual={data.call1.showed}               kind="count"       notes="Calls in past with status=Showed — click to see who" {...rowProps('showed_calls', 'showed_calls')} onLabelClick={() => toggleDrill('Showed')} isDrilledOpen={drilledStatus === 'Showed'} />
                      <InlineDrillRow status="Showed" drilledStatus={drilledStatus} rows={data.call1.pastBookingsList} onClose={() => setDrilledStatus(null)} onChanged={refetch} />
                      <VarianceRow rowKind="input"   label="No Showed Calls"     projected={null}                          actual={data.call1.noShowed}             kind="count"       lowerIsBetter  notes="Calls in past with status=No Showed — click to see who" {...rowProps(undefined, 'no_showed')} onLabelClick={() => toggleDrill('No Showed')} isDrilledOpen={drilledStatus === 'No Showed'} />
                      <InlineDrillRow status="No Showed" drilledStatus={drilledStatus} rows={data.call1.pastBookingsList} onClose={() => setDrilledStatus(null)} onChanged={refetch} />
                      <VarianceRow rowKind="input"   label="Cancelled Calls"     projected={null}                          actual={data.call1.cancelled}            kind="count"       lowerIsBetter  notes="Calls in past with status=Cancelled — click to see who" {...rowProps(undefined, 'cancelled')} onLabelClick={() => toggleDrill('Cancelled')} isDrilledOpen={drilledStatus === 'Cancelled'} />
                      <InlineDrillRow status="Cancelled" drilledStatus={drilledStatus} rows={data.call1.pastBookingsList} onClose={() => setDrilledStatus(null)} onChanged={refetch} />
                      <VarianceRow rowKind="input"   label="Needs Review Calls"  projected={null}                          actual={data.call1.needsReview}          kind="count"       lowerIsBetter  notes="Past calls awaiting status — click to update inline" {...rowProps(undefined, 'needs_review')} onLabelClick={() => toggleDrill('Needs Review')} isDrilledOpen={drilledStatus === 'Needs Review'} />
                      <InlineDrillRow status="Needs Review" drilledStatus={drilledStatus} rows={data.call1.pastBookingsList} onClose={() => setDrilledStatus(null)} onChanged={refetch} />
                      <VarianceRow rowKind="derived" label="Call Show Rate"      projected={projDerived.showRate}          actual={data.call1.showRate}             kind="percent"     notes="Showed / (Showed + No Showed + Cancelled + Needs Review). Rescheduled excluded. Click to break down by closer." {...rowProps(undefined, 'call_show_rate')} onLabelClick={() => setShowRateClosersOpen(o => !o)} isDrilledOpen={showRateClosersOpen} />
                      {showRateClosersOpen && data.closersCall1Breakdown && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            <ShowRateClosersPanel rows={data.closersCall1Breakdown} onClose={() => setShowRateClosersOpen(false)} />
                          </td>
                        </tr>
                      )}
                      <VarianceRow rowKind="derived" label="Cancellation Rate"     projected={null}                          actual={data.call1.cancelRate}           kind="percent" lowerIsBetter  notes="Cancelled / (Showed + No Showed + Cancelled + Needs Review). Same denominator as Show Rate. Click to break down by closer." {...rowProps(undefined, 'cancel_rate')} onLabelClick={() => setCancelRateClosersOpen(o => !o)} isDrilledOpen={cancelRateClosersOpen} />
                      {cancelRateClosersOpen && data.closersCall1Breakdown && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            <CancelRateClosersPanel rows={data.closersCall1Breakdown} onClose={() => setCancelRateClosersOpen(false)} />
                          </td>
                        </tr>
                      )}
                      <VarianceRow rowKind="derived" label="Cost Per Showed Call" projected={projDerived.costPerShowedCall} actual={data.call1.costPerShowedCall}   kind="money_cents" lowerIsBetter  notes="Ad spend / showed. Unit economics of getting a prospect into a live audit." {...rowProps(undefined, 'cost_per_showed_call')} />
                      <VarianceRow rowKind="input"   label="Audit Deposits Sold" projected={proj.audit_deposits_sold}      actual={data.call1.auditDepositsSold}    kind="count"       notes="Rows in t30_ai_roi_audits in window — click to drill in" {...rowProps('audit_deposits_sold', 'audit_deposits_sold')} onLabelClick={() => setAuditsDrillOpen(o => !o)} isDrilledOpen={auditsDrillOpen} />
                      {auditsDrillOpen && data.call1.auditsList && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            <AuditDrillPanel rows={data.call1.auditsList} onClose={() => setAuditsDrillOpen(false)} />
                          </td>
                        </tr>
                      )}
                      <VarianceRow rowKind="input"   label="Deposits Refunded"   projected={null}                          actual={data.call1.depositsRefundedAmount} kind="money" lowerIsBetter notes={`${data.call1.depositsRefundedCount} audit${data.call1.depositsRefundedCount === 1 ? '' : 's'} refunded (non-Closed t30 with t07 refund). Deducted from Deposit Cash below.`} {...rowProps(undefined, 'deposits_refunded_amount')} onLabelClick={() => setRefundsDrillOpen(o => !o)} isDrilledOpen={refundsDrillOpen} />
                      {refundsDrillOpen && data.call1.depositsRefundedList && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            <RefundsDrillPanel rows={data.call1.depositsRefundedList} onClose={() => setRefundsDrillOpen(false)} />
                          </td>
                        </tr>
                      )}
                      <VarianceRow rowKind="derived" label="Audit Deposit Close Rate" projected={projDerived.depositCloseRate} actual={data.call1.depositCloseRate} kind="percent"     notes="Deposits / showed calls. Click to break down by closer." {...rowProps(undefined, 'deposit_close_rate')} onLabelClick={() => setDepositCloseClosersOpen(o => !o)} isDrilledOpen={depositCloseClosersOpen} />
                      {depositCloseClosersOpen && data.closersDepositBreakdown && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            <DepositCloseClosersPanel rows={data.closersDepositBreakdown} onClose={() => setDepositCloseClosersOpen(false)} />
                          </td>
                        </tr>
                      )}
                      <VarianceRow rowKind="input"   label="Deposit Cash"        projected={projDerived.depositCash}       actual={data.call1.depositCash}          kind="money"       notes={`Gross deposit cash net of refunds. Gross = $${(data.call1.depositCashGross ?? data.call1.depositCash).toLocaleString()}, refunded = $${data.call1.depositsRefundedAmount.toLocaleString()}.`} {...rowProps(undefined, 'deposit_cash')} />
                      <VarianceRow rowKind="input"   label="Avg Deposit Price"   projected={proj.avg_deposit_price}        actual={data.call1.avgDepositPrice}      kind="money_cents" notes="Mean deposit amount" {...rowProps('avg_deposit_price', 'avg_deposit_price')} />

                      <VarianceRow sectionHeader label="Call 2 — Full Build" projected={null} actual={null} kind="count" monthYear={monthYear} />
                      <VarianceRow rowKind="input"   label="Onboarding Calls Booked"  projected={proj.audit_deposits_sold}      actual={data.call2.onboardingCallsBooked}  kind="count"   notes="Calendly: Pro Plan AI Build Onboarding event type, paid-AI invitees, status=active. Projection assumes 1:1 with deposits sold." {...rowProps(undefined, 'onboarding_calls_booked')} />
                      <VarianceRow rowKind="input"   label="Onboarding Calls Attended" projected={proj.onboarding_calls_attended} actual={data.call2.onboardingCallsAttended} kind="count" notes="Calendly booking with matching Fathom recording within ±36h OR manually marked Showed." {...rowProps('onboarding_calls_attended', 'onboarding_calls_attended')} />
                      <VarianceRow rowKind="input"   label="Onboarding Needs Review"  projected={null}                          actual={data.call2.onboardingNeedsReview}   kind="count"   lowerIsBetter  notes="Past onboarding bookings with no Fathom match — click to manually mark Showed / No Showed / Cancelled / Rescheduled" {...rowProps(undefined, 'onboarding_needs_review')} onLabelClick={() => setOnboardingReviewDrillOpen(o => !o)} isDrilledOpen={onboardingReviewDrillOpen} />
                      {onboardingReviewDrillOpen && data.call2.onboardingBookingsList && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            <OnboardingReviewPanel rows={data.call2.onboardingBookingsList} onClose={() => setOnboardingReviewDrillOpen(false)} onChanged={refetch} />
                          </td>
                        </tr>
                      )}
                      <VarianceRow rowKind="derived" label="Onboarding Show Rate"     projected={projDerived.onboardingShowRate} actual={data.call2.onboardingShowRate}      kind="percent" notes="Attended / (Attended + No Showed + Cancelled + Needs Review). Rescheduled and Pending future bookings excluded." {...rowProps(undefined, 'onboarding_show_rate')} />
                      <VarianceRow rowKind="input"   label="Full Builds Closed"  projected={proj.full_builds_closed}       actual={data.call2.fullBuildsClosed}     kind="count"       notes="t30_ai_roi_audits WHERE status='Closed' AND date_closed in window — click to see who" {...rowProps('full_builds_closed', 'full_builds_closed')} onLabelClick={() => setFullBuildsDrillOpen(o => !o)} isDrilledOpen={fullBuildsDrillOpen} />
                      {fullBuildsDrillOpen && data.call2.buildsClosedList && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            <FullBuildsDrillPanel rows={data.call2.buildsClosedList} onClose={() => setFullBuildsDrillOpen(false)} />
                          </td>
                        </tr>
                      )}
                      <VarianceRow rowKind="derived" label="Full Build Close Rate" projected={projDerived.buildCloseRate}  actual={data.call2.fullBuildCloseRate}   kind="percent"     notes="Builds closed / onboarding attended. Click to break down close rate + cash per call by closer." {...rowProps(undefined, 'full_build_close_rate')} onLabelClick={() => setCloseRateClosersOpen(o => !o)} isDrilledOpen={closeRateClosersOpen} />
                      {closeRateClosersOpen && data.closersCall2Breakdown && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            <CloseRateClosersPanel rows={data.closersCall2Breakdown} onClose={() => setCloseRateClosersOpen(false)} />
                          </td>
                        </tr>
                      )}
                      <VarianceRow rowKind="derived" label="Total Cash Collected" projected={projDerived.buildUpfrontCash + (projDerived.depositCash * (projDerived.buildCloseRate / 100))} actual={data.call2.buildCashIncludingDeposit} kind="money" notes="Total cash from closed builds — includes deposit they already paid. SUM(t06.cash_collected) for paid-AI closes in window." {...rowProps(undefined, 'build_cash_total')} />
                      <VarianceRow rowKind="derived" label="Total Contracted Value" projected={projDerived.totalContractValue} actual={data.call2.totalContractValue} kind="money" notes="Sum of contract values across paid-AI closed builds in window. SUM(t06.contracted_revenue)." {...rowProps(undefined, 'total_contract_value_builds')} />
                      <VarianceRow rowKind="input"   label="Avg Full Build Price" projected={proj.avg_full_build_price}    actual={data.call2.avgBuildPrice}        kind="money"       notes="Total contracted value / builds closed" {...rowProps('avg_full_build_price', 'avg_full_build_price')} />
                      <VarianceRow rowKind="input"   label="Avg Sales Cycle Length" projected={null}                       actual={data.call2.avgSalesCycleDays}    kind="days"        lowerIsBetter  notes="Mean days from lead opt-in (t01_leads.date — earliest record of them entering the CRM) to full build closed (t30.date_closed). Falls back to audit_date if no t01 row exists." {...rowProps(undefined, 'avg_sales_cycle_days')} />

                      <VarianceRow sectionHeader label="Revenue" projected={null} actual={null} kind="count" monthYear={monthYear} />
                      <VarianceRow rowKind="derived" label="Total Cash Collected" projected={projDerived.totalCash}         actual={data.summary.totalCashCollected} kind="money"       notes="Deposit cash + build upfront cash" {...rowProps(undefined, 'total_cash_collected')} />
                      <VarianceRow rowKind="derived" label="Total Contract Value" projected={projDerived.totalContractValue + projDerived.paymentPlanAR} actual={data.summary.totalContractValue} kind="money" notes="Cash + payment plan AR" {...rowProps(undefined, 'total_contract_value')} />

                      <VarianceRow sectionHeader label="Costs" projected={null} actual={null} kind="count" monthYear={monthYear} />
                      <VarianceRow rowKind="input"   label="Refunds"             projected={0}                             actual={data.summary.refundsTotal}       kind="money"       lowerIsBetter  notes="t07 payment_type='refund' for any AI prospect email — subtracted from cash" {...rowProps(undefined, 'refunds_total')} />
                      <VarianceRow rowKind="derived" label="Sales Team Comp"     projected={projDerived.salesComp}         actual={data.summary.salesTeamComp}      kind="money"       lowerIsBetter  notes={`${proj.sales_team_comp_pct}% of cash collected (placeholder — real comp is 10% per payment, varies by deposit/upfront/plan)`} {...rowProps(undefined, 'sales_team_comp')} />
                      <VarianceRow rowKind="derived" label="Total Costs"         projected={projDerived.totalCosts}        actual={data.summary.totalCosts}         kind="money"       lowerIsBetter  notes="Ad spend + commission" {...rowProps(undefined, 'total_costs')} />

                      <VarianceRow sectionHeader label="Profit & Efficiency" projected={null} actual={null} kind="count" monthYear={monthYear} />
                      <VarianceRow rowKind="derived" label="ROAS (Cash)"         projected={projDerived.roasCash}          actual={data.summary.roasCash}           kind="ratio"       notes="Cash / ad spend" {...rowProps(undefined, 'roas_cash')} />
                      <VarianceRow rowKind="derived" label="ROAS (Contract Value)" projected={projDerived.roasContract}    actual={data.summary.roasContractValue}  kind="ratio"       notes="Contract value / ad spend" {...rowProps(undefined, 'roas_contract_value')} />
                      <VarianceRow rowKind="derived" label="Net Margin"          projected={projDerived.netMargin}         actual={data.summary.netMarginPct}       kind="percent"     notes="Net profit / cash" {...rowProps(undefined, 'net_margin_pct')} />
                      <VarianceRow rowKind="derived" label="Cost Per Deposit"    projected={projDerived.costPerDeposit}    actual={data.summary.costPerDeposit}     kind="money_cents" lowerIsBetter  notes="Ad spend / deposits sold" {...rowProps(undefined, 'cost_per_deposit')} />
                      <VarianceRow rowKind="derived" label="Cost Per Full Build" projected={projDerived.costPerFullBuild}  actual={data.summary.costPerFullBuild}   kind="money_cents" lowerIsBetter  notes="Ad spend / builds closed" {...rowProps(undefined, 'cost_per_full_build')} />
                      <VarianceRow rowKind="derived" label="Cash Per Call" projected={projDerived.avgCashPerShowedCall} actual={data.summary.avgCashPerShowedCall} kind="money_cents" notes="Total cash collected / showed calls. How much revenue your sales team produces per Call 1 audit that actually happens." {...rowProps(undefined, 'avg_cash_per_showed_call')} />
                    </>
                  );
                })()}
              </tbody>
            </table>
          </div>

          {Object.keys(data.statusPipeline).length > 0 && (
            <div className="border-t border-gray-800 px-4 py-3">
              <div className="text-[11px] uppercase tracking-wider text-gray-400 font-bold mb-2">Audit Pipeline — Current Status Distribution</div>
              <div className="flex flex-wrap gap-2">
                {Object.entries(data.statusPipeline).sort((a, b) => b[1] - a[1]).map(([status, count]) => (
                  <div key={status} className="bg-black/30 border border-gray-700 rounded-md px-3 py-1.5">
                    <div className="text-[10px] uppercase tracking-wider text-gray-400">{status}</div>
                    <div className="text-base font-bold text-white tabular-nums">{fmtNum(count)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardShell>
      )}

      {editing && (editorProj || proj) && (
        <EditModal
          initial={(editorProj || proj)!}
          monthLabel={monthLabel}
          onClose={() => { setEditing(false); setEditorProj(null); }}
          onSaved={() => { setEditing(false); setEditorProj(null); refetch(); }}
        />
      )}
    </div>
  );
}

// Attribution Review panel — surfaces AI audit deposits in the current
// window whose t01_leads row doesn't pass the strict paid-FB-AI filter
// (and haven't been manually classified yet). Pat taps [Paid AI] to
// add the lead to the paid-AI pool, or [Organic] to dismiss it from the
// queue. Both write to t16_overrides table_name='paid_ai_override'.
//
// 'Paid AI' bumps the funnel counts on next refresh. 'Organic' just
// stops the row from nagging — it does NOT add the lead to any count.
function AttributionReviewPanel({
  rows, onChanged,
}: {
  rows: Array<{
    audit_id: string;
    lead_id: string | null;
    client_name: string | null;
    email: string | null;
    audit_date: string;
    deposit: number | null;
    status: string | null;
  }>;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function classify(row: { audit_id: string; email: string | null }, classification: 'paid_ai' | 'organic') {
    if (!row.email) {
      setError(`No email on audit ${row.audit_id} — can't tag.`);
      return;
    }
    setBusy(row.audit_id);
    setError(null);
    try {
      const res = await fetch('/api/main/ai-funnel/attribution', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: row.email,
          classification,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        setError(`Failed to tag ${row.email}: ${j.error || res.statusText}`);
        return;
      }
      onChanged();
    } catch (e) {
      setError(`Network error tagging ${row.email}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="bg-amber-900/20 border-2 border-amber-600/60 rounded-xl px-4 py-3">
      <div className="flex items-center justify-between mb-1">
        <div className="text-amber-200 font-bold text-sm inline-flex items-center gap-2">
          <span className="text-base">⚠</span>
          {rows.length} AI deposit{rows.length === 1 ? '' : 's'} awaiting attribution review
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(c => !c)}
          className="text-xs text-amber-300 hover:text-white px-2 py-0.5 rounded hover:bg-amber-900/40"
        >
          {collapsed ? 'Show' : 'Hide'}
        </button>
      </div>
      {!collapsed && (
        <>
          <div className="text-[11px] text-amber-200/80 mb-3 leading-relaxed">
            These t30 deposits have an AI audit on file but their t01 lead doesn't pass the paid-FB-AI filter
            (source is Unknown / YouTube / IG, or campaign_name is empty). Tag each one so the funnel can count it correctly.
            <br />
            <span className="text-amber-300 font-semibold">[Paid AI]</span> → adds to "Audit Deposits Sold."{' '}
            <span className="text-amber-300 font-semibold">[Organic]</span> → just dismisses (does NOT count).
          </div>
          {error && (
            <div className="bg-rose-900/40 border border-rose-600 rounded px-3 py-2 mb-3 text-xs text-rose-100">
              ⚠ {error}
            </div>
          )}
          <table className="w-full">
            <tbody>
              {rows.map(r => (
                <tr key={r.audit_id} className="border-b border-amber-700/20 last:border-0">
                  <td className="py-2 pr-3 text-xs whitespace-nowrap text-amber-200/70">
                    {r.audit_date ? r.audit_date.slice(0, 10) : '—'}
                  </td>
                  <td className="py-2 pr-3 text-sm text-white font-medium">
                    {r.client_name || '(no name)'}
                    <span className="text-[10px] text-amber-200/50 ml-2">{r.email}</span>
                  </td>
                  <td className="py-2 pr-3 text-xs tabular-nums text-amber-200 whitespace-nowrap">
                    ${(r.deposit ?? 0).toLocaleString()}
                  </td>
                  <td className="py-2 pr-3 text-[10px] uppercase tracking-wider text-amber-200/60 whitespace-nowrap">
                    {r.status}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={busy === r.audit_id}
                      onClick={() => classify(r, 'paid_ai')}
                      className="ml-1.5 text-[10px] uppercase tracking-wider font-bold px-2.5 py-1 rounded border text-emerald-100 bg-emerald-900/40 border-emerald-600/60 hover:bg-emerald-800/60 disabled:opacity-40"
                    >
                      {busy === r.audit_id ? '…' : '+ Paid AI'}
                    </button>
                    <button
                      type="button"
                      disabled={busy === r.audit_id}
                      onClick={() => classify(r, 'organic')}
                      className="ml-1.5 text-[10px] uppercase tracking-wider font-bold px-2.5 py-1 rounded border text-gray-200 bg-gray-800/50 border-gray-600 hover:bg-gray-700/60 disabled:opacity-40"
                    >
                      − Organic
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

// Drill panel for Onboarding Needs Review — past Calendly bookings
// where Fathom didn't auto-detect attendance. Pat clicks Showed /
// No Showed / Cancelled / Rescheduled to manually classify; the override
// hits POST /api/main/ai-funnel/onboarding-status.
function OnboardingReviewPanel({
  rows, onClose, onChanged,
}: {
  rows: Array<{
    event_uri: string;
    invitee_name: string; invitee_email: string;
    start_time: string;
    classification: 'Showed' | 'No Showed' | 'Cancelled' | 'Rescheduled' | 'Needs Review' | 'Pending' | 'Cancelled (by invitee)';
    auto_attended: boolean;
    manual_override: string | null;
  }>;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');

  const needsReview = useMemo(
    () => rows.filter(r => r.classification === 'Needs Review'),
    [rows],
  );

  async function setStatus(eventUri: string, status: string) {
    setBusy(eventUri);
    setError(null);
    try {
      const res = await fetch('/api/main/ai-funnel/onboarding-status', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ event_uri: eventUri, status }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        setError(`Failed: ${j.error || res.statusText}`);
        return;
      }
      onChanged();
    } catch (e) {
      setError(`Network error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }

  async function copyList() {
    const header = ['Booked Time', 'Name', 'Email'].join('\t');
    const lines = needsReview.map(r => [
      r.start_time ? r.start_time.slice(0, 16).replace('T', ' ') : '',
      r.invitee_name || '',
      r.invitee_email || '',
    ].join('\t'));
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopyState('copied');
      setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('error');
      setTimeout(() => setCopyState('idle'), 2000);
    }
  }

  return (
    <div className="border-t border-amber-700/30 bg-amber-900/10 px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] uppercase tracking-wider font-bold text-amber-300">
          Onboarding Needs Review — {needsReview.length} {needsReview.length === 1 ? 'booking' : 'bookings'} awaiting status
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={copyList}
            disabled={needsReview.length === 0}
            className={`text-xs inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors disabled:opacity-40 ${
              copyState === 'copied' ? 'text-emerald-200 bg-emerald-900/40 border-emerald-600/60'
              : copyState === 'error' ? 'text-rose-200 bg-rose-900/40 border-rose-600/60'
              : 'text-gray-300 hover:text-white border-gray-600 hover:bg-black/30'
            }`}
          >
            {copyState === 'copied' ? '✓ Copied' : copyState === 'error' ? '✗ Failed' : 'Copy list'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/30"
          >
            <X size={11} /> Close
          </button>
        </div>
      </div>
      <div className="text-[10px] text-gray-400 mb-3">
        Past Calendly onboarding bookings whose attendance Fathom couldn't auto-detect. Click a status to record what actually happened — the override saves to Supabase and the Attended count + Show Rate refresh on next render.
      </div>
      {error && (
        <div className="bg-rose-900/40 border border-rose-600 rounded px-3 py-2 mb-3 text-xs text-rose-100">
          ⚠ {error}
        </div>
      )}
      {needsReview.length === 0 ? (
        <div className="text-xs text-gray-500 italic py-2">No onboarding bookings need review in this window.</div>
      ) : (
        <table className="w-full">
          <tbody>
            {needsReview.map(r => (
              <tr key={r.event_uri} className="border-b border-amber-700/20 last:border-0">
                <td className="py-2 pr-3 text-xs whitespace-nowrap text-amber-200/70">
                  {r.start_time ? r.start_time.slice(0, 10) : '—'}
                </td>
                <td className="py-2 pr-3 text-sm text-white font-medium">
                  {r.invitee_name || '(no name)'}
                  <span className="text-[10px] text-amber-200/50 ml-2">{r.invitee_email}</span>
                </td>
                <td className="py-2 text-right whitespace-nowrap">
                  {(['Showed', 'No Showed', 'Cancelled', 'Rescheduled'] as const).map(s => (
                    <button
                      key={s}
                      disabled={busy === r.event_uri}
                      onClick={() => setStatus(r.event_uri, s)}
                      className={`ml-1.5 text-[10px] uppercase tracking-wider font-semibold px-2 py-1 rounded border transition-colors disabled:opacity-40 ${
                        s === 'Showed'      ? 'text-emerald-200 bg-emerald-900/30 border-emerald-700/50 hover:bg-emerald-800/40' :
                        s === 'No Showed'   ? 'text-rose-200    bg-rose-900/30    border-rose-700/50    hover:bg-rose-800/40' :
                        s === 'Cancelled'   ? 'text-gray-200    bg-gray-800/50    border-gray-700        hover:bg-gray-700/50' :
                                              'text-amber-200   bg-amber-900/30   border-amber-700/50   hover:bg-amber-800/40'
                      }`}
                    >
                      {busy === r.event_uri ? '…' : s}
                    </button>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// Drill panel for Deposits Refunded — lists each refunded audit with
// the refund amount and refund date. Read-only.
function RefundsDrillPanel({
  rows, onClose,
}: {
  rows: Array<{
    audit_id: string; client_name: string | null; email: string | null;
    audit_date: string; deposit: number | null; status: string | null;
    refund_amount: number; refund_date: string | null;
  }>;
  onClose: () => void;
}) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  async function copyList() {
    const header = ['Audit Date', 'Refund Date', 'Client', 'Email', 'Deposit', 'Refund', 'Status'].join('\t');
    const lines = rows.map(r => [
      r.audit_date ? r.audit_date.slice(0, 10) : '',
      r.refund_date ? r.refund_date.slice(0, 10) : '',
      r.client_name || '',
      r.email || '',
      `$${(r.deposit ?? 0).toLocaleString()}`,
      `$${r.refund_amount.toLocaleString()}`,
      r.status || '',
    ].join('\t'));
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopyState('copied');
      setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('error');
      setTimeout(() => setCopyState('idle'), 2000);
    }
  }
  const total = rows.reduce((s, r) => s + r.refund_amount, 0);
  return (
    <div className="border-t border-rose-700/30 bg-rose-900/10 px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] uppercase tracking-wider font-bold text-rose-300">
          Deposits Refunded — {rows.length} {rows.length === 1 ? 'audit' : 'audits'} · ${total.toLocaleString()} total
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={copyList}
            disabled={rows.length === 0}
            className={`text-xs inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors disabled:opacity-40 ${
              copyState === 'copied'
                ? 'text-emerald-200 bg-emerald-900/40 border-emerald-600/60'
                : copyState === 'error'
                  ? 'text-rose-200 bg-rose-900/40 border-rose-600/60'
                  : 'text-gray-300 hover:text-white border-gray-600 hover:bg-black/30'
            }`}
          >
            {copyState === 'copied' ? '✓ Copied' : copyState === 'error' ? '✗ Failed' : 'Copy list'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/30"
          >
            <X size={11} /> Close
          </button>
        </div>
      </div>
      <div className="text-[10px] text-gray-400 mb-3">
        People who paid the audit deposit then decided not to move forward. Matched via t07 refund (email-first, with placeholder-email name fallback). Excludes refunds where the audit status = "Closed" (those are build refunds — shown in Costs).
      </div>
      {rows.length === 0 ? (
        <div className="text-xs text-gray-500 italic py-2">No deposit refunds in this window.</div>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-gray-500 border-b border-rose-700/20">
              <th className="text-left py-1.5 pr-3">Audit</th>
              <th className="text-left py-1.5 pr-3">Refund</th>
              <th className="text-left py-1.5 pr-3">Client</th>
              <th className="text-right py-1.5 pr-3">Deposit</th>
              <th className="text-right py-1.5 pr-3">Refunded</th>
              <th className="text-left py-1.5">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.audit_id} className="border-b border-rose-700/15 last:border-0">
                <td className="py-2 pr-3 text-xs text-gray-300 whitespace-nowrap">
                  {r.audit_date ? r.audit_date.slice(0, 10) : '—'}
                </td>
                <td className="py-2 pr-3 text-xs text-rose-200 whitespace-nowrap">
                  {r.refund_date ? r.refund_date.slice(0, 10) : '—'}
                </td>
                <td className="py-2 pr-3 text-sm text-white font-medium">
                  {r.client_name || '(no name)'}
                  <span className="text-[10px] text-gray-500 ml-2">{r.email}</span>
                </td>
                <td className="py-2 pr-3 text-sm tabular-nums text-gray-300 text-right whitespace-nowrap">
                  ${(r.deposit ?? 0).toLocaleString()}
                </td>
                <td className="py-2 pr-3 text-sm tabular-nums text-rose-200 font-semibold text-right whitespace-nowrap">
                  −${r.refund_amount.toLocaleString()}
                </td>
                <td className="py-2 text-[10px] uppercase tracking-wider text-gray-400 whitespace-nowrap">
                  {r.status || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// Drill panel for Full Builds Closed — lists each closed build with
// cash collected, contracted revenue, and remaining payment-plan AR.
// Read-only (closes are owned by Slack #new-clients + t06_deals_closed).
// Audit Deposit Close Rate per-closer drill panel (Pat 2026-05-12).
function DepositCloseClosersPanel({
  rows, onClose,
}: {
  rows: Array<{
    closer: string; label: string;
    showed: number; deposits: number;
    depositCloseRate: number;
  }>;
  onClose: () => void;
}) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  async function copyList() {
    const header = ['Closer', 'Showed Calls', 'Deposits', 'Deposit Close Rate'].join('\t');
    const lines = rows.map(r => [
      r.label, r.showed, r.deposits, `${r.depositCloseRate.toFixed(2)}%`,
    ].join('\t'));
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopyState('copied'); setTimeout(() => setCopyState('idle'), 2000);
    } catch { setCopyState('error'); setTimeout(() => setCopyState('idle'), 2000); }
  }
  return (
    <div className="border-t border-cyan-700/30 bg-cyan-900/10 px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] uppercase tracking-wider font-bold text-cyan-300">
          Audit Deposit Close Rate by closer — {rows.length} {rows.length === 1 ? 'closer' : 'closers'}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={copyList} disabled={rows.length === 0}
            className={`text-xs inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors disabled:opacity-40 ${
              copyState === 'copied' ? 'text-emerald-200 bg-emerald-900/40 border-emerald-600/60'
              : copyState === 'error' ? 'text-rose-200 bg-rose-900/40 border-rose-600/60'
              : 'text-gray-300 hover:text-white border-gray-600 hover:bg-black/30'
            }`}>{copyState === 'copied' ? '✓ Copied' : copyState === 'error' ? '✗ Failed' : 'Copy list'}</button>
          <button type="button" onClick={onClose} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/30">
            <X size={11} /> Close
          </button>
        </div>
      </div>
      <div className="text-[10px] text-gray-400 mb-3">
        Each row: deposits attributed to this closer (t30.closer, audit-date in window) divided by their Call 1 showed count.
      </div>
      {rows.length === 0 ? (
        <div className="text-xs text-gray-500 italic py-2">No closer-attributed deposits or showed calls in this window.</div>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-gray-500 border-b border-cyan-700/20">
              <th className="text-left py-1.5 pr-3">Closer</th>
              <th className="text-right py-1.5 pr-3">Showed Calls</th>
              <th className="text-right py-1.5 pr-3">Deposits</th>
              <th className="text-right py-1.5">Deposit Close Rate</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.closer} className="border-b border-cyan-700/15 last:border-0">
                <td className="py-2 pr-3 text-sm text-white font-medium">{r.label}<span className="text-[10px] text-gray-500 ml-2 font-mono">{r.closer}</span></td>
                <td className="py-2 pr-3 text-sm tabular-nums text-gray-300 text-right">{r.showed}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-cyan-200 font-semibold text-right">{r.deposits}</td>
                <td className="py-2 text-sm tabular-nums text-white font-semibold text-right">{r.depositCloseRate.toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// Cancellation Rate per-closer drill panel (Pat 2026-05-14).
// Same data as ShowRateClosersPanel but sorted by cancel rate desc
// (worst first) and the final column is Cancel Rate instead of Show Rate.
function CancelRateClosersPanel({
  rows, onClose,
}: {
  rows: Array<{
    closer: string; label: string;
    showed: number; noShowed: number; cancelled: number;
    rescheduled: number; needsReview: number;
    showRate: number;
    cancelRate: number;
  }>;
  onClose: () => void;
}) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const sorted = [...rows].sort((a, b) => b.cancelRate - a.cancelRate);
  async function copyList() {
    const header = ['Closer', 'Showed', 'No Showed', 'Cancelled', 'Needs Review', 'Rescheduled', 'Cancel Rate'].join('\t');
    const lines = sorted.map(r => [
      r.label, r.showed, r.noShowed, r.cancelled, r.needsReview, r.rescheduled,
      `${r.cancelRate.toFixed(2)}%`,
    ].join('\t'));
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopyState('copied'); setTimeout(() => setCopyState('idle'), 2000);
    } catch { setCopyState('error'); setTimeout(() => setCopyState('idle'), 2000); }
  }
  return (
    <div className="border-t border-rose-700/30 bg-rose-900/10 px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] uppercase tracking-wider font-bold text-rose-300">
          Cancellation Rate by closer — {sorted.length} {sorted.length === 1 ? 'closer' : 'closers'}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={copyList} disabled={sorted.length === 0}
            className={`text-xs inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors disabled:opacity-40 ${
              copyState === 'copied' ? 'text-emerald-200 bg-emerald-900/40 border-emerald-600/60'
              : copyState === 'error' ? 'text-rose-200 bg-rose-900/40 border-rose-600/60'
              : 'text-gray-300 hover:text-white border-gray-600 hover:bg-black/30'
            }`}>{copyState === 'copied' ? '✓ Copied' : copyState === 'error' ? '✗ Failed' : 'Copy list'}</button>
          <button type="button" onClick={onClose} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/30">
            <X size={11} /> Close
          </button>
        </div>
      </div>
      <div className="text-[10px] text-gray-400 mb-3">
        Cancelled ÷ (Showed + No Showed + Cancelled + Needs Review) per closer. Sorted worst-first.
      </div>
      {sorted.length === 0 ? (
        <div className="text-xs text-gray-500 italic py-2">No closer-attributed bookings in this window.</div>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-gray-500 border-b border-rose-700/20">
              <th className="text-left py-1.5 pr-3">Closer</th>
              <th className="text-right py-1.5 pr-3">Showed</th>
              <th className="text-right py-1.5 pr-3">No Showed</th>
              <th className="text-right py-1.5 pr-3">Cancelled</th>
              <th className="text-right py-1.5 pr-3">Needs Review</th>
              <th className="text-right py-1.5 pr-3">Rescheduled</th>
              <th className="text-right py-1.5">Cancel Rate</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map(r => (
              <tr key={r.closer} className="border-b border-rose-700/15 last:border-0">
                <td className="py-2 pr-3 text-sm text-white font-medium">{r.label}<span className="text-[10px] text-gray-500 ml-2 font-mono">{r.closer}</span></td>
                <td className="py-2 pr-3 text-sm tabular-nums text-emerald-200 text-right">{r.showed}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-rose-200 text-right">{r.noShowed}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-rose-300 font-semibold text-right">{r.cancelled}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-amber-200 text-right">{r.needsReview}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-gray-400 text-right">{r.rescheduled}</td>
                <td className="py-2 text-sm tabular-nums text-white font-semibold text-right">{r.cancelRate.toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// Show Rate per-closer drill panel (Pat 2026-05-12).
// Lists each closer with their Call 1 outcomes + show rate.
function ShowRateClosersPanel({
  rows, onClose,
}: {
  rows: Array<{
    closer: string; label: string;
    showed: number; noShowed: number; cancelled: number;
    rescheduled: number; needsReview: number;
    showRate: number;
  }>;
  onClose: () => void;
}) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  async function copyList() {
    const header = ['Closer', 'Showed', 'No Showed', 'Cancelled', 'Needs Review', 'Rescheduled', 'Show Rate'].join('\t');
    const lines = rows.map(r => [
      r.label, r.showed, r.noShowed, r.cancelled, r.needsReview, r.rescheduled,
      `${r.showRate.toFixed(2)}%`,
    ].join('\t'));
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopyState('copied'); setTimeout(() => setCopyState('idle'), 2000);
    } catch { setCopyState('error'); setTimeout(() => setCopyState('idle'), 2000); }
  }
  return (
    <div className="border-t border-rose-700/30 bg-rose-900/10 px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] uppercase tracking-wider font-bold text-rose-300">
          Call Show Rate by closer — {rows.length} {rows.length === 1 ? 'closer' : 'closers'}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={copyList} disabled={rows.length === 0}
            className={`text-xs inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors disabled:opacity-40 ${
              copyState === 'copied' ? 'text-emerald-200 bg-emerald-900/40 border-emerald-600/60'
              : copyState === 'error' ? 'text-rose-200 bg-rose-900/40 border-rose-600/60'
              : 'text-gray-300 hover:text-white border-gray-600 hover:bg-black/30'
            }`}>{copyState === 'copied' ? '✓ Copied' : copyState === 'error' ? '✗ Failed' : 'Copy list'}</button>
          <button type="button" onClick={onClose} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/30">
            <X size={11} /> Close
          </button>
        </div>
      </div>
      <div className="text-[10px] text-gray-400 mb-3">
        Each row groups this window&apos;s past paid-AI audit bookings by t03_bookings.closer_assigned. Same denominator as the headline rate.
      </div>
      {rows.length === 0 ? (
        <div className="text-xs text-gray-500 italic py-2">No closer-attributed bookings in this window.</div>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-gray-500 border-b border-rose-700/20">
              <th className="text-left py-1.5 pr-3">Closer</th>
              <th className="text-right py-1.5 pr-3">Showed</th>
              <th className="text-right py-1.5 pr-3">No Showed</th>
              <th className="text-right py-1.5 pr-3">Cancelled</th>
              <th className="text-right py-1.5 pr-3">Needs Review</th>
              <th className="text-right py-1.5 pr-3">Rescheduled</th>
              <th className="text-right py-1.5">Show Rate</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.closer} className="border-b border-rose-700/15 last:border-0">
                <td className="py-2 pr-3 text-sm text-white font-medium">{r.label}<span className="text-[10px] text-gray-500 ml-2 font-mono">{r.closer}</span></td>
                <td className="py-2 pr-3 text-sm tabular-nums text-emerald-200 text-right">{r.showed}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-rose-200 text-right">{r.noShowed}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-gray-300 text-right">{r.cancelled}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-amber-200 text-right">{r.needsReview}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-gray-400 text-right">{r.rescheduled}</td>
                <td className="py-2 text-sm tabular-nums text-white font-semibold text-right">{r.showRate.toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// Close Rate per-closer drill panel (Pat 2026-05-12).
// Close Rate + Cash Per Call per closer.
function CloseRateClosersPanel({
  rows, onClose,
}: {
  rows: Array<{
    closer: string; label: string;
    showed: number;
    closed: number; cashCollected: number;
    closeRate: number;
    cashPerCall: number;
  }>;
  onClose: () => void;
}) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  async function copyList() {
    const header = ['Closer', 'Onboarding Attended', 'Closes', 'Close Rate', 'Cash Collected', 'Cash Per Call'].join('\t');
    const lines = rows.map(r => [
      r.label, r.showed, r.closed,
      `${r.closeRate.toFixed(2)}%`,
      `$${r.cashCollected.toLocaleString()}`,
      `$${Math.round(r.cashPerCall).toLocaleString()}`,
    ].join('\t'));
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopyState('copied'); setTimeout(() => setCopyState('idle'), 2000);
    } catch { setCopyState('error'); setTimeout(() => setCopyState('idle'), 2000); }
  }
  return (
    <div className="border-t border-emerald-700/30 bg-emerald-900/10 px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] uppercase tracking-wider font-bold text-emerald-300">
          Full Build Close Rate by closer — {rows.length} {rows.length === 1 ? 'closer' : 'closers'}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={copyList} disabled={rows.length === 0}
            className={`text-xs inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors disabled:opacity-40 ${
              copyState === 'copied' ? 'text-emerald-200 bg-emerald-900/40 border-emerald-600/60'
              : copyState === 'error' ? 'text-rose-200 bg-rose-900/40 border-rose-600/60'
              : 'text-gray-300 hover:text-white border-gray-600 hover:bg-black/30'
            }`}>{copyState === 'copied' ? '✓ Copied' : copyState === 'error' ? '✗ Failed' : 'Copy list'}</button>
          <button type="button" onClick={onClose} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/30">
            <X size={11} /> Close
          </button>
        </div>
      </div>
      <div className="text-[10px] text-gray-400 mb-3">
        Each row: closer&apos;s closes (t06.closer / t30.closer, normalized so &quot;Jordan Avery&quot; and &quot;jordan.avery@…&quot; merge) ÷ their onboarding attended (t30 audits with status past the audit-call stage, floored at their closes). Cash per call = closer&apos;s collected cash ÷ their onboarding attended.
      </div>
      {rows.length === 0 ? (
        <div className="text-xs text-gray-500 italic py-2">No closer-attributed activity in this window.</div>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-gray-500 border-b border-emerald-700/20">
              <th className="text-left py-1.5 pr-3">Closer</th>
              <th className="text-right py-1.5 pr-3">Onboarding Attended</th>
              <th className="text-right py-1.5 pr-3">Closes</th>
              <th className="text-right py-1.5 pr-3">Close Rate</th>
              <th className="text-right py-1.5 pr-3">Cash Collected</th>
              <th className="text-right py-1.5">Cash Per Call</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.closer} className="border-b border-emerald-700/15 last:border-0">
                <td className="py-2 pr-3 text-sm text-white font-medium">{r.label}<span className="text-[10px] text-gray-500 ml-2 font-mono">{r.closer}</span></td>
                <td className="py-2 pr-3 text-sm tabular-nums text-gray-300 text-right">{r.showed}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-emerald-200 font-semibold text-right">{r.closed}</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-white font-semibold text-right">{r.closeRate.toFixed(2)}%</td>
                <td className="py-2 pr-3 text-sm tabular-nums text-emerald-200 text-right">${r.cashCollected.toLocaleString()}</td>
                <td className="py-2 text-sm tabular-nums text-white font-semibold text-right">${Math.round(r.cashPerCall).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function FullBuildsDrillPanel({
  rows, onClose,
}: {
  rows: Array<{
    audit_id: string; client_name: string | null; email: string | null;
    date_closed: string | null;
    cash_collected: number; contracted_revenue: number; deposit: number;
    payment_plan_ar: number; deal_id: string | null;
  }>;
  onClose: () => void;
}) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  async function copyList() {
    const header = ['Close Date', 'Client', 'Email', 'Cash Collected', 'Contracted', 'AR Remaining'].join('\t');
    const lines = rows.map(r => [
      r.date_closed ? r.date_closed.slice(0, 10) : '',
      r.client_name || '',
      r.email || '',
      `$${r.cash_collected.toLocaleString()}`,
      `$${r.contracted_revenue.toLocaleString()}`,
      `$${r.payment_plan_ar.toLocaleString()}`,
    ].join('\t'));
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopyState('copied');
      setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('error');
      setTimeout(() => setCopyState('idle'), 2000);
    }
  }
  const totalCash = rows.reduce((s, r) => s + r.cash_collected, 0);
  const totalContracted = rows.reduce((s, r) => s + r.contracted_revenue, 0);
  return (
    <div className="border-t border-emerald-700/30 bg-emerald-900/10 px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] uppercase tracking-wider font-bold text-emerald-300">
          Full Builds Closed — {rows.length} {rows.length === 1 ? 'build' : 'builds'} · ${totalCash.toLocaleString()} cash · ${totalContracted.toLocaleString()} contracted
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={copyList}
            disabled={rows.length === 0}
            className={`text-xs inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors disabled:opacity-40 ${
              copyState === 'copied' ? 'text-emerald-200 bg-emerald-900/40 border-emerald-600/60'
              : copyState === 'error' ? 'text-rose-200 bg-rose-900/40 border-rose-600/60'
              : 'text-gray-300 hover:text-white border-gray-600 hover:bg-black/30'
            }`}
          >
            {copyState === 'copied' ? '✓ Copied' : copyState === 'error' ? '✗ Failed' : 'Copy list'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/30"
          >
            <X size={11} /> Close
          </button>
        </div>
      </div>
      <div className="text-[10px] text-gray-400 mb-3">
        Each row is a paid-AI t30 audit with status=Closed and date_closed in the window. Cash and contracted come from t06_deals_closed (joined by deal_id) with t30 fallback.
      </div>
      {rows.length === 0 ? (
        <div className="text-xs text-gray-500 italic py-2">No full builds closed in this window.</div>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-gray-500 border-b border-emerald-700/20">
              <th className="text-left py-1.5 pr-3">Closed</th>
              <th className="text-left py-1.5 pr-3">Client</th>
              <th className="text-right py-1.5 pr-3">Cash Collected</th>
              <th className="text-right py-1.5 pr-3">Contracted</th>
              <th className="text-right py-1.5">AR Remaining</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.audit_id} className="border-b border-emerald-700/15 last:border-0">
                <td className="py-2 pr-3 text-xs text-gray-300 whitespace-nowrap">
                  {r.date_closed ? r.date_closed.slice(0, 10) : '—'}
                </td>
                <td className="py-2 pr-3 text-sm text-white font-medium">
                  {r.client_name || '(no name)'}
                  <span className="text-[10px] text-gray-500 ml-2">{r.email}</span>
                </td>
                <td className="py-2 pr-3 text-sm tabular-nums text-emerald-200 font-semibold text-right whitespace-nowrap">
                  ${r.cash_collected.toLocaleString()}
                </td>
                <td className="py-2 pr-3 text-sm tabular-nums text-white text-right whitespace-nowrap">
                  ${r.contracted_revenue.toLocaleString()}
                </td>
                <td className="py-2 text-sm tabular-nums text-gray-400 text-right whitespace-nowrap">
                  ${r.payment_plan_ar.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// Drill panel for Audit Deposits Sold — lists the t30 rows behind the
// count. Read-only (no per-row action buttons) since the audits are
// owned by the closer-facing audit form, not the funnel page.
function AuditDrillPanel({
  rows, onClose,
}: {
  rows: Array<{
    id: string; client_name: string | null; email: string | null;
    audit_date: string; deposit: number | null; status: string | null;
  }>;
  onClose: () => void;
}) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  async function copyList() {
    const header = ['Audit Date', 'Client', 'Email', 'Deposit', 'Status'].join('\t');
    const lines = rows.map(r => [
      r.audit_date ? r.audit_date.slice(0, 10) : '',
      r.client_name || '',
      r.email || '',
      `$${(r.deposit ?? 0).toLocaleString()}`,
      r.status || '',
    ].join('\t'));
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopyState('copied');
      setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('error');
      setTimeout(() => setCopyState('idle'), 2000);
    }
  }
  return (
    <div className="border-t border-cyan-700/30 bg-cyan-900/10 px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] uppercase tracking-wider font-bold text-cyan-300">
          Audit Deposits Sold — {rows.length} {rows.length === 1 ? 'deposit' : 'deposits'} in window
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={copyList}
            disabled={rows.length === 0}
            className={`text-xs inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors disabled:opacity-40 ${
              copyState === 'copied'
                ? 'text-emerald-200 bg-emerald-900/40 border-emerald-600/60'
                : copyState === 'error'
                  ? 'text-rose-200 bg-rose-900/40 border-rose-600/60'
                  : 'text-gray-300 hover:text-white border-gray-600 hover:bg-black/30'
            }`}
          >
            {copyState === 'copied' ? '✓ Copied' : copyState === 'error' ? '✗ Failed' : 'Copy list'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/30"
          >
            <X size={11} /> Close
          </button>
        </div>
      </div>
      <div className="text-[10px] text-gray-400 mb-3">
        Sorted by audit date, newest first. Status reflects the current pipeline state of each audit.
      </div>
      {rows.length === 0 ? (
        <div className="text-xs text-gray-500 italic py-2">No audit deposits in this window.</div>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-gray-500 border-b border-cyan-700/20">
              <th className="text-left py-1.5 pr-3">Date</th>
              <th className="text-left py-1.5 pr-3">Client</th>
              <th className="text-right py-1.5 pr-3">Deposit</th>
              <th className="text-left py-1.5">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} className="border-b border-cyan-700/15 last:border-0">
                <td className="py-2 pr-3 text-xs text-gray-300 whitespace-nowrap">
                  {r.audit_date ? r.audit_date.slice(0, 10) : '—'}
                </td>
                <td className="py-2 pr-3 text-sm text-white font-medium">
                  {r.client_name || '(no name)'}
                  <span className="text-[10px] text-gray-500 ml-2">{r.email}</span>
                </td>
                <td className="py-2 pr-3 text-sm tabular-nums text-cyan-200 text-right whitespace-nowrap">
                  ${(r.deposit ?? 0).toLocaleString()}
                </td>
                <td className="py-2 text-[10px] uppercase tracking-wider text-gray-400 whitespace-nowrap">
                  {r.status || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// Wraps DrillDownPanel in a <tr><td colSpan={5}> so it can be slotted
// directly into the comparison table as a sibling row immediately after
// the row the user clicked. Renders nothing when not active.
function InlineDrillRow({
  status, drilledStatus, rows, onClose, onChanged,
}: {
  status: 'All' | 'Showed' | 'No Showed' | 'Cancelled' | 'Needs Review' | 'Rescheduled';
  drilledStatus: 'All' | 'Showed' | 'No Showed' | 'Cancelled' | 'Needs Review' | 'Rescheduled' | null;
  rows?: Array<{
    id: string; name: string | null; email: string | null;
    status: string | null;
    date_booked_for: string | null; closer_assigned: string | null;
  }>;
  onClose: () => void;
  onChanged: () => void;
}) {
  if (drilledStatus !== status || !rows) return null;
  return (
    <tr>
      <td colSpan={5} className="p-0">
        <DrillDownPanel status={status} rows={rows} onClose={onClose} onChanged={onChanged} />
      </td>
    </tr>
  );
}

// Drill-down panel — opens when Pat clicks any Call 1 status row.
// Lists the bookings underlying that row's count. Special-cases 'Needs
// Review' to add inline status-update buttons (Showed / No Showed /
// Cancelled / Rescheduled) that PATCH the t03_bookings row and refetch.
type DrillStatus = 'All' | 'Showed' | 'No Showed' | 'Cancelled' | 'Needs Review' | 'Rescheduled';
function DrillDownPanel({
  status, rows, onClose, onChanged,
}: {
  status: DrillStatus;
  rows: Array<{
    id: string;
    name: string | null;
    email: string | null;
    status: string | null;
    date_booked_for: string | null;
    closer_assigned: string | null;
  }>;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');

  // Pat 2026-05-18: when drilling into the "Cancelled" row, match all
  // three cancelled flavours (legacy 'Cancelled' + 'Cancelled (by invitee)' +
  // 'Cancelled (by team)') so rows stamped from the share link or main
  // dashboard show up here too. Same expansion happens in the API count
  // logic — keeps the row count and the drill list in sync.
  const CANCELLED_VARIANTS = ['Cancelled', 'Cancelled (by invitee)', 'Cancelled (by team)'];
  const filtered = useMemo(
    () => {
      if (status === 'All') return rows;
      if (status === 'Cancelled') return rows.filter(r => r.status != null && CANCELLED_VARIANTS.includes(r.status));
      return rows.filter(r => r.status === status);
    },
    [rows, status],
  );

  // Copies the table as TSV — pastes cleanly into Sheets (columns auto-split)
  // AND into Slack (where tabs render as visible spacing). Pat 2026-05-12:
  // "I want to give it to my sales manager and ask what went on with them
  // in slack." This is that handoff button.
  async function copyList() {
    const header = ['Date', 'Name', 'Email', 'Status', 'Closer'].join('\t');
    const lines = filtered.map(r => [
      r.date_booked_for ? r.date_booked_for.slice(0, 10) : '',
      r.name || '',
      r.email || '',
      r.status || '',
      (r.closer_assigned ?? '').replace('@acme.example.com', ''),
    ].join('\t'));
    const tsv = [header, ...lines].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setCopyState('copied');
      setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('error');
      setTimeout(() => setCopyState('idle'), 2000);
    }
  }

  async function setStatus(id: string, next: string) {
    setBusy(id);
    try {
      await fetch('/api/booking/update-status', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, status: next }),
      });
      onChanged();
    } finally {
      setBusy(null);
    }
  }

  const tone =
    status === 'Showed'       ? 'emerald' :
    status === 'No Showed'    ? 'rose' :
    status === 'Cancelled'    ? 'gray' :
    status === 'Needs Review' ? 'amber' :
    status === 'Rescheduled'  ? 'amber' :
                                'cyan';
  const borderClass =
    tone === 'emerald' ? 'border-emerald-700/30 bg-emerald-900/10'
    : tone === 'rose'   ? 'border-rose-700/30 bg-rose-900/10'
    : tone === 'amber'  ? 'border-amber-700/30 bg-amber-900/10'
    : tone === 'gray'   ? 'border-gray-700/30 bg-gray-900/20'
    :                     'border-cyan-700/30 bg-cyan-900/10';
  const headerColor =
    tone === 'emerald' ? 'text-emerald-300'
    : tone === 'rose'   ? 'text-rose-300'
    : tone === 'amber'  ? 'text-amber-300'
    : tone === 'gray'   ? 'text-gray-300'
    :                     'text-cyan-300';

  const headerLabel = status === 'All' ? 'Calls Held (this window)' : `${status} Calls`;
  const showInlineUpdater = status === 'Needs Review';

  return (
    <div className={`border-t px-4 py-3 ${borderClass}`}>
      <div className="flex items-center justify-between mb-2">
        <div className={`text-[11px] uppercase tracking-wider font-bold ${headerColor}`}>
          {headerLabel} — {filtered.length} {filtered.length === 1 ? 'lead' : 'leads'}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={copyList}
            disabled={filtered.length === 0}
            className={`text-xs inline-flex items-center gap-1 px-2 py-0.5 rounded border transition-colors disabled:opacity-40 ${
              copyState === 'copied'
                ? 'text-emerald-200 bg-emerald-900/40 border-emerald-600/60'
                : copyState === 'error'
                  ? 'text-rose-200 bg-rose-900/40 border-rose-600/60'
                  : 'text-gray-300 hover:text-white border-gray-600 hover:bg-black/30'
            }`}
            title="Copies the list as TSV — paste into Slack or Google Sheets"
          >
            {copyState === 'copied' ? '✓ Copied' : copyState === 'error' ? '✗ Failed' : 'Copy list'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/30"
          >
            <X size={11} /> Close
          </button>
        </div>
      </div>
      <div className="text-[10px] text-gray-400 mb-3">
        {showInlineUpdater
          ? 'Click a status to update. Saves directly to Supabase — show rate updates on next refresh.'
          : 'Click any lead to open in GHL. Sorted by booking date, newest first.'}
      </div>
      {filtered.length === 0 ? (
        <div className="text-xs text-gray-500 italic py-2">No leads in this bucket for the current window.</div>
      ) : (
        <table className="w-full">
          <tbody>
            {filtered.map(r => (
              <tr key={r.id} className="border-b border-gray-700/30 last:border-0">
                <td className="py-2 pr-3 text-xs whitespace-nowrap">
                  <span className="text-gray-300">{r.date_booked_for ? r.date_booked_for.slice(0, 10) : '—'}</span>
                </td>
                <td className="py-2 pr-3 text-sm text-white font-medium">
                  {r.name || '(no name)'}
                  <span className="text-[10px] text-gray-500 ml-2">{r.email}</span>
                </td>
                <td className="py-2 pr-3 text-[11px] text-gray-400 whitespace-nowrap">
                  {(r.closer_assigned ?? '').replace('@acme.example.com', '')}
                </td>
                {showInlineUpdater ? (
                  <td className="py-2 text-right whitespace-nowrap">
                    {/* Pat 2026-05-18: 6 buttons matching the closer share
                        link + main dashboard. Same write target
                        (/api/booking/update-status → t03_bookings.status). */}
                    {([
                      { value: 'Showed',                 label: 'Showed' },
                      { value: 'No Showed',              label: 'No Showed' },
                      { value: 'Rescheduled',            label: 'Resched' },
                      { value: 'Cancelled (by invitee)', label: 'Lead Cancel' },
                      { value: 'Cancelled (by team)',    label: 'We Cancel' },
                      { value: 'Removed (not a lead)',   label: 'Remove' },
                    ] as const).map(s => (
                      <button
                        key={s.value}
                        disabled={busy === r.id}
                        onClick={() => setStatus(r.id, s.value)}
                        className={`ml-1.5 text-[10px] uppercase tracking-wider font-semibold px-2 py-1 rounded border transition-colors disabled:opacity-40 ${
                          s.value === 'Showed'                ? 'text-emerald-200 bg-emerald-900/30 border-emerald-700/50 hover:bg-emerald-800/40' :
                          s.value === 'No Showed'             ? 'text-rose-200    bg-rose-900/30    border-rose-700/50    hover:bg-rose-800/40' :
                          s.value === 'Rescheduled'           ? 'text-slate-200   bg-slate-800/60   border-slate-600       hover:bg-slate-700/60' :
                          s.value === 'Cancelled (by invitee)'? 'text-amber-200   bg-amber-900/30   border-amber-700/50   hover:bg-amber-800/40' :
                          s.value === 'Cancelled (by team)'   ? 'text-purple-200  bg-purple-900/30  border-purple-700/50  hover:bg-purple-800/40' :
                                                                'text-zinc-300    bg-zinc-800/60    border-zinc-700        hover:bg-zinc-700/60'
                        }`}
                      >
                        {busy === r.id ? '…' : s.label}
                      </button>
                    ))}
                  </td>
                ) : (
                  <td className="py-2 text-right whitespace-nowrap text-[10px] uppercase tracking-wider text-gray-500">
                    {r.status}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function HeadlineCard({ label, actual, projection, kind, lowerIsBetter }: {
  label: string;
  actual: number | null | undefined;
  projection: number | null | undefined;
  kind: FormatKind;
  lowerIsBetter?: boolean;
}) {
  const v = variance(actual ?? null, projection ?? null, kind, lowerIsBetter);
  const toneClass = v.tone === 'good' ? 'text-emerald-300' : v.tone === 'bad' ? 'text-rose-300' : 'text-gray-400';
  return (
    <div className="bg-[#1a1d23] border border-gray-800 rounded-xl p-4">
      <div className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">{label}</div>
      <div className="text-2xl font-bold text-white tabular-nums mt-0.5">{fmt(actual, kind)}</div>
      <div className="text-[10px] text-gray-500 mt-0.5">
        vs proj <span className="text-amber-200">{fmt(projection, kind)}</span>
        <span className={`ml-2 ${toneClass}`}>{v.label}</span>
      </div>
    </div>
  );
}
