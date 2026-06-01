// Coaching tab on the Closer Profile page.
//
// Pat 2026-05-14 Phase 6: per-call coaching logs scored across 13
// dimensions (1-10 each), with action items that default to a 48h
// check-in cadence. The closer sees their own coaching on their share
// link; Pat creates the logs from the internal page (and from the
// manager-scope share link).
//
// v1 scope:
//   - List of past coaching logs (expandable to see dimension scores + notes)
//   - "New coaching log" modal with all 13 dimensions + summary + action items
//   - Action items panel — open + overdue items front, completed below
//   - Mark-complete + check-in-note flows
//
// Out of scope (follow-up ships):
//   - Slack notification on 48h check-in due
//   - Closer self-submitting reflections
//   - Editing an existing log

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2, Plus, X as XIcon, ExternalLink, AlertTriangle, CheckCircle2, Circle,
  ChevronDown, ChevronUp, GraduationCap, Trash2, Pencil, Video, FileText, Clock,
} from 'lucide-react';
import RadarChart from '@/components/sales/RadarChart';

interface Dimension { key: string; label: string; hint: string }
type DimensionScores = Record<string, { score: number | null; notes: string | null }>;

/**
 * Sales call recording surfaced under Coaching — pulled from t04 with
 * coaching-log join so each row knows whether it's been graded yet.
 * Mirrors the CallRecordingItem in lib/sales/closer-coaching.ts.
 */
interface CallRecording {
  id: string;
  source: string;
  call_date: string;
  call_title: string | null;
  prospect_name: string | null;
  duration_min: number | null;
  recording_url: string | null;
  transcript_url: string | null;
  qual_score: number | null;
  qual_summary: string | null;
  motivation_to_show: string | null;
  pain_points: string[] | null;
  desires_goals: string[] | null;
  objections: string[] | null;
  buying_questions: string[] | null;
  why_didnt_close: string | null;
  offer: string | null;
  coaching_log_id: string | null;
  coaching_log_score: number | null;
}

interface CoachingLog {
  id: string;
  closer_email: string;
  call_date: string;
  prospect_name: string | null;
  prospect_email: string | null;
  grain_recording_url: string | null;
  /** Screen-recorded Zoom walkthrough of the audit (migration 0081). */
  zoom_breakdown_url: string | null;
  call_outcome: string | null;
  /** Sum of dimension scores. /150 max for the 15-dim framework. */
  overall_score: number | null;
  dimension_scores: DimensionScores;
  pros: string | null;
  feedback: string | null;
  /** Legacy single-narrative field. */
  summary: string | null;
  coached_by: string;
  created_at: string;
}

interface ActionItem {
  id: string;
  closer_email: string;
  coaching_log_id: string | null;
  description: string;
  due_at: string;
  status: 'open' | 'checked_in' | 'completed' | 'overdue' | 'skipped';
  check_in_note: string | null;
  checked_in_at: string | null;
  completed_at: string | null;
}

interface CoachingResponse {
  closer_email: string;
  logs: CoachingLog[];
  action_items: ActionItem[];
  dimensions: Dimension[];
  call_recordings: CallRecording[];
  schema_missing: boolean;
}

const fmtDate = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso.length > 10 ? iso : iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
const fmtDateTime = (iso: string) => {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

function plus48h(): string {
  return new Date(Date.now() + 48 * 3600 * 1000).toISOString();
}
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const OUTCOMES = [
  { value: 'closed',      label: 'Closed' },
  { value: 'no_close',    label: 'No close' },
  { value: 'no_show',     label: 'No show' },
  { value: 'rescheduled', label: 'Rescheduled' },
  { value: 'other',       label: 'Other' },
];
const OUTCOME_LABEL: Record<string, string> = Object.fromEntries(OUTCOMES.map(o => [o.value, o.label]));

export default function CloserCoachingTab({
  closerEmail,
  buildCoachingUrl,
  /** When true, hide the "New coaching log" CTA (closer-scope share view). */
  readOnlyLogs = false,
}: {
  closerEmail: string;
  /** Build URL for GET/POST/PATCH. Defaults to internal cookie-auth route. */
  buildCoachingUrl?: () => string;
  readOnlyLogs?: boolean;
}) {
  const [data, setData] = useState<CoachingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  /** Most-recent log auto-expands so the page reads at-a-glance without
   *  needing a click. Set to null after load() to collapse all. */
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);
  /** When set, the modal opens in Edit mode pre-filled with this log. */
  const [editingLog, setEditingLog] = useState<CoachingLog | null>(null);
  /** When set, the modal opens in CREATE mode pre-filled with the
   *  metadata of this t04 call recording (date / prospect / URL). The
   *  manager still grades dimensions + writes pros/feedback. */
  const [prefillFromCall, setPrefillFromCall] = useState<CallRecording | null>(null);

  // Pat 2026-05-19: the team-level Call Coaching page deep-links here
  // with ?new=1 when the manager clicks "+ New Session" with a closer
  // selected. Open the modal automatically on arrival.
  useEffect(() => {
    if (typeof window === 'undefined' || readOnlyLogs) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('new') === '1') {
      setShowNewModal(true);
      // Strip the param so a back nav / refresh doesn't reopen it.
      params.delete('new');
      const next = params.toString();
      const url = window.location.pathname + (next ? `?${next}` : '');
      window.history.replaceState({}, '', url);
    }
  }, [readOnlyLogs]);

  const url = buildCoachingUrl
    ? buildCoachingUrl()
    : `/api/sales/coaching?closer=${encodeURIComponent(closerEmail)}`;

  const load = useCallback(() => {
    setLoading(true);
    setErr(null);
    fetch(url)
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'load failed');
        return j as CoachingResponse;
      })
      .then(j => {
        setData(prev => {
          // First-load only: auto-expand the most recent log so the
          // page reads at-a-glance. Reloads (after edit/delete) don't
          // re-expand if the user manually collapsed.
          if (prev === null && j.logs[0]?.id) {
            setExpandedLogId(j.logs[0].id);
          }
          return j;
        });
      })
      .catch(e => setErr(String(e instanceof Error ? e.message : e)))
      .finally(() => setLoading(false));
  }, [url]);

  useEffect(() => { load(); }, [load]);

  async function deleteLog(logId: string) {
    if (!confirm('Delete this coaching log? Action items attached to it will also be removed. This cannot be undone.')) return;
    setErr(null);
    try {
      // Build the DELETE URL — public mirror uses ?t=<token>, internal uses ?closer=
      let delUrl: string;
      if (buildCoachingUrl) {
        const base = buildCoachingUrl();
        const sep = base.includes('?') ? '&' : '?';
        delUrl = `${base}${sep}log_id=${encodeURIComponent(logId)}`;
      } else {
        delUrl = `/api/sales/coaching?closer=${encodeURIComponent(closerEmail)}&log_id=${encodeURIComponent(logId)}`;
      }
      const res = await fetch(delUrl, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `delete failed (${res.status})`);
      }
      load();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    }
  }

  async function updateItem(itemId: string, patch: Partial<{ status: ActionItem['status']; check_in_note: string }>) {
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action_item_id: itemId,
          closer_email: closerEmail,
          ...patch,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setErr(j.error || 'update failed');
        return;
      }
      load();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    }
  }

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-12 text-white/40 text-sm">
        <Loader2 size={14} className="animate-spin mr-2" /> Loading coaching…
      </div>
    );
  }
  if (!data) return null;

  const openItems = data.action_items.filter(i => i.status === 'open' || i.status === 'overdue' || i.status === 'checked_in');
  const doneItems = data.action_items.filter(i => i.status === 'completed' || i.status === 'skipped');

  return (
    <div className="px-6 py-5 space-y-5 max-w-[1480px] mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="text-sm text-white/70 inline-flex items-center gap-2">
          <GraduationCap size={14} className="text-orange-400" />
          Coaching logs scored across {data.dimensions.length} dimensions, with 48h action-item check-ins.
        </div>
        {!readOnlyLogs && (
          <button
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-orange-700 hover:bg-orange-600 rounded text-sm font-semibold text-white"
          >
            <Plus size={14} /> New coaching log
          </button>
        )}
      </div>

      {data.schema_missing && (
        <div className="bg-amber-900/40 border border-amber-700 rounded-lg p-3 text-xs text-amber-100 flex items-start gap-2">
          <AlertTriangle size={14} className="text-amber-400 mt-0.5 flex-shrink-0" />
          <div>
            <div className="font-semibold text-amber-200">Database setup required</div>
            <div className="mt-0.5">
              The coaching tables don&apos;t exist yet. Apply <code className="font-mono bg-black/40 px-1 rounded">supabase/migrations/0058_coaching.sql</code> to enable saving logs and action items.
            </div>
          </div>
        </div>
      )}
      {err && (
        <div className="bg-rose-900/40 border border-rose-600 rounded px-4 py-2 text-sm text-rose-100">⚠ {err}</div>
      )}

      {/* Action items panel — top of the tab so it's the first thing closer sees */}
      <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4">
        <div className="text-sm text-white font-semibold mb-2 inline-flex items-center gap-2">
          <Circle size={11} className="text-amber-300" /> Action items
          <span className="text-white/30 font-normal">({openItems.length} open / {doneItems.length} done)</span>
        </div>
        {openItems.length === 0 && doneItems.length === 0 ? (
          <div className="text-sm text-white/30 py-4 text-center">No action items yet. Create a coaching log to spawn some.</div>
        ) : (
          <div className="space-y-1.5">
            {openItems.map(it => (
              <ActionItemRow key={it.id} item={it} onUpdate={updateItem} />
            ))}
            {doneItems.length > 0 && (
              <div className="pt-2 mt-2 border-t border-white/[0.06] space-y-1.5 opacity-60">
                {doneItems.slice(0, 5).map(it => (
                  <ActionItemRow key={it.id} item={it} onUpdate={updateItem} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sales Call Recordings — Pat 2026-05-19 (PDF spec). Lists
          every t04 call for this closer so the manager can scan + pick
          which to audit. Each row exposes the AI-extracted strengths /
          objections / outcome so the manager doesn't have to open the
          recording to triage. "Grade this call" pre-fills the New
          Coaching Log modal. */}
      <SalesCallRecordingsSection
        calls={data.call_recordings ?? []}
        onGrade={readOnlyLogs ? undefined : (call) => setPrefillFromCall(call)}
        onEditGrade={readOnlyLogs ? undefined : (log) => setEditingLog(log)}
        logsById={Object.fromEntries(data.logs.map(l => [l.id, l]))}
      />

      {/* Coaching log header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-white font-bold text-lg inline-flex items-center gap-2">
          Coaching Log
          <span className="text-white/30 font-normal text-sm">{data.logs.length} session{data.logs.length === 1 ? '' : 's'}</span>
        </h2>
      </div>

      {/* Past logs — full-width radar card per session */}
      {data.logs.length === 0 ? (
        <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl px-6 py-12 text-center">
          <GraduationCap size={32} className="text-white/20 mx-auto mb-3" />
          <div className="text-white font-semibold text-base mb-1">No coaching logs yet</div>
          <div className="text-sm text-white/40 max-w-md mx-auto mb-4">
            Grade a call across all {data.dimensions.length} dimensions, capture Pros + Feedback, and spawn action items with a 48-hour check-in.
          </div>
          {!readOnlyLogs && (
            <button
              onClick={() => setShowNewModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-md text-sm font-semibold text-white"
            >
              <Plus size={14} /> Create your first coaching log
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {data.logs.map(log => (
            <CoachingLogCard
              key={log.id}
              log={log}
              dimensions={data.dimensions}
              actionItems={data.action_items.filter(it => it.coaching_log_id === log.id)}
              expanded={expandedLogId === log.id}
              onToggle={() => setExpandedLogId(expandedLogId === log.id ? null : log.id)}
              onUpdateItem={updateItem}
              onEdit={readOnlyLogs ? undefined : () => setEditingLog(log)}
              onDelete={readOnlyLogs ? undefined : () => deleteLog(log.id)}
            />
          ))}
        </div>
      )}

      {(showNewModal || editingLog || prefillFromCall) && (
        <NewCoachingLogModal
          closerEmail={closerEmail}
          dimensions={data.dimensions}
          postUrl={url}
          editingLog={editingLog}
          prefillFromCall={prefillFromCall}
          onClose={() => { setShowNewModal(false); setEditingLog(null); setPrefillFromCall(null); }}
          onSaved={() => { setShowNewModal(false); setEditingLog(null); setPrefillFromCall(null); load(); }}
        />
      )}
    </div>
  );
}

function CoachingLogCard({
  log,
  dimensions,
  actionItems,
  expanded,
  onToggle,
  onUpdateItem,
  onEdit,
  onDelete,
}: {
  log: CoachingLog;
  dimensions: Dimension[];
  actionItems: ActionItem[];
  expanded: boolean;
  onToggle: () => void;
  onUpdateItem: (id: string, patch: Partial<{ status: ActionItem['status']; check_in_note: string }>) => void;
  /** Optional — when provided, renders Edit + Delete buttons in the
   *  expanded log details. Closer-scope share-link view passes nothing
   *  here so closers can't edit their own grade. */
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const maxScore = dimensions.length * 10;
  const totalScore = log.overall_score ?? null;
  const pct = totalScore != null && maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : null;
  const doneItems = actionItems.filter(a => a.status === 'completed').length;
  const totalItems = actionItems.length;
  // Title pattern matches Pat's spec: "Prospect Name — May 12"
  const title = log.prospect_name
    ? `${log.prospect_name} — ${fmtDate(log.call_date).replace(/, \d{4}$/, '')}`
    : `${fmtDate(log.call_date)}`;

  const radarVertices = dimensions.map(d => ({
    label: d.label,
    score: Number(log.dimension_scores?.[d.key]?.score ?? 0),
  }));

  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl overflow-hidden">
      {/* Header strip */}
      <button
        onClick={onToggle}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-gray-800/20 text-left"
      >
        <div className="flex items-center gap-3 min-w-0">
          {pct != null && (
            <div className={`size-12 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${
              pct >= 80 ? 'bg-emerald-900/40 text-emerald-300 border border-emerald-700/40' :
              pct >= 60 ? 'bg-amber-900/40 text-amber-300 border border-amber-700/40' :
                          'bg-rose-900/40 text-rose-300 border border-rose-700/40'
            }`}>
              {pct}%
            </div>
          )}
          <div className="min-w-0">
            <div className="text-white font-semibold text-sm truncate">{title}</div>
            <div className="text-[11px] text-white/30 mt-0.5">
              Score: <span className="text-white/70 tabular-nums">{totalScore ?? '—'}/{maxScore}</span>
              {log.call_outcome && (
                <span className="ml-2 px-1.5 py-0.5 bg-gray-800 text-white/70 rounded text-[10px] uppercase tracking-wider">
                  {OUTCOME_LABEL[log.call_outcome] ?? log.call_outcome}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          {totalItems > 0 && (
            <span className={`text-[11px] font-medium px-2 py-1 rounded-full ${
              doneItems === totalItems ? 'bg-emerald-900/30 text-emerald-300 border border-emerald-700/40' :
              doneItems > 0          ? 'bg-amber-900/30 text-amber-300 border border-amber-700/40' :
                                       'bg-gray-800 text-white/40 border border-gray-700'
            }`}>
              {doneItems}/{totalItems} actions done
            </span>
          )}
          {log.grain_recording_url && (
            <a
              href={log.grain_recording_url} target="_blank" rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 text-[10px] font-semibold"
              title="Open call recording">
              <ExternalLink size={12}/> CALL
            </a>
          )}
          {log.zoom_breakdown_url && (
            <a
              href={log.zoom_breakdown_url} target="_blank" rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-purple-300 hover:text-purple-200 inline-flex items-center gap-1 text-[10px] font-semibold"
              title="Open Zoom breakdown">
              <ExternalLink size={12}/> ZOOM
            </a>
          )}
          {expanded ? <ChevronUp size={14} className="text-white/30"/> : <ChevronDown size={14} className="text-white/30"/>}
        </div>
      </button>

      {expanded && (
        <div className="px-4 pb-4 bg-black/20 space-y-4">
          {/* Radar + dimension grid */}
          <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-4 pt-4">
            <div className="flex items-center justify-center">
              <RadarChart vertices={radarVertices} size={240} color={pct != null && pct >= 80 ? '#34d399' : pct != null && pct >= 60 ? '#fbbf24' : '#f87171'} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1.5 self-start">
              {dimensions.map(d => {
                const v = log.dimension_scores?.[d.key];
                const score = v?.score ?? null;
                const notes = v?.notes ?? null;
                return (
                  <div key={d.key} className="flex items-start gap-2 text-xs bg-black/30 rounded px-2 py-1.5">
                    <div className="flex-1 min-w-0">
                      <div className="text-white/70">{d.label}</div>
                      {notes && <div className="text-[10px] text-white/30 mt-0.5">{notes}</div>}
                    </div>
                    <div className={`tabular-nums font-bold w-8 text-right ${
                      score == null ? 'text-white/20' :
                      score >= 8 ? 'text-emerald-300' :
                      score >= 6 ? 'text-amber-300' : 'text-rose-300'
                    }`}>
                      {score == null ? '—' : score}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pros + Feedback split */}
          {(log.pros || log.feedback || log.summary) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(log.pros || log.summary) && (
                <div className="bg-emerald-900/20 border border-emerald-700/40 rounded-lg p-3">
                  <div className="text-[10px] uppercase tracking-wider text-emerald-400 font-bold mb-1">PROS</div>
                  <div className="text-xs text-gray-200 whitespace-pre-wrap leading-relaxed">
                    {log.pros || log.summary}
                  </div>
                </div>
              )}
              {log.feedback && (
                <div className="bg-amber-900/20 border border-amber-700/40 rounded-lg p-3">
                  <div className="text-[10px] uppercase tracking-wider text-amber-400 font-bold mb-1">FEEDBACK</div>
                  <div className="text-xs text-gray-200 whitespace-pre-wrap leading-relaxed">
                    {log.feedback}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Action items — "Teach to Learn" */}
          {actionItems.length > 0 && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-white/40 font-bold mb-2 flex items-center gap-1.5">
                <GraduationCap size={11}/> Action Items — Teach to Learn
              </div>
              <div className="space-y-1.5">
                {actionItems.map(it => (
                  <ActionItemRow key={it.id} item={it} onUpdate={onUpdateItem}/>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-white/[0.06]">
            <div className="text-[10px] text-white/30">Coached by {log.coached_by} · {fmtDateTime(log.created_at)}</div>
            {(onEdit || onDelete) && (
              <div className="flex items-center gap-2">
                {onEdit && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onEdit(); }}
                    className="text-[11px] inline-flex items-center gap-1 px-2 py-1 border border-white/[0.08] hover:border-white/20 hover:bg-white/[0.04] rounded text-white/60 hover:text-white"
                  >
                    <Pencil size={11}/> Edit
                  </button>
                )}
                {onDelete && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onDelete(); }}
                    className="text-[11px] inline-flex items-center gap-1 px-2 py-1 border border-rose-700/40 hover:bg-rose-900/30 rounded text-rose-300 hover:text-rose-200"
                  >
                    <Trash2 size={11}/> Delete
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ActionItemRow({
  item,
  onUpdate,
}: {
  item: ActionItem;
  onUpdate: (id: string, patch: Partial<{ status: ActionItem['status']; check_in_note: string }>) => void;
}) {
  const [showNote, setShowNote] = useState(false);
  const [note, setNote] = useState(item.check_in_note ?? '');
  const overdue = item.status === 'overdue';
  const done = item.status === 'completed';
  const checkedIn = item.status === 'checked_in';

  return (
    <div className={`bg-black/30 border rounded px-3 py-2 ${
      overdue ? 'border-rose-700/60' : checkedIn ? 'border-cyan-700/40' : done ? 'border-white/[0.06]' : 'border-gray-700'
    }`}>
      <div className="flex items-start gap-2">
        <button
          onClick={() => onUpdate(item.id, { status: done ? 'open' : 'completed' })}
          className="mt-0.5 flex-shrink-0 text-white/30 hover:text-emerald-300"
          title={done ? 'Re-open' : 'Mark complete'}
        >
          {done ? <CheckCircle2 size={14} className="text-emerald-400"/> : <Circle size={14}/>}
        </button>
        <div className="flex-1 min-w-0">
          <div className={`text-sm ${done ? 'text-white/30 line-through' : 'text-gray-200'}`}>
            {item.description}
          </div>
          <div className="text-[10px] text-white/30 mt-0.5 flex items-center gap-2 flex-wrap">
            <span>Due {fmtDateTime(item.due_at)}</span>
            {overdue && <span className="text-rose-300 font-semibold">· OVERDUE</span>}
            {checkedIn && <span className="text-cyan-300">· checked in {item.checked_in_at && fmtDateTime(item.checked_in_at)}</span>}
            {done && item.completed_at && (
              <span className="text-emerald-400">· Implemented {fmtDate(item.completed_at)}</span>
            )}
          </div>
          {item.check_in_note && !showNote && (
            <div className="text-[11px] text-white/40 mt-1 italic">&ldquo;{item.check_in_note}&rdquo;</div>
          )}
          {showNote && (
            <div className="mt-1.5 flex items-center gap-1">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What progress have you made on this?"
                className="flex-1 bg-black/40 border border-gray-700 focus:border-cyan-500 rounded px-2 py-1 text-xs text-white outline-none"
                autoFocus
              />
              <button
                onClick={() => { onUpdate(item.id, { status: 'checked_in', check_in_note: note }); setShowNote(false); }}
                className="text-[11px] bg-cyan-700 hover:bg-cyan-600 px-2 py-1 rounded text-white font-semibold"
              >
                Save
              </button>
              <button
                onClick={() => { setShowNote(false); setNote(item.check_in_note ?? ''); }}
                className="text-[11px] text-white/30 hover:text-white px-1 py-1"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
        {!done && !showNote && (
          <button
            onClick={() => setShowNote(true)}
            className="text-[10px] text-cyan-300 hover:text-cyan-200 px-2 py-0.5 border border-cyan-700/40 hover:bg-cyan-900/30 rounded flex-shrink-0"
            title="Leave a 48h check-in note"
          >
            Check in
          </button>
        )}
      </div>
    </div>
  );
}

interface NewLogDraft {
  call_date: string;
  prospect_name: string;
  prospect_email: string;
  grain_recording_url: string;
  zoom_breakdown_url: string;
  call_outcome: string;
  overall_score: string;
  pros: string;
  feedback: string;
  dimension_scores: Record<string, { score: string; notes: string }>;
  action_items: Array<{ description: string; due_at: string }>;
}

function NewCoachingLogModal({
  closerEmail,
  dimensions,
  postUrl,
  editingLog,
  prefillFromCall,
  onClose,
  onSaved,
}: {
  closerEmail: string;
  dimensions: Dimension[];
  /** Used for POST (create) AND PATCH (edit). The route handler
   *  dispatches on body shape — POST creates a new log, PATCH with
   *  log_id updates the existing one. */
  postUrl: string;
  /** When set, the modal pre-fills with this log and saves via PATCH
   *  instead of POST. Action-item editing is intentionally NOT part
   *  of the edit flow; close + manage items in the panel above. */
  editingLog?: CoachingLog | null;
  /** When set (and editingLog isn't), the modal opens in CREATE mode
   *  with prospect_name + call_date + grain_recording_url pre-filled
   *  from the t04 row the manager clicked. Pat 2026-05-19. */
  prefillFromCall?: CallRecording | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = !!editingLog;
  const [draft, setDraft] = useState<NewLogDraft>(() => {
    if (editingLog) {
      const dim = Object.fromEntries(dimensions.map(d => {
        const v = editingLog.dimension_scores?.[d.key];
        return [d.key, {
          score: v?.score != null ? String(v.score) : '',
          notes: v?.notes ?? '',
        }];
      }));
      return {
        call_date: editingLog.call_date,
        prospect_name: editingLog.prospect_name ?? '',
        prospect_email: editingLog.prospect_email ?? '',
        grain_recording_url: editingLog.grain_recording_url ?? '',
        zoom_breakdown_url: editingLog.zoom_breakdown_url ?? '',
        call_outcome: editingLog.call_outcome ?? '',
        overall_score: editingLog.overall_score != null ? String(editingLog.overall_score) : '',
        pros: editingLog.pros ?? editingLog.summary ?? '',
        feedback: editingLog.feedback ?? '',
        dimension_scores: dim,
        action_items: [], // edit flow doesn't manage items (see panel)
      };
    }
    // Prefill from a t04 row that the manager clicked "Grade this call"
    // on. Only fills the metadata (date / prospect / URL) — the manager
    // still grades dimensions + writes pros/feedback by hand.
    if (prefillFromCall) {
      return {
        call_date: prefillFromCall.call_date || todayIso(),
        prospect_name: prefillFromCall.prospect_name ?? '',
        prospect_email: '',
        grain_recording_url: prefillFromCall.recording_url ?? '',
        zoom_breakdown_url: '',
        call_outcome: '',
        overall_score: '',
        pros: '',
        feedback: '',
        dimension_scores: Object.fromEntries(dimensions.map(d => [d.key, { score: '', notes: '' }])),
        action_items: [],
      };
    }
    return {
      call_date: todayIso(),
      prospect_name: '',
      prospect_email: '',
      grain_recording_url: '',
      zoom_breakdown_url: '',
      call_outcome: '',
      overall_score: '',
      pros: '',
      feedback: '',
      dimension_scores: Object.fromEntries(dimensions.map(d => [d.key, { score: '', notes: '' }])),
      action_items: [],
    };
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const maxScore = dimensions.length * 10;
  /** Sum of dimension scores — matches the /150 display in the screenshot. */
  const computedSum = (() => {
    const scores = Object.values(draft.dimension_scores)
      .map(d => Number(d.score))
      .filter(n => n > 0);
    if (scores.length === 0) return null;
    return scores.reduce((a, b) => a + b, 0);
  })();
  const computedPct = computedSum != null ? Math.round((computedSum / maxScore) * 100) : null;

  async function save() {
    setSaving(true);
    setErr(null);
    try {
      // Build dimension_scores JSON with numeric scores
      const dim: DimensionScores = {};
      for (const [k, v] of Object.entries(draft.dimension_scores)) {
        if (!v.score && !v.notes) continue;
        dim[k] = { score: v.score ? Number(v.score) : null, notes: v.notes || null };
      }
      const body: Record<string, unknown> = {
        closer_email: closerEmail,
        call_date: draft.call_date,
        prospect_name: draft.prospect_name || null,
        prospect_email: draft.prospect_email || null,
        grain_recording_url: draft.grain_recording_url || null,
        zoom_breakdown_url: draft.zoom_breakdown_url || null,
        call_outcome: draft.call_outcome || null,
        overall_score: draft.overall_score
          ? Number(draft.overall_score)
          : computedSum,
        dimension_scores: dim,
        pros: draft.pros || null,
        feedback: draft.feedback || null,
      };
      if (isEdit) {
        body.log_id = editingLog!.id;
      } else {
        body.coached_by = 'manager';
        body.action_items = draft.action_items
          .filter(a => a.description.trim())
          .map(a => ({ description: a.description, due_at: a.due_at }));
      }
      const res = await fetch(postUrl, {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setErr(j.error || 'save failed');
        return;
      }
      onSaved();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
         style={{ fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', sans-serif" }}>
      {/* Apple-style modal — larger, more rounded, soft borders + shadow.
          Pat 2026-05-19: V2 polish to match the reference UI. */}
      <div
        className="w-full max-w-4xl max-h-[92vh] overflow-y-auto"
        style={{
          background: "rgba(15, 17, 23, 0.92)",
          backdropFilter: "blur(28px) saturate(160%)",
          WebkitBackdropFilter: "blur(28px) saturate(160%)",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: 20,
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.05)",
        }}
      >
        {/* Sticky header */}
        <div className="px-6 py-4 border-b border-white/[0.06] flex items-center justify-between sticky top-0 z-10"
             style={{ background: "rgba(15, 17, 23, 0.94)", backdropFilter: "blur(20px)" }}>
          <div className="text-white font-bold text-lg inline-flex items-center gap-2.5">
            <div className="size-9 rounded-xl bg-blue-500/15 flex items-center justify-center">
              <GraduationCap size={18} className="text-blue-400" />
            </div>
            {isEdit ? 'Edit coaching log' : 'New coaching log'}
          </div>
          <button
            onClick={onClose}
            className="size-9 rounded-full bg-white/[0.04] hover:bg-white/[0.1] text-white/50 hover:text-white flex items-center justify-center transition-colors"
            title="Close (Esc)"
          >
            <XIcon size={16}/>
          </button>
        </div>

        <div className="px-6 py-5 space-y-5">
          {/* Metadata card — date / prospect / outcome / email / recording / zoom */}
          <div className="rounded-2xl bg-white/[0.025] border border-white/[0.06] p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Call date">
                <input type="date" value={draft.call_date}
                  onChange={(e) => setDraft(d => ({ ...d, call_date: e.target.value }))}
                  className="w-full bg-black/40 border border-white/[0.08] rounded-lg px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none transition-colors"/>
              </Field>
              <Field label="Prospect name">
                <input value={draft.prospect_name}
                  onChange={(e) => setDraft(d => ({ ...d, prospect_name: e.target.value }))}
                  placeholder="Brandon Levine"
                  className="w-full bg-black/40 border border-white/[0.08] rounded-lg px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none transition-colors"/>
              </Field>
              <Field label="Outcome">
                <select value={draft.call_outcome}
                  onChange={(e) => setDraft(d => ({ ...d, call_outcome: e.target.value }))}
                  className="w-full bg-black/40 border border-white/[0.08] rounded-lg px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none transition-colors appearance-none cursor-pointer"
                  style={{ backgroundImage: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'><path d='M3 4.5l3 3 3-3' stroke='white' stroke-opacity='0.4' stroke-width='1.5' fill='none' stroke-linecap='round' stroke-linejoin='round'/></svg>\")", backgroundRepeat: "no-repeat", backgroundPosition: "right 10px center", paddingRight: 32 }}>
                  <option value="">—</option>
                  {OUTCOMES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Prospect email">
              <input value={draft.prospect_email}
                onChange={(e) => setDraft(d => ({ ...d, prospect_email: e.target.value }))}
                placeholder="brandon@..."
                className="w-full bg-black/40 border border-white/[0.08] rounded-lg px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none transition-colors"/>
            </Field>
            <Field label="Call recording URL" full>
              <input value={draft.grain_recording_url}
                onChange={(e) => setDraft(d => ({ ...d, grain_recording_url: e.target.value }))}
                placeholder="https://grain.com/share/recording/... or fathom.video/share/..."
                className="w-full bg-black/40 border border-white/[0.08] rounded-lg px-3 py-2 text-sm text-white font-mono focus:border-blue-500 focus:outline-none transition-colors"/>
            </Field>
            <Field label="Zoom breakdown URL" full>
              <input value={draft.zoom_breakdown_url}
                onChange={(e) => setDraft(d => ({ ...d, zoom_breakdown_url: e.target.value }))}
                placeholder="https://zoom.us/rec/share/..."
                className="w-full bg-black/40 border border-white/[0.08] rounded-lg px-3 py-2 text-sm text-white font-mono focus:border-blue-500 focus:outline-none transition-colors"/>
            </Field>
          </div>

          {/* Scorecard — Apple-style card with sticky header, big score readout */}
          <div className="rounded-2xl bg-white/[0.025] border border-white/[0.06] overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
              <div>
                <div className="text-white font-semibold text-base">Scorecard</div>
                <div className="text-[11px] text-white/40 mt-0.5">{dimensions.length} dimensions · slide to rate</div>
              </div>
              {computedSum != null && (
                <div className="text-right">
                  <div className={`text-3xl font-bold tabular-nums leading-none ${
                    computedPct! >= 80 ? 'text-emerald-300' :
                    computedPct! >= 60 ? 'text-amber-300' : 'text-rose-300'
                  }`}>
                    {computedSum}<span className="text-base font-medium text-white/30">/{maxScore}</span>
                  </div>
                  <div className={`text-[11px] font-semibold mt-1 inline-block px-2 py-0.5 rounded-full ${
                    computedPct! >= 80 ? 'bg-emerald-900/30 text-emerald-200' :
                    computedPct! >= 60 ? 'bg-amber-900/30 text-amber-200' : 'bg-rose-900/30 text-rose-200'
                  }`}>{computedPct}%</div>
                </div>
              )}
            </div>
            <div className="p-4 space-y-2">
              {dimensions.map((d, idx) => {
                const v = draft.dimension_scores[d.key];
                const scoreNum = v?.score ? Number(v.score) : 0;
                return (
                  <DimensionRow
                    key={d.key}
                    index={idx + 1}
                    dimension={d}
                    score={scoreNum}
                    notes={v?.notes ?? ''}
                    onScoreChange={(n) => setDraft(prev => ({
                      ...prev,
                      dimension_scores: {
                        ...prev.dimension_scores,
                        [d.key]: { score: n > 0 ? String(n) : '', notes: v?.notes ?? '' },
                      },
                    }))}
                    onNotesChange={(notes) => setDraft(prev => ({
                      ...prev,
                      dimension_scores: {
                        ...prev.dimension_scores,
                        [d.key]: { score: v?.score ?? '', notes },
                      },
                    }))}
                  />
                );
              })}
            </div>
          </div>

          {/* Pros + Feedback — two side-by-side cards matching the
              reference: thick rounded corners, big label, generous padding. */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-2xl bg-emerald-900/10 border border-emerald-700/40 p-4">
              <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-bold mb-2">Pros</div>
              <textarea value={draft.pros}
                onChange={(e) => setDraft(d => ({ ...d, pros: e.target.value }))}
                rows={4}
                placeholder="What did they do well?"
                className="w-full bg-transparent placeholder:text-emerald-900/60 outline-none text-sm text-white/90 resize-y leading-relaxed"/>
            </div>
            <div className="rounded-2xl bg-amber-900/10 border border-amber-700/40 p-4">
              <div className="text-[11px] uppercase tracking-wider text-amber-400 font-bold mb-2">Feedback</div>
              <textarea value={draft.feedback}
                onChange={(e) => setDraft(d => ({ ...d, feedback: e.target.value }))}
                rows={4}
                placeholder="What needs improvement?"
                className="w-full bg-transparent placeholder:text-amber-900/60 outline-none text-sm text-white/90 resize-y leading-relaxed"/>
            </div>
          </div>

          {/* Action items — "Teach to Learn". Skipped in edit mode;
              manage them from the action-items panel at the top of the
              Coaching tab (or from the open coaching-log card itself). */}
          {!isEdit && (
          <div className="rounded-2xl bg-white/[0.025] border border-white/[0.06] p-4">
            <div className="text-sm font-semibold text-white mb-1 flex items-center justify-between">
              <span>Action Items — Teach to Learn</span>
              <button
                onClick={() => setDraft(d => ({ ...d, action_items: [...d.action_items, { description: '', due_at: plus48h() }] }))}
                className="text-[11px] inline-flex items-center gap-1 px-2.5 py-1 bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] rounded-md text-white/70 normal-case font-medium"
              >
                <Plus size={11}/> Add action
              </button>
            </div>
            <div className="text-[11px] text-white/40 mb-3">Specific actions for the closer to implement within 48 hours.</div>
            {draft.action_items.length === 0 ? (
              <div className="text-xs text-white/30 bg-black/20 border border-white/[0.06] rounded-xl px-4 py-3 text-center">
                No action items yet. Add one or more so the closer gets a 48h check-in reminder.
              </div>
            ) : (
              <div className="space-y-2">
                {draft.action_items.map((a, idx) => (
                  <div key={idx} className="bg-black/30 border border-white/[0.06] rounded-xl px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="text-[11px] font-bold text-white/30 tabular-nums w-5 text-right">{idx + 1}.</span>
                      <input
                        value={a.description}
                        onChange={(e) => setDraft(d => ({
                          ...d,
                          action_items: d.action_items.map((it, i) => i === idx ? { ...it, description: e.target.value } : it),
                        }))}
                        placeholder={`Action item ${idx + 1}…`}
                        className="flex-1 bg-transparent outline-none text-sm text-white placeholder:text-white/30 py-0.5"/>
                      <button
                        onClick={() => setDraft(d => ({ ...d, action_items: d.action_items.filter((_, i) => i !== idx) }))}
                        className="text-white/30 hover:text-rose-300 p-1 rounded-md hover:bg-rose-900/20"
                        title="Remove"
                      >
                        <Trash2 size={12}/>
                      </button>
                    </div>
                    <div className="flex items-center gap-2 mt-1 pl-7">
                      <span className="text-[10px] text-white/30">Due:</span>
                      <input
                        type="datetime-local"
                        value={a.due_at.slice(0, 16)}
                        onChange={(e) => setDraft(d => ({
                          ...d,
                          action_items: d.action_items.map((it, i) => i === idx ? { ...it, due_at: new Date(e.target.value).toISOString() } : it),
                        }))}
                        className="bg-transparent text-[11px] text-white/60 hover:text-white outline-none"/>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

          {err && (
            <div className="bg-rose-900/40 border border-rose-700 rounded-xl px-4 py-3 text-sm text-rose-100">⚠ {err}</div>
          )}
        </div>
        {/* Sticky footer */}
        <div className="px-6 py-4 border-t border-white/[0.06] flex items-center justify-end gap-3 sticky bottom-0"
             style={{ background: "rgba(15, 17, 23, 0.94)", backdropFilter: "blur(20px)" }}>
          <button onClick={onClose} className="text-sm text-white/50 hover:text-white px-4 py-2 rounded-lg hover:bg-white/[0.04] transition-colors">Cancel</button>
          <button onClick={save} disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-lg text-sm font-semibold text-white shadow-lg shadow-blue-600/20 transition-colors">
            {saving
              ? <><Loader2 size={14} className="animate-spin"/> Saving…</>
              : <><CheckCircle2 size={14}/> {isEdit ? 'Save changes' : 'Save coaching log'}</>}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, full = false, children }: { label: string; full?: boolean; children: React.ReactNode }) {
  return (
    <label className={`block ${full ? 'md:col-span-3' : ''}`}>
      <span className="text-[10px] uppercase tracking-wider text-white/40 font-semibold block mb-1">{label}</span>
      {children}
    </label>
  );
}

/**
 * Single coaching-dimension row — matches Pat's PDF spec:
 *
 *   1.  Frame Set Execution                                   [ 5 ]
 *       How well you set the frame and take control of the call
 *       [────────●────────]   1 2 3 4 [5] 6 7 8 9 10
 *       Notes: _______________________________________________
 *
 * Slider drives the score; the chosen number gets a colored chip
 * (rose < 4, amber 4-7, emerald 8+) and matches the big right-edge
 * score number so the eye picks it up instantly.
 */
function DimensionRow({
  index, dimension, score, notes, onScoreChange, onNotesChange,
}: {
  index: number;
  dimension: Dimension;
  score: number;
  notes: string;
  onScoreChange: (n: number) => void;
  onNotesChange: (s: string) => void;
}) {
  const scoreTone = score >= 8 ? 'text-emerald-300' : score >= 4 ? 'text-amber-300' : score > 0 ? 'text-rose-300' : 'text-white/30';
  const chipTone = (n: number, picked: number) => {
    if (n !== picked) return 'text-white/30 hover:text-white/60';
    if (n >= 8) return 'bg-emerald-500 text-black font-bold';
    if (n >= 4) return 'bg-amber-500 text-black font-bold';
    return 'bg-rose-500 text-white font-bold';
  };
  // Apple-style polish (Pat 2026-05-19): rounded-2xl card with
  // generous padding, dimension labels at the top, big score on right,
  // wider slider, color-coded score pill that picks up the bucket.
  return (
    <div className="rounded-2xl bg-black/30 border border-white/[0.06] hover:border-white/[0.1] px-4 py-3.5 transition-colors">
      <div className="flex items-start gap-3 mb-3">
        <span className="text-white/30 text-sm font-medium w-5 flex-shrink-0 mt-0.5 tabular-nums">{index}.</span>
        <div className="flex-1 min-w-0">
          <div className="text-sm text-white font-semibold">{dimension.label}</div>
          <div className="text-[11px] text-white/40 mt-0.5 leading-snug">{dimension.hint}</div>
        </div>
        <div className={`flex-shrink-0 leading-none mt-0.5 ${scoreTone}`}>
          <span className="text-3xl font-bold tabular-nums">{score > 0 ? score : '—'}</span>
        </div>
      </div>
      {/* Slider + chip row — slider takes the lion's share, chips on the
          right give the manager a precise click-target for an exact value. */}
      <div className="flex items-center gap-3 pl-8">
        <input
          type="range"
          min="0"
          max="10"
          step="1"
          value={score}
          onChange={(e) => onScoreChange(Number(e.target.value))}
          className="flex-1 cursor-pointer accent-blue-500"
        />
        <div className="hidden md:flex items-center gap-0.5 text-[10px] tabular-nums">
          {[1,2,3,4,5,6,7,8,9,10].map(n => (
            <button
              key={n}
              type="button"
              onClick={() => onScoreChange(score === n ? 0 : n)}
              className={`w-5 h-5 rounded transition-colors ${chipTone(n, score)}`}
              title={`Set score to ${n}`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
      <input
        value={notes}
        onChange={(e) => onNotesChange(e.target.value)}
        placeholder="Notes (optional)…"
        className="mt-2.5 ml-8 w-[calc(100%-2rem)] bg-black/30 border border-white/[0.06] focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs text-white/80 placeholder:text-white/30 outline-none transition-colors"
      />
    </div>
  );
}

// ─── Sales Call Recordings ─────────────────────────────────────────────
//
// Pat 2026-05-19 (PDF spec): "I want to see a breakdown of each of
// their calls so I know which calls are worth auditing." This section
// renders one row per t04 call recording for this closer with the
// AI-extracted strengths / objections / outcome surfaced inline. Manager
// clicks "Grade this call" to open the New Coaching Log modal with the
// row pre-filled (date / prospect / recording URL).

const fmtCallDate = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

function SalesCallRecordingsSection({
  calls,
  logsById,
  onGrade,
  onEditGrade,
}: {
  calls: CallRecording[];
  logsById: Record<string, CoachingLog>;
  /** Undefined when the page is in read-only mode (closer-scope share). */
  onGrade?: (call: CallRecording) => void;
  onEditGrade?: (log: CoachingLog) => void;
}) {
  // Pat 2026-05-19: filter out non-sales calls. A real sales call is
  // 15+ min — anything shorter is a setter qual, no-show recovery, ghost,
  // or wrong number. "Show all" toggle brings them back when needed.
  const MIN_SALES_CALL_MIN = 15;
  const [filter, setFilter] = useState<'all' | 'ungraded' | 'graded'>('all');
  const [showShort, setShowShort] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Real sales calls only (≥15 min) unless user opts in to short calls.
  const eligible = useMemo(() => {
    if (showShort) return calls;
    return calls.filter(c => (c.duration_min ?? 0) >= MIN_SALES_CALL_MIN);
  }, [calls, showShort]);

  const filtered = useMemo(() => {
    if (filter === 'ungraded') return eligible.filter(c => !c.coaching_log_id);
    if (filter === 'graded')   return eligible.filter(c => !!c.coaching_log_id);
    return eligible;
  }, [eligible, filter]);

  const ungradedCount = eligible.filter(c => !c.coaching_log_id).length;
  const gradedCount   = eligible.filter(c => !!c.coaching_log_id).length;
  const hiddenShort   = calls.length - eligible.length;

  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <h2 className="text-white font-bold text-lg inline-flex items-center gap-2">
          <Video size={16} className="text-blue-400" /> Sales Call Recordings
          <span className="text-white/30 font-normal text-sm">
            {eligible.length} sales call{eligible.length === 1 ? '' : 's'}
            {hiddenShort > 0 && !showShort && (
              <span className="text-white/20"> · {hiddenShort} short hidden</span>
            )}
          </span>
        </h2>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowShort(s => !s)}
            className={`text-[11px] px-2.5 py-1 rounded border transition-colors ${
              showShort
                ? 'bg-amber-900/30 text-amber-200 border-amber-700/40'
                : 'bg-black/30 text-white/40 border-white/[0.08] hover:bg-white/[0.04] hover:text-white/70'
            }`}
            title={`Default hides calls under ${MIN_SALES_CALL_MIN} min (setter quals, ghosts, no-shows)`}
          >
            {showShort ? `Showing short calls` : `Hide short (< ${MIN_SALES_CALL_MIN} min)`}
          </button>
          <div className="inline-flex rounded-md border border-white/[0.08] overflow-hidden text-[11px]">
            <FilterChip active={filter === 'all'}      onClick={() => setFilter('all')}      label={`All · ${eligible.length}`} />
            <FilterChip active={filter === 'ungraded'} onClick={() => setFilter('ungraded')} label={`Ungraded · ${ungradedCount}`} />
            <FilterChip active={filter === 'graded'}   onClick={() => setFilter('graded')}   label={`Graded · ${gradedCount}`} />
          </div>
        </div>
      </div>

      {/* Heads-up: ungraded rows that show "—" instead of a score are
          because the AI scoring pipeline is paused for cost control.
          Once the Anthropic cap is raised, the nightly cron backfills. */}
      {eligible.some(c => c.qual_score == null) && (
        <div className="text-[11px] text-white/30 mb-2 inline-flex items-center gap-1.5">
          <span>ℹ️</span>
          Calls showing &quot;—&quot; haven&apos;t been AI-scored yet (pipeline paused for cost control). You can still grade them manually.
        </div>
      )}

      {calls.length === 0 ? (
        <div className="text-sm text-white/30 py-6 text-center">
          No call recordings synced yet for this closer.
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-sm text-white/30 py-6 text-center">
          No calls match the <span className="text-white/50">{filter}</span> filter.
          {!showShort && hiddenShort > 0 && (
            <div className="mt-1 text-[11px] text-white/20">
              {hiddenShort} short call{hiddenShort === 1 ? '' : 's'} hidden — click &quot;Hide short&quot; to toggle.
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          {filtered.slice(0, 30).map(call => (
            <CallRecordingRow
              key={call.id}
              call={call}
              expanded={expandedId === call.id}
              onToggle={() => setExpandedId(expandedId === call.id ? null : call.id)}
              onGrade={onGrade ? () => onGrade(call) : undefined}
              onEditGrade={
                onEditGrade && call.coaching_log_id && logsById[call.coaching_log_id]
                  ? () => onEditGrade(logsById[call.coaching_log_id!])
                  : undefined
              }
            />
          ))}
          {filtered.length > 30 && (
            <div className="text-xs text-white/30 text-center pt-2">
              Showing 30 of {filtered.length}. Use the filter to narrow.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-2.5 py-1 transition-colors font-medium ${
        active
          ? 'bg-blue-600/20 text-blue-300'
          : 'bg-black/30 text-white/40 hover:bg-white/[0.04] hover:text-white/70'
      }`}
    >
      {label}
    </button>
  );
}

function CallRecordingRow({
  call,
  expanded,
  onToggle,
  onGrade,
  onEditGrade,
}: {
  call: CallRecording;
  expanded: boolean;
  onToggle: () => void;
  onGrade?: () => void;
  onEditGrade?: () => void;
}) {
  // Score badge color — mirrors the qual-score color scheme used elsewhere.
  // 0-3 weak (rose), 4-6 mid (amber), 7-10 strong (emerald).
  const qs = call.qual_score;
  const badgeTone = qs == null
    ? 'bg-white/[0.04] text-white/40'
    : qs >= 7 ? 'bg-emerald-900/40 text-emerald-200 border border-emerald-700/30'
    : qs >= 4 ? 'bg-amber-900/30 text-amber-200 border border-amber-700/30'
    : 'bg-rose-900/30 text-rose-200 border border-rose-700/30';

  const graded = !!call.coaching_log_id;
  const gradeScore = call.coaching_log_score;

  return (
    <div className="bg-black/30 border border-white/[0.06] rounded-lg overflow-hidden">
      {/* Pat 2026-05-19 — was a <button> wrapping <a>/<button>
          children which is invalid HTML and crashed the page with
          "Application error: a client-side exception has occurred".
          Now a div with role=button so nested interactive children
          (Recording link, Grade/Edit buttons) render legally. */}
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}
        className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-white/[0.03] transition-colors text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:rounded-lg"
      >
        {/* Score badge */}
        <div className={`size-9 rounded-md flex items-center justify-center text-sm font-bold flex-shrink-0 tabular-nums ${badgeTone}`}>
          {qs == null ? '—' : qs.toFixed(1)}
        </div>
        {/* Date + prospect */}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-white truncate inline-flex items-center gap-2">
            {call.prospect_name || call.call_title || 'Untitled call'}
            {graded && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 bg-emerald-900/30 text-emerald-300 border border-emerald-700/30 rounded inline-flex items-center gap-1">
                <CheckCircle2 size={9}/> Graded{gradeScore != null && <> · {gradeScore}/150</>}
              </span>
            )}
          </div>
          <div className="text-[11px] text-white/40 mt-0.5 inline-flex items-center gap-x-3 gap-y-0.5 flex-wrap">
            <span>{fmtCallDate(call.call_date)}</span>
            {call.duration_min != null && (
              <span className="inline-flex items-center gap-1">
                <Clock size={9} className="text-white/30"/> {call.duration_min} min
              </span>
            )}
            {call.offer && <span className="text-white/40">{call.offer}</span>}
            <span className="text-white/30 uppercase text-[9px] tracking-wider">{call.source}</span>
          </div>
        </div>
        {/* Actions */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {call.recording_url && (
            <a
              href={call.recording_url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-[11px] inline-flex items-center gap-1 px-2 py-1 border border-white/[0.08] hover:bg-white/[0.04] rounded text-white/60 hover:text-white"
            >
              <ExternalLink size={10}/> Recording
            </a>
          )}
          {!graded && onGrade && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onGrade(); }}
              className="text-[11px] inline-flex items-center gap-1 px-2.5 py-1 bg-orange-700 hover:bg-orange-600 rounded font-semibold text-white"
            >
              <GraduationCap size={11}/> Grade this call
            </button>
          )}
          {graded && onEditGrade && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onEditGrade(); }}
              className="text-[11px] inline-flex items-center gap-1 px-2.5 py-1 bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] rounded font-medium text-white/70"
            >
              <Pencil size={10}/> Edit grade
            </button>
          )}
          <div className="text-white/30">
            {expanded ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}
          </div>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-white/[0.06] px-3 py-3 bg-black/40 space-y-2.5">
          {call.qual_summary && (
            <CallField label="Summary" tone="neutral">{call.qual_summary}</CallField>
          )}
          {call.motivation_to_show && (
            <CallField label="Why they came" tone="emerald">{call.motivation_to_show}</CallField>
          )}
          {call.pain_points && call.pain_points.length > 0 && (
            <CallField label="Pain points" tone="rose"><CallBulletList items={call.pain_points} /></CallField>
          )}
          {call.desires_goals && call.desires_goals.length > 0 && (
            <CallField label="Desires / goals" tone="cyan"><CallBulletList items={call.desires_goals} /></CallField>
          )}
          {call.objections && call.objections.length > 0 && (
            <CallField label="Objections" tone="amber"><CallBulletList items={call.objections} /></CallField>
          )}
          {call.buying_questions && call.buying_questions.length > 0 && (
            <CallField label="Buying questions" tone="violet"><CallBulletList items={call.buying_questions} /></CallField>
          )}
          {call.why_didnt_close && (
            <CallField label="Why they didn't close" tone="rose">{call.why_didnt_close}</CallField>
          )}
          {call.transcript_url && (
            <a
              href={call.transcript_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-blue-300 hover:text-blue-200"
            >
              <FileText size={10}/> Open transcript
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function CallField({
  label, tone = 'neutral', children,
}: {
  label: string;
  tone?: 'neutral' | 'emerald' | 'rose' | 'amber' | 'cyan' | 'violet';
  children: React.ReactNode;
}) {
  const accent = {
    neutral: 'text-white/40',
    emerald: 'text-emerald-300',
    rose:    'text-rose-300',
    amber:   'text-amber-300',
    cyan:    'text-cyan-300',
    violet:  'text-violet-300',
  }[tone];
  return (
    <div>
      <div className={`text-[10px] uppercase tracking-wider font-bold ${accent}`}>{label}</div>
      <div className="text-xs text-white/75 mt-0.5 leading-relaxed">{children}</div>
    </div>
  );
}

function CallBulletList({ items }: { items: unknown }) {
  // Defensive — if the API ever forgets to normalise (or a new field is
  // added later with the JSON-string shape) this returns a sensible
  // fallback instead of crashing the page on .map. Mirrors the API's
  // coerceListShape so behaviour matches.
  const list: string[] = Array.isArray(items)
    ? items.filter((x): x is string => typeof x === 'string')
    : typeof items === 'string'
      ? (() => {
          try {
            const p = JSON.parse(items);
            if (Array.isArray(p)) return p.filter((x): x is string => typeof x === 'string');
          } catch { /* fall through */ }
          return [items];
        })()
      : [];
  if (list.length === 0) return null;
  return (
    <ul className="space-y-0.5 list-disc list-inside marker:text-white/30">
      {list.slice(0, 6).map((it, i) => <li key={i}>{it}</li>)}
    </ul>
  );
}
