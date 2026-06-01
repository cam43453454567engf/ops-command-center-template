// Default monthly projection targets for Pat's 3 programs.
// These serve as sensible defaults when no custom targets are set.
// Users can override via the "Set Targets" modal which persists to localStorage.

export interface ProgramTarget {
  name: string;
  program: 'Starter Plan' | 'Pro Plan' | 'AI Installation';
  /** Display label for the offer */
  label: string;
  /** Price per unit (approximate, for target calculation) */
  pricePerUnit: number;
  /** Monthly unit target */
  unitsTarget: number;
  /** Expected % of contracted revenue collected upfront */
  pctUpfront: number;
}

export interface MonthlyTargets {
  month: string; // 'YYYY-MM'
  programs: ProgramTarget[];
  /** Total new cash target for the month */
  totalCashTarget: number;
  /** Total AR expected to collect */
  arTarget: number;
  /** Total expense budget */
  expenseTarget: number;
  /** Target margin % */
  marginTarget: number;
}

export const DEFAULT_PROGRAM_TARGETS: ProgramTarget[] = [
  {
    name: 'Starter Plan FE ($3.5k)',
    program: 'Starter Plan',
    label: 'Starter Plan FE',
    pricePerUnit: 3500,
    unitsTarget: 15,
    pctUpfront: 0.6,
  },
  {
    name: 'Pro Plan BE ($10k)',
    program: 'Pro Plan',
    label: 'Pro Plan BE',
    pricePerUnit: 10000,
    unitsTarget: 10,
    pctUpfront: 0.5,
  },
  {
    name: 'AI Installation ($10k)',
    program: 'AI Installation',
    label: 'AI Installation',
    pricePerUnit: 10000,
    unitsTarget: 20,
    pctUpfront: 0.6,
  },
];

export function getDefaultTargets(month?: string): MonthlyTargets {
  const now = new Date();
  const m = month ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const programs = DEFAULT_PROGRAM_TARGETS;
  const totalProjectedRev = programs.reduce((s, p) => s + p.pricePerUnit * p.unitsTarget, 0);
  const totalCashTarget = programs.reduce(
    (s, p) => s + p.pricePerUnit * p.unitsTarget * p.pctUpfront,
    0,
  );

  return {
    month: m,
    programs,
    totalCashTarget,
    arTarget: 100000, // default AR collection target
    expenseTarget: 50000, // default monthly expense budget
    marginTarget: 40, // default 40% target margin
  };
}

// localStorage key for persisted targets
export const TARGETS_STORAGE_KEY = 'ls-projections-targets';

export interface SavedTargets {
  programs: ProgramTarget[];
  totalCashTarget: number;
  arTarget: number;
  expenseTarget: number;
  marginTarget: number;
}
