'use client';

import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Search, ExternalLink, Plus, X, Trash2 } from 'lucide-react';
import PillSelect, { PillSelectOption } from './PillSelect';

/**
 * AI ROI Audit pipeline tracker — interactive spreadsheet-style table backed
 * by t30_ai_roi_audits. Cell edits PATCH /api/data/audits/:id with optimistic
 * UI; refetch is only triggered on insert/delete.
 *
 * Columns mirror the Google-Sheet pipeline tracker the team already uses:
 * audit_date · client · email · closer · tier · build_value · deposit ·
 * status · objection · objection_category · decision_maker_present ·
 * contract_sent · contract_signed · onboarding_done · kickoff_booked ·
 * kickoff_date · follow_up_date · roi_report_url · pricing_tier_url ·
 * sales_call_link · audit_call_link · onboarding_call_link · context_notes
 */

interface AuditRow {
  id: string;
  audit_date: string | null;
  client_name: string;
  email: string;
  phone: string | null;
  closer: string | null;
  tier: string | null;
  build_value: number | string | null;
  deposit: number | string | null;
  status: string;
  objection: string | null;
  objection_category: string | null;
  decision_maker_present: boolean | null;
  contract_sent: boolean | null;
  contract_signed: boolean | null;
  onboarding_done: boolean | null;
  kickoff_booked: boolean | null;
  kickoff_date: string | null;
  kickoff_at: string | null;
  follow_up_date: string | null;
  last_fu_date: string | null;
  date_closed: string | null;
  cash_collected: number | string | null;
  contracted_revenue: number | string | null;
  sales_call_link: string | null;
  audit_call_link: string | null;
  onboarding_call_link: string | null;
  roi_report_url: string | null;
  pricing_tier_url: string | null;
  context_notes: string | null;
  sort_order: number | null;
  created_at: string;
}

/** Per-status row tint — keeps the eye on what's pending vs done. */
const ROW_TINT: Record<string, string> = {
  'Audit Pending':                'bg-amber-500/[0.04] hover:bg-amber-500/[0.10]',
  'ROI Audit Call Booked':        'bg-blue-500/[0.04] hover:bg-blue-500/[0.10]',
  'Call Taken - Follow Up': 'bg-purple-500/[0.04] hover:bg-purple-500/[0.10]',
  'Closed':                       'bg-emerald-500/[0.05] hover:bg-emerald-500/[0.10]',
  "Didn't Close - Lost Deal":     'bg-red-500/[0.04] hover:bg-red-500/[0.10]',
};

/** Format an ISO date as "May 6, 26" — matches the Hot List dashboard. */
function fmtShortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return '';
  const mon = d.toLocaleDateString('en-US', { month: 'short' });
  const day = d.getDate();
  const yy = String(d.getFullYear()).slice(-2);
  return `${mon} ${day}, ${yy}`;
}

/** Relative badge — "today", "in 1d", "5d ago" etc. */
function relativeBadge(iso: string | null | undefined): { text: string; tone: 'today' | 'soon' | 'overdue' | 'future' } | null {
  if (!iso) return null;
  const d = new Date(iso + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(d);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (diffDays === 0) return { text: 'today', tone: 'today' };
  if (diffDays === 1) return { text: 'in 1d', tone: 'soon' };
  if (diffDays > 1 && diffDays <= 7) return { text: `in ${diffDays}d`, tone: 'soon' };
  if (diffDays < 0) return { text: `${-diffDays}d late`, tone: 'overdue' };
  return { text: `in ${diffDays}d`, tone: 'future' };
}

const RELATIVE_TONE_CLASS: Record<'today' | 'soon' | 'overdue' | 'future', string> = {
  today:   'bg-amber-500/15 text-amber-400 border-amber-500/30',
  soon:    'bg-blue-500/15 text-blue-300 border-blue-500/30',
  overdue: 'bg-red-500/15 text-red-300 border-red-500/30',
  future:  'bg-gray-700/30 text-gray-400 border-gray-600/30',
};

const STATUS_OPTIONS: PillSelectOption[] = [
  { value: 'Audit Pending',                label: 'Audit Pending',                color: 'amber' },
  { value: 'ROI Audit Call Booked',        label: 'ROI Audit Call Booked',        color: 'blue' },
  { value: 'Call Taken - Follow Up', label: 'Call Taken - Follow Up', color: 'purple' },
  { value: 'Closed',                       label: 'Closed',                       color: 'emerald' },
  { value: "Didn't Close - Lost Deal",     label: "Didn't Close - Lost Deal",     color: 'red' },
];

const OBJECTION_CATEGORY_OPTIONS: PillSelectOption[] = [
  { value: 'Partner Sign-off', label: 'Partner Sign-off', color: 'purple' },
  { value: 'Timing',           label: 'Timing',           color: 'amber' },
  { value: 'Contract/Trust',   label: 'Contract/Trust',   color: 'orange' },
  { value: 'In-House/DIY',     label: 'In-House/DIY',     color: 'red' },
  { value: 'Social Proof',     label: 'Social Proof',     color: 'cyan' },
  { value: 'Price/ROI',        label: 'Price/ROI',        color: 'pink' },
];

const TIER_OPTIONS: PillSelectOption[] = [
  { value: 'Lite',  label: 'Lite',  color: 'cyan' },
  { value: 'Pro',   label: 'Pro',   color: 'blue' },
  { value: 'Scale', label: 'Scale', color: 'purple' },
];

function fmtCurrency(v: number | string | null): string {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
}

function revenueAtRisk(r: AuditRow): number {
  if (r.status === 'Closed' || r.status === "Didn't Close - Lost Deal") return 0;
  const build = Number(r.build_value ?? 0);
  const deposit = Number(r.deposit ?? 0);
  if (!Number.isFinite(build) || build <= 0) return 0;
  return Math.max(0, build - deposit);
}

export default function AuditPipelineTable() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [closerFilter, setCloserFilter] = useState<string>('all');
  const [adding, setAdding] = useState(false);
  const [newClient, setNewClient] = useState({ client_name: '', email: '' });
  const [addError, setAddError] = useState<string | null>(null);
  const [adding_busy, setAddingBusy] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);

  // Detail-panel state — opening a row stages an in-memory copy that
  // accumulates edits, committed only when the user clicks Save.
  const [detailRowId, setDetailRowId] = useState<string | null>(null);
  const [detailBuffer, setDetailBuffer] = useState<Partial<AuditRow>>({});
  const [detailSaving, setDetailSaving] = useState(false);
  const detailRow = useMemo(
    () => rows.find((r) => r.id === detailRowId) ?? null,
    [rows, detailRowId],
  );
  const openDetail = useCallback((id: string) => {
    setDetailRowId(id);
    setDetailBuffer({});
  }, []);
  const closeDetail = useCallback(() => {
    setDetailRowId(null);
    setDetailBuffer({});
  }, []);
  const setDetailField = useCallback(<K extends keyof AuditRow>(field: K, value: AuditRow[K]) => {
    setDetailBuffer((b) => ({ ...b, [field]: value }));
  }, []);

  // Read team-share token from the URL so the table works for unauthed
  // teammates who only have the public link.
  const teamToken = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('team_token') ?? '';
  }, []);
  const tokenSuffix = teamToken ? `?team_token=${encodeURIComponent(teamToken)}` : '';
  const apiUrl = useCallback(
    (path: string) => `${path}${tokenSuffix}`,
    [tokenSuffix],
  );

  const [metrics, setMetrics] = useState<{
    showRate: number; closeRate: number; avgBuildPrice: number;
    avgUpfrontCashPct: number; avgSalesCycleDays: number;
    counts: { total: number; booked: number; taken: number; closed: number };
  } | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    try {
      const [rowsRes, metricsRes] = await Promise.all([
        fetch(apiUrl('/api/data/audits'), { cache: 'no-store' }),
        fetch(apiUrl('/api/data/audits/metrics'), { cache: 'no-store' }),
      ]);
      if (!rowsRes.ok) throw new Error(`HTTP ${rowsRes.status}`);
      const data = await rowsRes.json();
      setRows(data.rows ?? []);
      if (metricsRes.ok) {
        const m = await metricsRes.json();
        if (m.configured) setMetrics(m);
      }
    } catch (e) {
      console.error('[audits] fetch failed:', e);
    } finally {
      setLoading(false);
    }
  }, [apiUrl]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  // Optimistic single-cell update.
  const patchCell = useCallback(async (id: string, field: keyof AuditRow, value: unknown) => {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? ({ ...r, [field]: value } as AuditRow) : r)),
    );
    try {
      const res = await fetch(apiUrl(`/api/data/audits/${id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      console.error('[audits] patch failed:', e);
      // Revert on error by refetching
      refetch();
    }
  }, [apiUrl, refetch]);

  const addRow = useCallback(async () => {
    setAddError(null);
    const name = newClient.client_name.trim();
    const email = newClient.email.trim().toLowerCase();
    if (!name) { setAddError('Enter a client name.'); return; }
    if (!email || !/.+@.+\..+/.test(email)) { setAddError('Enter a valid email.'); return; }
    setAddingBusy(true);
    try {
      const res = await fetch(apiUrl('/api/data/audits'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_name: name, email }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.error || `HTTP ${res.status}`);
      }
      setNewClient({ client_name: '', email: '' });
      setAdding(false);
      await refetch();
    } catch (e) {
      console.error('[audits] add failed:', e);
      setAddError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setAddingBusy(false);
    }
  }, [apiUrl, newClient, refetch]);

  const deleteRow = useCallback(async (id: string) => {
    // No confirm — operator wants instant delete on bin click. Optimistic
    // UI: row disappears immediately; if the API errors we refetch and the
    // row reappears.
    setRows((prev) => prev.filter((r) => r.id !== id));
    try {
      const res = await fetch(apiUrl(`/api/data/audits/${id}`), { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      console.error('[audits] delete failed:', e);
      refetch();
    }
  }, [apiUrl, refetch]);

  /** Mouse-event-based drag-drop reorder. Native HTML5 drag is unreliable
      when table rows contain interactive children (buttons, inputs).
      Tracking via mousedown on the drag handle, then mousemove + mouseup
      on the document. The dropped target is found by hit-testing
      [data-audit-id] under the cursor. */
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  // Document-level mouse listeners — only attached while a drag is in flight.
  useEffect(() => {
    if (!draggingId) return;
    const onMove = (e: MouseEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const tr = (el as HTMLElement | null)?.closest('tr[data-audit-id]');
      const id = tr?.getAttribute('data-audit-id') ?? null;
      setDragOverId(id);
    };
    const onUp = () => {
      setDraggingId((curDrag) => {
        setDragOverId((curOver) => {
          if (curDrag && curOver && curOver !== curDrag) {
            // Schedule the reorder outside this state-setter callback.
            queueMicrotask(() => reorderRow(curDrag, curOver));
          }
          return null;
        });
        return null;
      });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'grabbing';
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draggingId]);

  const reorderRow = useCallback(async (draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    // Use the CURRENT visual order (active rows only — closed/lost are
    // pinned to the bottom).
    const visible = rows.filter((r) => r.status !== 'Closed' && r.status !== "Didn't Close - Lost Deal");
    const sorted = [...visible].sort((a, b) => (b.sort_order ?? 0) - (a.sort_order ?? 0));
    const targetIdx = sorted.findIndex((r) => r.id === targetId);
    if (targetIdx === -1) return;
    const target = sorted[targetIdx];
    // New sort = midpoint between target and the row above it.
    const above = sorted[targetIdx - 1];
    const targetSort = target.sort_order ?? 0;
    const aboveSort = above?.sort_order ?? targetSort + 2;
    const newSort = (aboveSort + targetSort) / 2;
    setRows((prev) => prev.map((r) => (r.id === draggedId ? { ...r, sort_order: newSort } : r)));
    try {
      await fetch(apiUrl(`/api/data/audits/${draggedId}/reorder`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sort_order: newSort }),
      });
    } catch (e) {
      console.error('[audits] reorder failed:', e);
      refetch();
    }
  }, [rows, apiUrl, refetch]);

  /** Per-column filters — keyed by column name. Click a header chevron
      to pop a list of distinct values for that column. */
  const [columnFilters, setColumnFilters] = useState<Record<string, string | null>>({});

  /** Per-column sort for non-filterable numeric/date columns. Click the
      header to cycle null → asc → desc → null. When set, overrides the
      manual sort_order. */
  const [sort, setSort] = useState<{ col: string; dir: 'asc' | 'desc' } | null>(null);
  const cycleSort = useCallback((col: string) => {
    setSort((cur) => {
      if (!cur || cur.col !== col) return { col, dir: 'asc' };
      if (cur.dir === 'asc') return { col, dir: 'desc' };
      return null;
    });
  }, []);
  const sortValue = useCallback((r: AuditRow, col: string): number => {
    switch (col) {
      case 'build_value':   return Number(r.build_value ?? 0);
      case 'kickoff_date':  return r.kickoff_at ? new Date(r.kickoff_at).getTime() : (r.kickoff_date ? new Date(r.kickoff_date + 'T00:00:00').getTime() : 0);
      case 'last_fu_date':  return r.last_fu_date ? new Date(r.last_fu_date + 'T00:00:00').getTime() : 0;
      case 'follow_up_date':return r.follow_up_date ? new Date(r.follow_up_date + 'T00:00:00').getTime() : 0;
      case 'days':          return r.audit_date ? Date.now() - new Date(r.audit_date + 'T00:00:00').getTime() : 0;
      default: return 0;
    }
  }, []);
  const setColumnFilter = useCallback((col: string, val: string | null) => {
    setColumnFilters((prev) => {
      const next = { ...prev };
      if (val === null) delete next[col];
      else next[col] = val;
      return next;
    });
  }, []);

  /** "FU done" — sets last_fu=today, next_fu=tomorrow in one click. */
  const markFuDone = useCallback(async (id: string) => {
    const today = new Date();
    const tomorrow = new Date(today.getTime() + 86400000);
    const todayIso = today.toISOString().slice(0, 10);
    const tomorrowIso = tomorrow.toISOString().slice(0, 10);
    setRows((prev) =>
      prev.map((r) =>
        r.id === id ? { ...r, last_fu_date: todayIso, follow_up_date: tomorrowIso } : r,
      ),
    );
    try {
      const res = await fetch(apiUrl(`/api/data/audits/${id}/fu-done`), { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      console.error('[audits] fu-done failed:', e);
      refetch();
    }
  }, [apiUrl, refetch]);

  const saveDetail = useCallback(async () => {
    if (!detailRowId) return;
    if (Object.keys(detailBuffer).length === 0) {
      closeDetail();
      return;
    }
    setDetailSaving(true);
    // Optimistic merge into the visible row.
    setRows((prev) => prev.map((r) => (r.id === detailRowId ? { ...r, ...detailBuffer } as AuditRow : r)));
    try {
      const res = await fetch(apiUrl(`/api/data/audits/${detailRowId}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(detailBuffer),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      closeDetail();
    } catch (e) {
      console.error('[audits] detail save failed:', e);
      refetch();
    } finally {
      setDetailSaving(false);
    }
  }, [apiUrl, detailRowId, detailBuffer, closeDetail, refetch]);

  const copyShareLink = useCallback(async () => {
    try {
      const res = await fetch('/api/data/audits/share-token', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { token } = await res.json();
      if (!token) throw new Error('No token configured');
      const url = `${window.location.origin}/audits?team_token=${encodeURIComponent(token)}`;
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
    } catch (e) {
      console.error('[audits] share-token fetch failed:', e);
      alert('Share link is not configured. Set AUDITS_PUBLIC_TOKEN in Vercel env and redeploy.');
    }
  }, []);

  const closerOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      if (r.closer && r.closer.trim()) set.add(r.closer.trim());
    }
    return Array.from(set).sort();
  }, [rows]);

  const filteredRows = useMemo(() => {
    let out = rows;
    if (statusFilter !== 'all') out = out.filter((r) => r.status === statusFilter);
    if (closerFilter !== 'all') {
      out = out.filter((r) =>
        closerFilter === '__none__'
          ? !r.closer || r.closer.trim() === ''
          : r.closer === closerFilter,
      );
    }
    // Per-column filter dropdowns — applied AFTER the chip-style filters above.
    for (const [col, val] of Object.entries(columnFilters)) {
      if (val === null) continue;
      out = out.filter((r) => {
        switch (col) {
          case 'closer': return val === '__none__' ? !r.closer : r.closer === val;
          case 'status': return r.status === val;
          case 'objection_category': return val === '__none__' ? !r.objection_category : r.objection_category === val;
          case 'kickoff_booked':
            return val === 'booked' ? !!r.kickoff_date : !r.kickoff_date;
          default: return true;
        }
      });
    }
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      out = out.filter(
        (r) =>
          (r.client_name ?? '').toLowerCase().includes(q) ||
          (r.email ?? '').toLowerCase().includes(q) ||
          (r.closer ?? '').toLowerCase().includes(q) ||
          (r.objection ?? '').toLowerCase().includes(q) ||
          (r.context_notes ?? '').toLowerCase().includes(q),
      );
    }
    return out;
  }, [rows, statusFilter, closerFilter, search, columnFilters]);

  const { activeRows, closedRows, lostRows } = useMemo(() => {
    const a: AuditRow[] = [];
    const c: AuditRow[] = [];
    const l: AuditRow[] = [];
    for (const r of filteredRows) {
      if (r.status === 'Closed') c.push(r);
      else if (r.status === "Didn't Close - Lost Deal") l.push(r);
      else a.push(r);
    }
    // Sort: column sort wins, falls back to sort_order desc.
    const cmp = (x: AuditRow, y: AuditRow): number => {
      if (sort) {
        const va = sortValue(x, sort.col);
        const vb = sortValue(y, sort.col);
        const d = sort.dir === 'asc' ? va - vb : vb - va;
        if (d !== 0) return d;
      }
      return (y.sort_order ?? 0) - (x.sort_order ?? 0);
    };
    a.sort(cmp);
    c.sort(cmp);
    l.sort(cmp);
    return { activeRows: a, closedRows: c, lostRows: l };
  }, [filteredRows, sort, sortValue]);

  const closedTotal = useMemo(
    () => closedRows.reduce((s, r) => s + Number(r.build_value ?? 0), 0),
    [closedRows],
  );
  const lostTotal = useMemo(
    () => lostRows.reduce((s, r) => s + Number(r.build_value ?? 0), 0),
    [lostRows],
  );

  const totals = useMemo(() => {
    const inFlight = filteredRows.filter(
      (r) => r.status !== 'Closed' && r.status !== "Didn't Close - Lost Deal",
    );
    const closed = filteredRows.filter((r) => r.status === 'Closed');
    const pipelineValue = inFlight.reduce((s, r) => s + Number(r.build_value ?? 0), 0);
    const closedValue = closed.reduce((s, r) => s + Number(r.build_value ?? 0), 0);
    const revenueAtRiskTotal = inFlight.reduce((s, r) => s + revenueAtRisk(r), 0);
    return {
      inFlight: inFlight.length,
      pipelineValue,
      closedValue,
      closedCount: closed.length,
      revenueAtRiskTotal,
    };
  }, [filteredRows]);

  return (
    <div className="px-6 py-6 max-w-[1700px] mx-auto">
      {/* Loom walkthrough — collapsible, visible to operator + team-share */}
      <div className="mb-4">
        <button
          onClick={() => setWalkthroughOpen((o) => !o)}
          className="inline-flex items-center gap-2 bg-gray-900/60 hover:bg-gray-800 border border-gray-700 text-gray-200 text-sm font-medium px-4 py-2 rounded-lg"
        >
          {walkthroughOpen ? (
            <><X size={14} /><span>Close walkthrough</span></>
          ) : (
            <><span className="text-base leading-none">▶</span><span>How to use this dashboard</span></>
          )}
        </button>
        {walkthroughOpen && (
          <div className="mt-3 max-w-4xl border border-gray-700 rounded-xl overflow-hidden bg-black" style={{ aspectRatio: '16 / 9' }}>
            <iframe
              src="https://www.loom.com/embed/6fc15cc8e9f147a69f5646555431762a?autoplay=0"
              allow="fullscreen; autoplay; clipboard-write"
              allowFullScreen
              className="w-full h-full"
              title="AI ROI Audit dashboard walkthrough"
            />
          </div>
        )}
      </div>

      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">AI ROI Audits</h1>
          <p className="text-sm text-gray-400 mt-1">
            Pipeline tracker — every prospect who paid the audit deposit, in order from most recent.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!teamToken && (
            <button
              onClick={copyShareLink}
              className="flex items-center gap-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 text-sm font-medium px-4 py-2 rounded-lg"
              title="Copy a public link your team can use without a password"
            >
              {shareCopied ? '✓ Link copied' : '🔗 Share with team'}
            </button>
          )}
          <button
            onClick={() => { setAdding(true); setAddError(null); }}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-4 py-2 rounded-lg"
          >
            <Plus size={16} />
            Add audit
          </button>
        </div>
      </div>

      {/* Totals strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
        <Stat label="In Flight" value={String(totals.inFlight)} />
        <Stat label="Pipeline Value" value={fmtCurrency(totals.pipelineValue)} accent="text-amber-400" />
        <Stat
          label="Closed Value"
          value={fmtCurrency(totals.closedValue)}
          subtitle={`${totals.closedCount} deal${totals.closedCount === 1 ? '' : 's'}`}
          accent="text-emerald-400"
        />
        <Stat label="Revenue at Risk" value={fmtCurrency(totals.revenueAtRiskTotal)} accent="text-rose-400" />
      </div>

      {/* Performance metrics strip — five cards driven by /api/data/audits/metrics */}
      {metrics && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
          <Stat
            label="Onboarding Show Rate"
            value={`${(metrics.showRate * 100).toFixed(0)}%`}
            subtitle={`${metrics.counts.taken}/${metrics.counts.booked} of booked`}
            accent="text-blue-400"
          />
          <Stat
            label="Close Rate"
            value={`${(metrics.closeRate * 100).toFixed(0)}%`}
            subtitle={`${metrics.counts.closed}/${metrics.counts.taken} of taken`}
            accent="text-emerald-400"
          />
          <Stat
            label="Avg Build Price"
            value={fmtCurrency(metrics.avgBuildPrice)}
            subtitle={metrics.counts.closed === 0 ? 'no closed deals yet' : `across ${metrics.counts.closed} closed`}
            accent="text-purple-400"
          />
          <Stat
            label="Upfront Cash %"
            value={`${(metrics.avgUpfrontCashPct * 100).toFixed(0)}%`}
            subtitle="avg cash / build"
            accent="text-cyan-400"
          />
          <Stat
            label="Avg Sales Cycle"
            value={metrics.avgSalesCycleDays === 0 ? '—' : `${metrics.avgSalesCycleDays.toFixed(0)}d`}
            subtitle="deposit → close"
            accent="text-amber-400"
          />
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-2 mb-4">
        <button
          onClick={() => setStatusFilter('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
            statusFilter === 'all'
              ? 'bg-blue-500/15 text-blue-300 border-blue-500/40'
              : 'bg-gray-800/40 text-gray-400 border-gray-700 hover:text-white'
          }`}
        >
          All
        </button>
        {STATUS_OPTIONS.map((s) => (
          <button
            key={s.value}
            onClick={() => setStatusFilter(s.value)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
              statusFilter === s.value
                ? 'bg-blue-500/15 text-blue-300 border-blue-500/40'
                : 'bg-gray-800/40 text-gray-400 border-gray-700 hover:text-white'
            }`}
          >
            {s.label}
          </button>
        ))}
        <div className="flex-1" />
        {closerOptions.length > 0 && (
          <select
            value={closerFilter}
            onChange={(e) => setCloserFilter(e.target.value)}
            className="bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-blue-500"
          >
            <option value="all">All closers</option>
            {closerOptions.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
            <option value="__none__">— Unassigned —</option>
          </select>
        )}
        <div className="relative">
          <Search size={14} className="absolute top-2.5 left-3 text-gray-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name / email / objection…"
            className="bg-gray-900/60 border border-gray-700 rounded-lg pl-8 pr-3 py-2 text-sm text-white w-72"
          />
        </div>
      </div>

      {/* Add-audit modal — overlay so it's always visible regardless of scroll */}
      {adding && (
        <>
          <div className="fixed inset-0 bg-black/60 z-40" onClick={() => { setAdding(false); setNewClient({ client_name: '', email: '' }); setAddError(null); }} />
          <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-full max-w-md bg-[#0d0f12] border border-gray-700 rounded-xl shadow-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-white">Add audit row</h2>
              <button
                onClick={() => { setAdding(false); setNewClient({ client_name: '', email: '' }); setAddError(null); }}
                className="text-gray-400 hover:text-white p-1"
              >
                <X size={18} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <div className="text-xs text-gray-400 mb-1">Client name</div>
                <input
                  autoFocus
                  type="text"
                  placeholder="Full name"
                  value={newClient.client_name}
                  onChange={(e) => setNewClient({ ...newClient, client_name: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') addRow(); }}
                  className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <div className="text-xs text-gray-400 mb-1">Email</div>
                <input
                  type="email"
                  placeholder="name@example.com"
                  value={newClient.email}
                  onChange={(e) => setNewClient({ ...newClient, email: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') addRow(); }}
                  className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
                />
              </div>
              {addError && <div className="text-xs text-red-400">{addError}</div>}
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                onClick={() => { setAdding(false); setNewClient({ client_name: '', email: '' }); setAddError(null); }}
                className="text-sm text-gray-400 hover:text-white px-4 py-2"
              >
                Cancel
              </button>
              <button
                onClick={addRow}
                disabled={adding_busy || !newClient.client_name.trim() || !newClient.email.trim()}
                className="bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:cursor-not-allowed text-white text-sm font-semibold px-5 py-2 rounded-lg"
              >
                {adding_busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Table — table-fixed so column widths are exact (auto-layout was
          padding short columns and leaving big gaps between content). */}
      <div className="overflow-x-auto bg-gray-900/40 border border-gray-800 rounded-xl">
        <table className="text-sm table-fixed" style={{ width: '1610px' }}>
          <thead className="sticky top-0 z-20 bg-[#0c0e11] border-b-2 border-gray-700">
            <tr className="text-xs font-bold uppercase tracking-wider text-gray-300">
              <Th width={28}></Th>
              <Th width={220}>Client</Th>
              <FilterableTh
                width={140}
                label="Closer"
                column="closer"
                rows={rows}
                getValue={(r) => r.closer}
                value={columnFilters.closer ?? null}
                onChange={(v) => setColumnFilter('closer', v)}
                allowNoneOption
              />
              <SortableTh width={90} label="Build Price" sortKey="build_value" sort={sort} onSort={cycleSort} />
              <FilterableTh
                width={170}
                label="Status"
                column="status"
                rows={rows}
                getValue={(r) => r.status}
                value={columnFilters.status ?? null}
                onChange={(v) => setColumnFilter('status', v)}
              />
              <CallBookedHeader
                width={140}
                value={columnFilters.kickoff_booked ?? null}
                onChange={(v) => setColumnFilter('kickoff_booked', v)}
                sort={sort}
                onSort={cycleSort}
              />
              <FilterableTh
                width={190}
                label="Objection"
                column="objection_category"
                rows={rows}
                getValue={(r) => r.objection_category}
                value={columnFilters.objection_category ?? null}
                onChange={(v) => setColumnFilter('objection_category', v)}
                allowNoneOption
              />
              <SortableTh width={110} label="Last FU"  sortKey="last_fu_date"   sort={sort} onSort={cycleSort} />
              <SortableTh width={130} label="Next FU"  sortKey="follow_up_date" sort={sort} onSort={cycleSort} />
              <Th width={90}>Action</Th>
              <SortableTh width={55}  label="Days"     sortKey="days"           sort={sort} onSort={cycleSort} />
              <Th width={70}>Calls</Th>
              <Th width={65}>Docs</Th>
              <Th width={30}></Th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={14} className="text-center py-8 text-gray-500">
                  Loading…
                </td>
              </tr>
            )}
            {!loading && filteredRows.length === 0 && (
              <tr>
                <td colSpan={14} className="text-center py-8 text-gray-500">
                  No audits yet. The first row will appear when someone fills the deposit form.
                </td>
              </tr>
            )}
            {!loading &&
              activeRows.map((r) => (
                <tr
                  key={r.id}
                  data-audit-id={r.id}
                  className={`border-b border-gray-800/60 transition-colors ${ROW_TINT[r.status] ?? 'hover:bg-gray-800/20'} ${draggingId === r.id ? 'opacity-40' : ''} ${dragOverId === r.id && draggingId && dragOverId !== draggingId ? 'ring-2 ring-blue-400/60 ring-inset' : ''}`}
                >
                  <Td>
                    <div
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setDraggingId(r.id);
                      }}
                      className="cursor-grab active:cursor-grabbing text-gray-500 hover:text-blue-300 select-none text-lg leading-none px-1 py-1 font-bold"
                      title="Drag to reorder"
                    >
                      ⋮⋮
                    </div>
                  </Td>
                  <Td>
                    <button
                      onClick={() => openDetail(r.id)}
                      className="text-left w-full hover:bg-gray-800/40 rounded px-1 py-0.5 group"
                      title="Open full detail panel"
                    >
                      <div className="font-semibold text-white group-hover:text-blue-300 truncate">
                        {r.client_name || '(unnamed)'}
                      </div>
                      <div className="text-[11px] text-gray-500 truncate">{r.email}</div>
                    </button>
                  </Td>
                  <Td>
                    <TextInput value={r.closer ?? ''} onChange={(v) => patchCell(r.id, 'closer', v)} />
                  </Td>
                  <Td>
                    <NumInput
                      value={r.build_value}
                      onChange={(v) => patchCell(r.id, 'build_value', v)}
                      prefix="$"
                    />
                  </Td>
                  <Td>
                    <PillSelect
                      value={r.status}
                      options={STATUS_OPTIONS}
                      onChange={(v) => patchCell(r.id, 'status', v)}
                      maxLabelWidth={125}
                    />
                  </Td>
                  <Td>
                    <CallBookedCell
                      kickoffAt={r.kickoff_at}
                      kickoffDate={r.kickoff_date}
                      status={r.status}
                      onChange={(v) => patchCell(r.id, 'kickoff_date', v)}
                    />
                  </Td>
                  <Td>
                    {/* Category pill anchored at the top so vertical
                        alignment stays consistent across rows; objection
                        text sits below, truncates, opens the panel on click */}
                    <div className="flex flex-col gap-1">
                      <PillSelect
                        value={r.objection_category ?? ''}
                        options={OBJECTION_CATEGORY_OPTIONS}
                        onChange={(v) => patchCell(r.id, 'objection_category', v)}
                        placeholder="Category"
                        allowClear
                        maxLabelWidth={150}
                      />
                      <button
                        onClick={() => openDetail(r.id)}
                        className="text-left text-xs text-gray-400 hover:text-white truncate w-full"
                        title={r.objection ?? 'Click to add'}
                      >
                        {r.objection?.trim() ? r.objection : <span className="text-gray-600 italic">—</span>}
                      </button>
                    </div>
                  </Td>
                  <Td>
                    <FormattedDateCell
                      value={r.last_fu_date}
                      onChange={(v) => patchCell(r.id, 'last_fu_date', v)}
                    />
                  </Td>
                  <Td>
                    <FormattedDateCell
                      value={r.follow_up_date}
                      onChange={(v) => patchCell(r.id, 'follow_up_date', v)}
                      showRelative
                    />
                  </Td>
                  <Td>
                    <button
                      onClick={() => markFuDone(r.id)}
                      className="text-xs font-semibold text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 rounded px-3 py-1.5"
                      title="Set Last FU = today, Next FU = tomorrow"
                    >
                      ✓ FU done
                    </button>
                  </Td>
                  <Td>
                    <div className="text-xs text-gray-400 font-mono">
                      {daysSince(r.audit_date) ?? '—'}
                    </div>
                  </Td>
                  <Td>
                    <div className="flex flex-col gap-0.5">
                      <UrlPill label="Sales" value={r.sales_call_link} onChange={(v) => patchCell(r.id, 'sales_call_link', v)} />
                      <UrlPill label="Audit" value={r.audit_call_link} onChange={(v) => patchCell(r.id, 'audit_call_link', v)} />
                    </div>
                  </Td>
                  <Td>
                    <div className="flex flex-col gap-0.5">
                      <UrlPill label="ROI"   value={r.roi_report_url}   onChange={(v) => patchCell(r.id, 'roi_report_url', v)} />
                      <UrlPill label="Tier"  value={r.pricing_tier_url} onChange={(v) => patchCell(r.id, 'pricing_tier_url', v)} />
                    </div>
                  </Td>
                  <Td>
                    <button
                      onClick={() => deleteRow(r.id)}
                      className="text-gray-600 hover:text-rose-400 p-1"
                      title="Delete row"
                    >
                      <Trash2 size={14} />
                    </button>
                  </Td>
                </tr>
              ))}

            {/* Closed section divider — only shown when there are closed deals */}
            {!loading && closedRows.length > 0 && (
              <tr className="bg-emerald-500/[0.06] border-y border-emerald-500/20">
                <td colSpan={14} className="px-3 py-2">
                  <div className="flex items-center gap-3 text-emerald-300 text-xs font-bold uppercase tracking-wider">
                    <span className="bg-emerald-500/20 border border-emerald-500/40 rounded px-2 py-0.5">
                      ✓ Closed · {closedRows.length}
                    </span>
                    <span className="text-emerald-400/70 font-mono">{fmtCurrency(closedTotal)} total</span>
                  </div>
                </td>
              </tr>
            )}
            {!loading && closedRows.map((r) => (
              <tr key={r.id} className={`border-b border-gray-800/60 transition-colors ${ROW_TINT[r.status]} opacity-80`}>
                <Td><span className="text-gray-700 text-xs">·</span></Td>
                <Td>
                  <button
                    onClick={() => openDetail(r.id)}
                    className="text-left w-full hover:bg-gray-800/40 rounded px-1 py-0.5 group"
                    title="Open full detail panel"
                  >
                    <div className="font-semibold text-white group-hover:text-blue-300 truncate">
                      {r.client_name || '(unnamed)'}
                    </div>
                    <div className="text-[11px] text-gray-500 truncate">{r.email}</div>
                  </button>
                </Td>
                <Td>
                  <TextInput value={r.closer ?? ''} onChange={(v) => patchCell(r.id, 'closer', v)} />
                </Td>
                <Td>
                  <NumInput value={r.build_value} onChange={(v) => patchCell(r.id, 'build_value', v)} prefix="$" />
                </Td>
                <Td>
                  <PillSelect value={r.status} options={STATUS_OPTIONS} onChange={(v) => patchCell(r.id, 'status', v)} maxLabelWidth={125} />
                </Td>
                <Td>
                  <CallBookedCell kickoffAt={r.kickoff_at} kickoffDate={r.kickoff_date} status={r.status} onChange={(v) => patchCell(r.id, 'kickoff_date', v)} />
                </Td>
                <Td>
                  <div className="flex flex-col gap-1">
                    <PillSelect value={r.objection_category ?? ''} options={OBJECTION_CATEGORY_OPTIONS} onChange={(v) => patchCell(r.id, 'objection_category', v)} placeholder="Category" allowClear maxLabelWidth={150} />
                    <button onClick={() => openDetail(r.id)} className="text-left text-xs text-gray-400 hover:text-white truncate w-full" title={r.objection ?? 'Click to add'}>
                      {r.objection?.trim() ? r.objection : <span className="text-gray-600 italic">—</span>}
                    </button>
                  </div>
                </Td>
                <Td>
                  <FormattedDateCell value={r.last_fu_date} onChange={(v) => patchCell(r.id, 'last_fu_date', v)} />
                </Td>
                <Td>
                  <FormattedDateCell value={r.follow_up_date} onChange={(v) => patchCell(r.id, 'follow_up_date', v)} showRelative />
                </Td>
                <Td>
                  <span className="text-[11px] text-gray-500">—</span>
                </Td>
                <Td>
                  <div className="text-xs text-gray-400 font-mono">{daysSince(r.audit_date) ?? '—'}</div>
                </Td>
                <Td>
                  <div className="flex flex-col gap-0.5">
                    <UrlPill label="Sales" value={r.sales_call_link} onChange={(v) => patchCell(r.id, 'sales_call_link', v)} />
                    <UrlPill label="Audit" value={r.audit_call_link} onChange={(v) => patchCell(r.id, 'audit_call_link', v)} />
                  </div>
                </Td>
                <Td>
                  <div className="flex flex-col gap-0.5">
                    <UrlPill label="ROI" value={r.roi_report_url} onChange={(v) => patchCell(r.id, 'roi_report_url', v)} />
                    <UrlPill label="Tier" value={r.pricing_tier_url} onChange={(v) => patchCell(r.id, 'pricing_tier_url', v)} />
                  </div>
                </Td>
                <Td>
                  <button onClick={() => deleteRow(r.id)} className="text-gray-600 hover:text-rose-400 p-1" title="Delete row">
                    <Trash2 size={14} />
                  </button>
                </Td>
              </tr>
            ))}

            {/* Lost section divider */}
            {!loading && lostRows.length > 0 && (
              <tr className="bg-red-500/[0.06] border-y border-red-500/20">
                <td colSpan={14} className="px-3 py-2">
                  <div className="flex items-center gap-3 text-red-300 text-xs font-bold uppercase tracking-wider">
                    <span className="bg-red-500/20 border border-red-500/40 rounded px-2 py-0.5">
                      ✗ Lost · {lostRows.length}
                    </span>
                    <span className="text-red-400/70 font-mono">{fmtCurrency(lostTotal)} pipeline</span>
                  </div>
                </td>
              </tr>
            )}
            {!loading && lostRows.map((r) => (
              <tr key={r.id} className={`border-b border-gray-800/60 transition-colors ${ROW_TINT[r.status]} opacity-60`}>
                <Td><span className="text-gray-700 text-xs">·</span></Td>
                <Td>
                  <button onClick={() => openDetail(r.id)} className="text-left w-full hover:bg-gray-800/40 rounded px-1 py-0.5 group" title="Open full detail panel">
                    <div className="font-semibold text-white group-hover:text-blue-300 truncate">{r.client_name || '(unnamed)'}</div>
                    <div className="text-[11px] text-gray-500 truncate">{r.email}</div>
                  </button>
                </Td>
                <Td><TextInput value={r.closer ?? ''} onChange={(v) => patchCell(r.id, 'closer', v)} /></Td>
                <Td>
                  <NumInput value={r.build_value} onChange={(v) => patchCell(r.id, 'build_value', v)} prefix="$" />
                </Td>
                <Td>
                  <PillSelect value={r.status} options={STATUS_OPTIONS} onChange={(v) => patchCell(r.id, 'status', v)} maxLabelWidth={125} />
                </Td>
                <Td>
                  <CallBookedCell kickoffAt={r.kickoff_at} kickoffDate={r.kickoff_date} status={r.status} onChange={(v) => patchCell(r.id, 'kickoff_date', v)} />
                </Td>
                <Td>
                  <div className="flex flex-col gap-1">
                    <PillSelect value={r.objection_category ?? ''} options={OBJECTION_CATEGORY_OPTIONS} onChange={(v) => patchCell(r.id, 'objection_category', v)} placeholder="Category" allowClear maxLabelWidth={150} />
                    <button onClick={() => openDetail(r.id)} className="text-left text-xs text-gray-400 hover:text-white truncate w-full" title={r.objection ?? 'Click to add'}>
                      {r.objection?.trim() ? r.objection : <span className="text-gray-600 italic">—</span>}
                    </button>
                  </div>
                </Td>
                <Td><FormattedDateCell value={r.last_fu_date} onChange={(v) => patchCell(r.id, 'last_fu_date', v)} /></Td>
                <Td><FormattedDateCell value={r.follow_up_date} onChange={(v) => patchCell(r.id, 'follow_up_date', v)} showRelative /></Td>
                <Td><span className="text-[11px] text-gray-500">—</span></Td>
                <Td><div className="text-xs text-gray-400 font-mono">{daysSince(r.audit_date) ?? '—'}</div></Td>
                <Td>
                  <div className="flex flex-col gap-0.5">
                    <UrlPill label="Sales" value={r.sales_call_link} onChange={(v) => patchCell(r.id, 'sales_call_link', v)} />
                    <UrlPill label="Audit" value={r.audit_call_link} onChange={(v) => patchCell(r.id, 'audit_call_link', v)} />
                  </div>
                </Td>
                <Td>
                  <div className="flex flex-col gap-0.5">
                    <UrlPill label="ROI" value={r.roi_report_url} onChange={(v) => patchCell(r.id, 'roi_report_url', v)} />
                    <UrlPill label="Tier" value={r.pricing_tier_url} onChange={(v) => patchCell(r.id, 'pricing_tier_url', v)} />
                  </div>
                </Td>
                <Td>
                  <button onClick={() => deleteRow(r.id)} className="text-gray-600 hover:text-rose-400 p-1" title="Delete row">
                    <Trash2 size={14} />
                  </button>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Detail panel — slide-out drawer for editing every field at once */}
      {detailRow && (
        <DetailPanel
          row={detailRow}
          buffer={detailBuffer}
          setField={setDetailField}
          onClose={closeDetail}
          onSave={saveDetail}
          saving={detailSaving}
        />
      )}
    </div>
  );
}

/* ── detail panel ────────────────────────────────────────────────────── */

function DetailPanel({
  row,
  buffer,
  setField,
  onClose,
  onSave,
  saving,
}: {
  row: AuditRow;
  buffer: Partial<AuditRow>;
  setField: <K extends keyof AuditRow>(field: K, value: AuditRow[K]) => void;
  onClose: () => void;
  onSave: () => void;
  saving: boolean;
}) {
  const get = <K extends keyof AuditRow>(field: K): AuditRow[K] =>
    (field in buffer ? (buffer as AuditRow)[field] : row[field]);
  const dirty = Object.keys(buffer).length > 0;

  // Esc to close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 bg-black/60 z-40" onClick={onClose} />
      <div className="fixed top-0 right-0 bottom-0 w-full max-w-[520px] bg-[#0d0f12] border-l border-gray-800 z-50 overflow-y-auto">
        {/* Header */}
        <div className="sticky top-0 bg-[#0d0f12] border-b border-gray-800 px-6 py-4 flex items-center justify-between z-10">
          <div className="min-w-0">
            <div className="text-lg font-bold text-white truncate">{get('client_name') as string || '(unnamed)'}</div>
            <div className="text-xs text-gray-500 truncate">{get('email') as string}</div>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white p-2">
            <X size={18} />
          </button>
        </div>

        {/* Sections */}
        <div className="px-6 py-5 space-y-6">
          <Section title="Identity">
            <Field label="Client name">
              <PanelText value={(get('client_name') as string) ?? ''} onChange={(v) => setField('client_name', v)} />
            </Field>
            <Field label="Email">
              <PanelText value={(get('email') as string) ?? ''} onChange={(v) => setField('email', v)} />
            </Field>
            <Field label="Phone">
              <PanelText value={(get('phone') as string) ?? ''} onChange={(v) => setField('phone', v)} />
            </Field>
          </Section>

          <Section title="Deal">
            <Field label="Closer">
              <PanelText value={(get('closer') as string) ?? ''} onChange={(v) => setField('closer', v)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Build Price">
                <PanelNum
                  value={get('build_value') as number | string | null}
                  onChange={(v) => setField('build_value', v as AuditRow['build_value'])}
                />
              </Field>
              <Field label="Deposit $">
                <PanelNum
                  value={get('deposit') as number | string | null}
                  onChange={(v) => setField('deposit', v as AuditRow['deposit'])}
                />
              </Field>
            </div>
          </Section>

          <Section title="Pipeline">
            <Field label="Status">
              <PanelSelect
                value={(get('status') as string) ?? ''}
                options={STATUS_OPTIONS}
                onChange={(v) => setField('status', v)}
              />
            </Field>
            <Field label="Objection (free text)">
              <PanelTextarea
                value={(get('objection') as string) ?? ''}
                onChange={(v) => setField('objection', v)}
              />
            </Field>
            <Field label="Objection category">
              <PanelSelect
                value={(get('objection_category') as string) ?? ''}
                options={OBJECTION_CATEGORY_OPTIONS}
                onChange={(v) => setField('objection_category', v)}
                placeholder="None"
                allowClear
              />
            </Field>
          </Section>

          <Section title="Dates">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Deposit date">
                <PanelDate value={(get('audit_date') as string) ?? null} onChange={(v) => setField('audit_date', v)} />
              </Field>
              <Field label="Kickoff date">
                <PanelDate value={(get('kickoff_date') as string) ?? null} onChange={(v) => setField('kickoff_date', v)} />
              </Field>
            </div>
            <Field label="Call booked?">
              <PanelBool value={get('kickoff_booked') as boolean | null} onChange={(v) => setField('kickoff_booked', v)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Last FU">
                <PanelDate value={(get('last_fu_date') as string) ?? null} onChange={(v) => setField('last_fu_date', v)} />
              </Field>
              <Field label="Next FU">
                <PanelDate value={(get('follow_up_date') as string) ?? null} onChange={(v) => setField('follow_up_date', v)} />
              </Field>
            </div>
          </Section>

          <Section title="Call recordings">
            <Field label="Sales call link (deposit call)">
              <PanelText value={(get('sales_call_link') as string) ?? ''} onChange={(v) => setField('sales_call_link', v)} placeholder="https://…" />
            </Field>
            <Field label="Audit call link (kickoff)">
              <PanelText value={(get('audit_call_link') as string) ?? ''} onChange={(v) => setField('audit_call_link', v)} placeholder="https://…" />
            </Field>
          </Section>

          <Section title="Prep docs (AI engineer)">
            <Field label="ROI Report URL">
              <PanelText value={(get('roi_report_url') as string) ?? ''} onChange={(v) => setField('roi_report_url', v)} placeholder="https://…" />
            </Field>
            <Field label="Pricing tier URL">
              <PanelText value={(get('pricing_tier_url') as string) ?? ''} onChange={(v) => setField('pricing_tier_url', v)} placeholder="https://…" />
            </Field>
          </Section>

          <Section title="Notes">
            <PanelTextarea
              value={(get('context_notes') as string) ?? ''}
              onChange={(v) => setField('context_notes', v)}
              rows={6}
            />
          </Section>
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 bg-[#0d0f12] border-t border-gray-800 px-6 py-4 flex items-center justify-between">
          <div className="text-xs text-gray-500">
            {dirty ? `${Object.keys(buffer).length} field${Object.keys(buffer).length === 1 ? '' : 's'} changed` : 'No changes'}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="text-sm text-gray-400 hover:text-white px-4 py-2"
            >
              Cancel
            </button>
            <button
              onClick={onSave}
              disabled={!dirty || saving}
              className="bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:cursor-not-allowed text-white text-sm font-semibold px-5 py-2 rounded-lg"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-[11px] uppercase tracking-[0.18em] text-gray-500 font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-xs text-gray-400 mb-1">{label}</div>
      {children}
    </label>
  );
}

function PanelText({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
    />
  );
}

function PanelTextarea({ value, onChange, rows = 3 }: { value: string; onChange: (v: string) => void; rows?: number }) {
  return (
    <textarea
      value={value}
      rows={rows}
      onChange={(e) => onChange(e.target.value)}
      className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-blue-500 resize-y"
    />
  );
}

function PanelNum({ value, onChange }: { value: number | string | null; onChange: (v: number | null) => void }) {
  const v = value === null || value === undefined || value === '' ? '' : String(value);
  return (
    <div className="flex items-center bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 focus-within:border-blue-500">
      <span className="text-gray-500 text-sm mr-1">$</span>
      <input
        type="text"
        inputMode="decimal"
        value={v}
        placeholder="—"
        onChange={(e) => {
          const cleaned = e.target.value.replace(/[^\d.]/g, '');
          onChange(cleaned === '' ? null : Number(cleaned));
        }}
        className="bg-transparent text-sm text-white outline-none w-full font-mono"
      />
    </div>
  );
}

function PanelDate({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  return (
    <input
      type="date"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
    />
  );
}

function PanelBool({ value, onChange }: { value: boolean | null; onChange: (v: boolean | null) => void }) {
  const opt = (label: string, val: boolean | null, color: string) => (
    <button
      onClick={() => onChange(val)}
      className={`flex-1 px-3 py-2 text-sm font-semibold rounded-lg border transition-colors ${
        value === val
          ? `${color} border-current`
          : 'bg-gray-900/60 text-gray-500 border-gray-700 hover:text-gray-300'
      }`}
    >
      {label}
    </button>
  );
  return (
    <div className="flex gap-2">
      {opt('Yes', true, 'bg-emerald-500/15 text-emerald-300')}
      {opt('No', false, 'bg-red-500/15 text-red-300')}
      {opt('—', null, 'bg-gray-500/15 text-gray-300')}
    </div>
  );
}

function PanelSelect({
  value,
  options,
  onChange,
  placeholder,
  allowClear,
}: {
  value: string;
  options: PillSelectOption[];
  onChange: (v: string) => void;
  placeholder?: string;
  allowClear?: boolean;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
    >
      <option value="">{placeholder ?? '—'}</option>
      {allowClear && value && <option value="">Clear</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

/* ── tiny helper components ──────────────────────────────────────────── */

function Stat({ label, value, subtitle, accent }: { label: string; value: string; subtitle?: string; accent?: string }) {
  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-4">
      <div className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${accent ?? 'text-white'}`}>{value || '—'}</div>
      {subtitle && <div className="text-xs text-gray-500 mt-1">{subtitle}</div>}
    </div>
  );
}

function FilterableTh<T extends { id: string }>({
  width,
  label,
  rows,
  getValue,
  explicitOptions,
  value,
  onChange,
  allowNoneOption,
}: {
  width?: number;
  label: string;
  column?: string;
  rows: T[];
  getValue: (r: T) => string | null | undefined;
  explicitOptions?: { value: string; label: string }[];
  value: string | null;
  onChange: (v: string | null) => void;
  allowNoneOption?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [open]);

  // Recompute menu position whenever it opens. Anchored to the trigger
  // button using getBoundingClientRect so it can't get clipped by the
  // <th>/<thead> overflow context. Re-fires on scroll/resize so the
  // popup tracks the trigger if the page moves.
  useEffect(() => {
    if (!open) return;
    const update = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      setMenuPos({ top: rect.bottom + 4, left: rect.left });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  const options = useMemo(() => {
    if (explicitOptions) return explicitOptions;
    const set = new Set<string>();
    for (const r of rows) {
      const v = getValue(r);
      if (v && String(v).trim()) set.add(String(v).trim());
    }
    return Array.from(set).sort().map((v) => ({ value: v, label: v }));
  }, [rows, getValue, explicitOptions]);

  const active = value !== null;

  return (
    <th
      className="text-left px-3 py-2 font-semibold whitespace-nowrap"
      style={width ? { width: `${width}px` } : undefined}
    >
      <span className="inline-flex items-center gap-1">
        <button
          ref={triggerRef}
          onClick={() => setOpen((o) => !o)}
          className={`inline-flex items-center gap-1 hover:text-white ${active ? 'text-blue-300' : ''}`}
        >
          <span>{label}</span>
          <span className={`text-[10px] ${active ? 'text-blue-400' : 'text-gray-500'}`}>▾</span>
        </button>
        {active && (
          <button
            onClick={() => { onChange(null); setOpen(false); }}
            className="text-[10px] text-blue-400 hover:text-white"
            title="Clear filter"
          >
            ×
          </button>
        )}
      </span>
      {open && menuPos && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, width: 220 }}
          className="z-[100] bg-[#0d0f12] border border-gray-700 rounded-lg shadow-2xl py-1 max-h-[360px] overflow-y-auto"
        >
          <button
            onClick={() => { onChange(null); setOpen(false); }}
            className={`w-full text-left px-3 py-1.5 text-xs hover:bg-gray-800/60 ${value === null ? 'text-blue-300' : 'text-gray-400'}`}
          >
            All
          </button>
          {options.map((o) => (
            <button
              key={o.value}
              onClick={() => { onChange(o.value); setOpen(false); }}
              className={`w-full text-left px-3 py-1.5 text-xs hover:bg-gray-800/60 ${value === o.value ? 'text-blue-300' : 'text-gray-200'}`}
            >
              {o.label}
            </button>
          ))}
          {allowNoneOption && (
            <button
              onClick={() => { onChange('__none__'); setOpen(false); }}
              className={`w-full text-left px-3 py-1.5 text-xs italic hover:bg-gray-800/60 ${value === '__none__' ? 'text-blue-300' : 'text-gray-500'}`}
            >
              — Unassigned —
            </button>
          )}
        </div>,
        document.body,
      )}
    </th>
  );
}

/** Click-to-cycle sortable header: null → asc → desc → null. Pure label;
    no filter popup. Used for numeric/date columns where a dropdown of
    distinct values doesn't make sense. */
function SortableTh({
  width,
  label,
  sortKey,
  sort,
  onSort,
}: {
  width?: number;
  label: string;
  sortKey: string;
  sort: { col: string; dir: 'asc' | 'desc' } | null;
  onSort: (key: string) => void;
}) {
  const dir = sort?.col === sortKey ? sort.dir : null;
  return (
    <th
      className="text-left px-3 py-2 font-semibold whitespace-nowrap"
      style={width ? { width: `${width}px` } : undefined}
    >
      <button
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 hover:text-white ${dir ? 'text-blue-300' : ''}`}
      >
        <span>{label}</span>
        <span className={`text-[9px] ${dir ? 'text-blue-400' : 'text-gray-600'}`}>
          {dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : '↕'}
        </span>
      </button>
    </th>
  );
}

/** Combined header for Call Booked: filter (Booked / Needs booking) +
    sort by kickoff date in one cell. */
function CallBookedHeader({
  width,
  value,
  onChange,
  sort,
  onSort,
}: {
  width?: number;
  value: string | null;
  onChange: (v: string | null) => void;
  sort: { col: string; dir: 'asc' | 'desc' } | null;
  onSort: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const update = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      setMenuPos({ top: rect.bottom + 4, left: rect.left });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);
  const dir = sort?.col === 'kickoff_date' ? sort.dir : null;
  const active = value !== null;
  return (
    <th
      className="text-left px-3 py-2 font-semibold whitespace-nowrap"
      style={width ? { width: `${width}px` } : undefined}
    >
      <span className="inline-flex items-center gap-1">
        <button
          ref={triggerRef}
          onClick={() => setOpen((o) => !o)}
          className={`inline-flex items-center gap-1 hover:text-white ${active ? 'text-blue-300' : ''}`}
        >
          <span>Call Booked</span>
          <span className={`text-[10px] ${active ? 'text-blue-400' : 'text-gray-500'}`}>▾</span>
        </button>
        <button
          onClick={() => onSort('kickoff_date')}
          className={`text-[9px] hover:text-white ${dir ? 'text-blue-400' : 'text-gray-600'}`}
          title="Sort by date"
        >
          {dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : '↕'}
        </button>
        {active && (
          <button onClick={() => onChange(null)} className="text-[10px] text-blue-400 hover:text-white">×</button>
        )}
      </span>
      {open && menuPos && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, width: 200 }}
          className="z-[100] bg-[#0d0f12] border border-gray-700 rounded-lg shadow-2xl py-1"
        >
          <button onClick={() => { onChange(null); setOpen(false); }} className={`w-full text-left px-3 py-1.5 text-xs hover:bg-gray-800/60 ${value === null ? 'text-blue-300' : 'text-gray-400'}`}>All</button>
          <button onClick={() => { onChange('booked'); setOpen(false); }} className={`w-full text-left px-3 py-1.5 text-xs hover:bg-gray-800/60 ${value === 'booked' ? 'text-blue-300' : 'text-gray-200'}`}>Booked</button>
          <button onClick={() => { onChange('not_booked'); setOpen(false); }} className={`w-full text-left px-3 py-1.5 text-xs hover:bg-gray-800/60 ${value === 'not_booked' ? 'text-blue-300' : 'text-gray-200'}`}>Needs booking</button>
        </div>,
        document.body,
      )}
    </th>
  );
}

function Th({ children, width }: { children?: React.ReactNode; width?: number }) {
  return (
    <th
      className="text-left px-3 py-2 font-semibold whitespace-nowrap"
      style={width ? { width: `${width}px`, minWidth: `${width}px` } : undefined}
    >
      {children}
    </th>
  );
}

function Td({ children }: { children?: React.ReactNode }) {
  // overflow-hidden + min-w-0 so children that exceed the table-fixed
  // column width don't bleed into the next cell. PillSelect dropdowns
  // use a portal so they still render above the clip box.
  return <td className="px-3 py-2 align-top overflow-hidden">{children}</td>;
}

function TextInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const [local, setLocal] = useState(value);
  useEffect(() => { setLocal(value); }, [value]);
  return (
    <input
      type="text"
      value={local}
      placeholder={placeholder ?? '—'}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={() => { if (local !== value) onChange(local); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') { setLocal(value); (e.target as HTMLInputElement).blur(); }
      }}
      className={`bg-transparent text-gray-200 outline-none focus:bg-gray-800/60 rounded px-2 py-1 text-sm w-full ${className ?? ''}`}
    />
  );
}

function NumInput({
  value,
  onChange,
  prefix,
}: {
  value: number | string | null;
  onChange: (v: number | null) => void;
  prefix?: string;
}) {
  const initial = value === null || value === undefined || value === '' ? '' : String(value);
  const [local, setLocal] = useState(initial);
  useEffect(() => { setLocal(initial); }, [initial]);
  return (
    <div className="flex items-center gap-1">
      {prefix && <span className="text-gray-500 text-xs">{prefix}</span>}
      <input
        type="text"
        inputMode="decimal"
        value={local}
        placeholder="—"
        onChange={(e) => setLocal(e.target.value.replace(/[^\d.]/g, ''))}
        onBlur={() => {
          const n = local === '' ? null : Number(local);
          const before = value === null || value === undefined || value === '' ? null : Number(value);
          if (n !== before) onChange(n);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') { setLocal(initial); (e.target as HTMLInputElement).blur(); }
        }}
        className="bg-transparent text-gray-200 outline-none focus:bg-gray-800/60 rounded px-1 py-1 text-sm w-20 font-mono"
      />
    </div>
  );
}

function DateInput({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  const v = value ?? '';
  return (
    <input
      type="date"
      value={v}
      onChange={(e) => onChange(e.target.value || null)}
      className="bg-transparent text-gray-300 outline-none focus:bg-gray-800/60 rounded px-2 py-1 text-xs"
    />
  );
}

/**
 * Call Booked cell — shows the kickoff date+time when set, or a red
 * "Needs booking" pill when missing. Click to edit.
 */
function CallBookedCell({
  kickoffAt,
  kickoffDate,
  status,
  onChange,
}: {
  kickoffAt: string | null | undefined;
  kickoffDate: string | null | undefined;
  status?: string;
  onChange: (v: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  // "Booked" if any of: status flagged ROI Audit Call Booked, kickoff_date,
  // or full kickoff_at timestamp. Closer can never see a booked status
  // without the green Yes badge (Pat's rule 2026-05-06).
  const isBooked = !!(kickoffDate || kickoffAt) || status === 'ROI Audit Call Booked';

  if (editing) {
    return (
      <input
        autoFocus
        type="date"
        value={kickoffDate ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') setEditing(false); }}
        className="bg-gray-800 border border-gray-700 text-gray-200 outline-none rounded px-2 py-1 text-xs w-full"
      />
    );
  }

  if (!isBooked) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="inline-flex items-center text-[11px] font-bold uppercase tracking-wider px-2 py-1 rounded border bg-red-500/15 text-red-300 border-red-500/40 hover:bg-red-500/25"
      >
        ! Needs booking
      </button>
    );
  }

  // Booked — always show the green "Yes" pill, plus the date/time when known.
  const dateIso = kickoffDate ?? (kickoffAt ? kickoffAt.slice(0, 10) : null);
  const dateStr = fmtShortDate(dateIso);
  let timeStr = '';
  if (kickoffAt) {
    timeStr = new Date(kickoffAt).toLocaleString('en-US', {
      hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York',
    });
  }
  const badge = relativeBadge(dateIso);

  return (
    <button
      onClick={() => setEditing(true)}
      className="text-left w-full hover:bg-gray-800/40 rounded px-1 py-1 group whitespace-nowrap"
      title="Click to edit"
    >
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border bg-emerald-500/15 text-emerald-300 border-emerald-500/40">
          Yes
        </span>
        {dateStr && (
          <span className="text-xs text-gray-300 group-hover:text-white">
            {dateStr}{timeStr ? <span className="text-gray-500"> · {timeStr}</span> : null}
          </span>
        )}
      </div>
      {badge && (
        <span className={`mt-0.5 inline-block text-[10px] font-semibold uppercase tracking-wide rounded px-1.5 py-0 border ${RELATIVE_TONE_CLASS[badge.tone]}`}>
          {badge.text}
        </span>
      )}
    </button>
  );
}

/**
 * Hot-list-style date cell: shows "May 6, 26" plus an optional relative
 * badge ("today", "in 1d", "5d late"). Click to edit — toggles to a real
 * <input type="date"> for that one row only, then back to formatted view.
 */
function FormattedDateCell({
  value,
  onChange,
  showRelative,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  showRelative?: boolean;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <input
        autoFocus
        type="date"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') setEditing(false); }}
        className="bg-gray-800 border border-gray-700 text-gray-200 outline-none rounded px-2 py-1 text-xs w-full"
      />
    );
  }

  const formatted = fmtShortDate(value);
  const badge = showRelative ? relativeBadge(value) : null;

  return (
    <button
      onClick={() => setEditing(true)}
      className="text-left w-full hover:bg-gray-800/40 rounded px-1 py-1 group whitespace-nowrap"
      title={value ?? 'Click to set date'}
    >
      <div className={`text-sm whitespace-nowrap ${formatted ? 'text-gray-200 group-hover:text-white' : 'text-gray-600 italic'}`}>
        {formatted || '—'}
      </div>
      {badge && (
        <span
          className={`mt-0.5 inline-flex items-center text-[10px] font-semibold uppercase tracking-wide rounded px-1.5 py-0 border whitespace-nowrap ${RELATIVE_TONE_CLASS[badge.tone]}`}
        >
          {badge.text}
        </span>
      )}
    </button>
  );
}

function BoolCell({
  value,
  onChange,
}: {
  value: boolean | null;
  onChange: (v: boolean | null) => void;
}) {
  // Tri-state: null → Yes → No → null
  const next = (cur: boolean | null) => (cur === null ? true : cur === true ? false : null);
  const colour = value === true ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : value === false ? 'bg-red-500/15 text-red-300 border-red-500/30'
                : 'bg-gray-800/40 text-gray-500 border-gray-700';
  const label = value === true ? 'Yes' : value === false ? 'No' : '—';
  return (
    <button
      onClick={() => onChange(next(value))}
      className={`text-[11px] font-semibold border rounded px-2 py-0.5 ${colour}`}
    >
      {label}
    </button>
  );
}

function UrlPill({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [local, setLocal] = useState(value ?? '');
  useEffect(() => { setLocal(value ?? ''); }, [value]);

  if (editing) {
    return (
      <input
        autoFocus
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={() => {
          setEditing(false);
          const v = local.trim() || null;
          if (v !== value) onChange(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') { setLocal(value ?? ''); setEditing(false); }
        }}
        placeholder="https://…"
        className="bg-gray-800 text-gray-200 outline-none rounded px-2 py-0.5 text-xs w-44"
      />
    );
  }

  if (value) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-blue-400">
        <a href={value} target="_blank" rel="noopener noreferrer" className="hover:underline">
          {label}
        </a>
        <ExternalLink size={10} />
        <button onClick={() => setEditing(true)} className="text-gray-600 hover:text-white text-[10px] ml-1">
          edit
        </button>
      </span>
    );
  }

  return (
    <button
      onClick={() => setEditing(true)}
      className="text-[10px] text-gray-600 hover:text-blue-400 italic"
    >
      + {label}
    </button>
  );
}
