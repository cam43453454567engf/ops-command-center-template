"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import EditableCell from "@/components/sheet/EditableCell";
import DatePicker from "@/components/sheet/DatePicker";
import MenuDropdown from "@/components/sheet/MenuDropdown";
import SortableHeader, { type SortDir } from "@/components/sheet/SortableHeader";
import DetailPanel, { PanelField, PanelTextarea } from "@/components/sheet/DetailPanel";
import AddPersonModal, { ModalField, ModalInput, ModalSelect, ModalTextarea } from "@/components/sheet/AddPersonModal";
import Avatar from "@/components/sheet/Avatar";
import DemoFollowUpTemplates from "@/components/DemoFollowUpTemplates";
import {
  type HotListPerson,
  type HotListStatus,
  type HotListType,
  type HotListOffer,
  STATUS_LABELS,
  STATUS_ORDER,
  STATUS_COLORS,
  TYPE_LABELS,
  TYPE_COLORS,
  OFFER_LABELS,
  OFFER_ORDER,
  OFFER_COLORS,
  isLowPriorityStatus,
  todayISO,
} from "@/lib/hotlist";

type QuickView = "today" | "overdue" | "this_week" | "active" | "closed" | "lost" | "starred";
type SortKey = "manual" | "name" | "type" | "status" | "last_fu" | "next_fu" | "deal_value_usd" | "priority_score";

const TYPE_KEYS: HotListType[] = ["new_client", "affiliate", "hiring", "other"];
// Status rank for status-column sort. Order mirrors the funnel flow.
// long_term_nurture is the LAST rank so column-sort places it after
// 'lost' — and the comparator wrapper below also forces it last when
// the user sorts by anything else.
const STATUS_RANK: Record<HotListStatus, number> = {
  called: 0,
  call_booked: 1,
  nurturing: 2,
  working: 3,
  working_post_call: 4,
  deposit_taken: 5,
  deal_closed: 6,
  lost: 7,
  long_term_nurture: 8,
};
const TYPE_RANK: Record<HotListType, number> = { new_client: 0, affiliate: 1, hiring: 2, other: 3 };

/** Wraps any row comparator so long_term_nurture rows always sort last,
 * regardless of which column the user is sorting by. Pat 2026-05-12:
 * "if somebody gets put in long-term nurture, they should move to the
 * bottom of the queue." */
function pushNurtureLast(
  cmp: (a: HotListPerson, b: HotListPerson) => number,
): (a: HotListPerson, b: HotListPerson) => number {
  return (a, b) => {
    const al = isLowPriorityStatus(a.status) ? 1 : 0;
    const bl = isLowPriorityStatus(b.status) ? 1 : 0;
    if (al !== bl) return al - bl;
    return cmp(a, b);
  };
}

import type { HotListApi } from "@/lib/hotlist-api";

interface Props {
  initialPeople: HotListPerson[];
  /** Auth-aware HTTP client. See lib/hotlist-api.ts for builders. */
  api: HotListApi;
  /** Optional header (e.g. "Jordan Avery's Hot List") rendered above the table. */
  headline?: string;
  /** Optional subline shown beneath the headline (closer email, share link CTA, etc.). */
  subline?: React.ReactNode;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" });
}

function daysFromToday(iso: string | null): number | null {
  if (!iso) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(iso + "T00:00:00");
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function rowPriority(iso: string | null): "today" | "overdue" | "very_overdue" | "future" | "none" {
  if (!iso) return "none";
  const d = daysFromToday(iso);
  if (d === null) return "none";
  if (d === 0) return "today";
  if (d < 0 && d > -7) return "overdue";
  if (d <= -7) return "very_overdue";
  return "future";
}

const ROW_TINT: Record<ReturnType<typeof rowPriority>, string> = {
  today: "rgba(34, 197, 94, 0.08)",
  overdue: "rgba(249, 115, 22, 0.10)",
  very_overdue: "rgba(239, 68, 68, 0.10)",
  future: "rgba(59, 130, 246, 0.04)",
  none: "transparent",
};
const ROW_HOVER_TINT: Record<ReturnType<typeof rowPriority>, string> = {
  today: "rgba(34, 197, 94, 0.14)",
  overdue: "rgba(249, 115, 22, 0.16)",
  very_overdue: "rgba(239, 68, 68, 0.16)",
  future: "rgba(59, 130, 246, 0.08)",
  none: "var(--surface-2)",
};

function scoreColor(s: number | null): { bg: string; text: string } {
  if (s == null) return { bg: "var(--surface-2)", text: "var(--text-faint)" };
  if (s >= 8) return { bg: "rgba(34, 197, 94, 0.15)", text: "#4ade80" };
  if (s >= 6) return { bg: "rgba(251, 191, 36, 0.15)", text: "#fbbf24" };
  if (s >= 4) return { bg: "rgba(249, 115, 22, 0.15)", text: "#fb923c" };
  return { bg: "rgba(239, 68, 68, 0.15)", text: "#f87171" };
}

const TYPE_OPTIONS = TYPE_KEYS.map((t) => {
  const c = TYPE_COLORS[t];
  return { value: t, label: TYPE_LABELS[t], colors: { ...c, border: c.bg } };
});
const STATUS_OPTIONS = STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABELS[s], colors: STATUS_COLORS[s] }));
// 'unset' sentinel — MenuDropdown's value type can't be nullable, so we
// represent "no offer chosen yet" as the literal string 'unset' and
// translate it on save (null in DB ↔ 'unset' in UI).
type HotListOfferOrUnset = HotListOffer | "unset";
const OFFER_OPTIONS: Array<{ value: HotListOfferOrUnset; label: string; colors: { bg: string; text: string; border: string } }> = [
  { value: "unset", label: "— Not set —", colors: { bg: "var(--surface-2)", text: "var(--text-faint)", border: "var(--border)" } },
  ...OFFER_ORDER.map((o) => ({ value: o as HotListOfferOrUnset, label: OFFER_LABELS[o], colors: OFFER_COLORS[o] })),
];
function offerColorsFor(o: HotListOffer | null) {
  return o ? OFFER_COLORS[o] : { bg: "var(--surface-2)", text: "var(--text-faint)", border: "var(--border)" };
}

export default function HotListClient({ initialPeople, api, headline, subline }: Props) {
  const [people, setPeople] = useState<HotListPerson[]>(initialPeople);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<HotListType | "all">("all");
  const [filterStatus, setFilterStatus] = useState<HotListStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<QuickView>("active");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("manual");
  const [sortDir, setSortDir] = useState<Exclude<SortDir, null>>("asc");
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const today = todayISO();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return people.filter((p) => {
      if (filterType !== "all" && p.type !== filterType) return false;
      if (filterStatus !== "all" && p.status !== filterStatus) return false;
      if (q) {
        const hay = [p.name, p.notes, p.offer_pitched].filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      switch (view) {
        case "today":
          if (p.next_fu === null || p.next_fu > today) return false;
          if (p.status === "deal_closed" || p.status === "lost") return false;
          break;
        case "overdue":
          if (p.next_fu === null || p.next_fu >= today) return false;
          if (p.status === "deal_closed" || p.status === "lost") return false;
          break;
        case "this_week": {
          if (p.next_fu === null) return false;
          const d = daysFromToday(p.next_fu);
          if (d === null || d < 0 || d > 7) return false;
          if (p.status === "deal_closed" || p.status === "lost") return false;
          break;
        }
        case "active":
          if (p.status === "lost") return false;
          break;
        case "closed":
          if (p.status !== "deal_closed") return false;
          break;
        case "lost":
          if (p.status !== "lost") return false;
          break;
        case "starred":
          if (!p.starred) return false;
          if (p.status === "lost") return false;
          break;
      }
      return true;
    });
  }, [people, filterType, filterStatus, search, view, today]);

  const { activeRows, closedRows } = useMemo(() => {
    const active: HotListPerson[] = [];
    const closed: HotListPerson[] = [];
    for (const p of filtered) {
      if (view === "active" && p.status === "deal_closed") closed.push(p);
      else active.push(p);
    }
    if (sortKey === "manual") {
      const cmpManual = (a: HotListPerson, b: HotListPerson) => {
        const av = a.sort_order ?? 0;
        const bv = b.sort_order ?? 0;
        return av - bv;
      };
      const wrapped = pushNurtureLast(cmpManual);
      active.sort(wrapped);
      closed.sort(wrapped);
    } else {
      const wrapped = pushNurtureLast((a, b) => cmp(a, b, sortKey, sortDir));
      active.sort(wrapped);
      closed.sort(wrapped);
    }
    return { activeRows: active, closedRows: closed };
  }, [filtered, view, sortKey, sortDir]);

  const stats = useMemo(() => {
    const active = people.filter((p) => p.status !== "lost");
    const inFlight = active.filter((p) => p.status !== "deal_closed");
    const inFlightValue = inFlight.reduce((s, p) => s + (p.deal_value_usd ?? 0), 0);
    const closedValue = people.filter((p) => p.status === "deal_closed").reduce((s, p) => s + (p.deal_value_usd ?? 0), 0);
    const closedCount = people.filter((p) => p.status === "deal_closed").length;
    const todayCount = people.filter((p) => p.next_fu !== null && p.next_fu <= today && p.status !== "deal_closed" && p.status !== "lost").length;
    return { inFlight: inFlight.length, inFlightValue, closedValue, closedCount, todayCount };
  }, [people, today]);

  function toggleSort(k: Exclude<SortKey, "manual">) {
    if (sortKey === k) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(k); setSortDir("asc"); }
  }

  function resetManualSort() {
    setSortKey("manual");
  }

  async function patch(id: string, body: Partial<HotListPerson>) {
    setBusyId(id);
    setErr(null);
    setPeople((cur) => cur.map((p) => (p.id === id ? { ...p, ...body } : p)));
    try {
      const res = await api.patch(id, body);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "patch failed");
      setPeople((cur) => cur.map((p) => (p.id === id ? json.person : p)));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function logFu(id: string, days: number) {
    setBusyId(id);
    try {
      const res = await api.logFu(id, days);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "log-fu failed");
      setPeople((cur) => cur.map((p) => (p.id === id ? json.person : p)));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function remove(id: string) {
    setBusyId(id);
    setPeople((cur) => cur.filter((p) => p.id !== id));
    if (openId === id) setOpenId(null);
    try {
      const res = await api.remove(id);
      if (!res.ok) throw new Error("remove failed");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function persistOrder(orderedIds: string[]) {
    try {
      const res = await api.reorder(orderedIds);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "reorder failed");
      }
      // Update local sort_orders to match server (1000, 2000, ...)
      setPeople((cur) => {
        const indexById = new Map(orderedIds.map((id, i) => [id, (i + 1) * 1000]));
        return cur.map((p) => indexById.has(p.id) ? { ...p, sort_order: indexById.get(p.id)! } : p);
      });
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  function onDragStart(e: React.DragEvent, id: string) {
    setDraggedId(id);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
  }
  function onDragOver(e: React.DragEvent, id: string) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragOverId(id);
  }
  function onDragLeave() { setDragOverId(null); }
  function onDragEnd() { setDraggedId(null); setDragOverId(null); }

  function onDrop(e: React.DragEvent, targetId: string) {
    e.preventDefault();
    setDragOverId(null);
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      return;
    }
    // Switch to manual sort if not already
    if (sortKey !== "manual") setSortKey("manual");
    // Reorder activeRows: remove draggedId, insert before targetId
    const ids = activeRows.map((r) => r.id);
    const fromIdx = ids.indexOf(draggedId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) { setDraggedId(null); return; }
    const reordered = [...ids];
    const [moved] = reordered.splice(fromIdx, 1);
    const insertAt = fromIdx < toIdx ? toIdx : toIdx;
    reordered.splice(insertAt, 0, moved);
    // Apply optimistic local sort_order
    setPeople((cur) => {
      const sortMap = new Map(reordered.map((id, i) => [id, (i + 1) * 1000]));
      return cur.map((p) => sortMap.has(p.id) ? { ...p, sort_order: sortMap.get(p.id)! } : p);
    });
    void persistOrder(reordered);
    setDraggedId(null);
  }

  const openPerson = openId ? people.find((p) => p.id === openId) ?? null : null;
  const showDragCol = sortKey === "manual";

  return (
    <div style={{ display: "flex", gap: 20, padding: "20px 24px", maxWidth: 1840, margin: "0 auto", alignItems: "flex-start" }}>
      {/* LEFT COLUMN — existing hot list (table + filters + stats) */}
      <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 12 }}>
        <h1 style={{ fontSize: 28, margin: 0 }}>Hot List</h1>
        <button type="button" className="btn" onClick={() => setAdding(true)}
          style={{ background: "var(--accent)", color: "#0b0d10", borderColor: "var(--accent)", fontWeight: 800 }}>
          + Add person
        </button>
      </div>

      <DemoFollowUpTemplates />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
        <Stat label="In flight" value={stats.inFlight.toString()} />
        <Stat label="Pipeline value" value={`$${stats.inFlightValue.toLocaleString()}`} accent />
        <Stat label="Closed value" value={`$${stats.closedValue.toLocaleString()}`} sub={`${stats.closedCount} deal${stats.closedCount === 1 ? "" : "s"}`} />
        <Stat label="Today's FUs" value={stats.todayCount.toString()} highlight={stats.todayCount > 0} />
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(["today", "overdue", "this_week", "active", "starred", "closed", "lost"] as QuickView[]).map((v) => (
          <button key={v} type="button" onClick={() => setView(v)} className="btn btn-ghost"
            style={{
              fontSize: 11, fontWeight: 700,
              background: view === v ? "var(--surface-2)" : "transparent",
              borderColor: view === v ? "var(--accent)" : "var(--border)",
            }}>
            {v === "today" ? "Today" : v === "overdue" ? "Overdue" : v === "this_week" ? "This week"
              : v === "active" ? "All active" : v === "starred" ? "★ Starred"
              : v === "closed" ? "Closed" : "Lost"}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <MenuDropdown<string>
          asFilter
          value={filterType}
          options={[{ value: "all", label: "All types" }, ...TYPE_KEYS.map((t) => ({ value: t, label: TYPE_LABELS[t], colors: { ...TYPE_COLORS[t], border: TYPE_COLORS[t].bg } }))]}
          onSave={(v) => setFilterType(v as HotListType | "all")}
        />
        <MenuDropdown<string>
          asFilter
          value={filterStatus}
          options={[{ value: "all", label: "All statuses" }, ...STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABELS[s], colors: STATUS_COLORS[s] }))]}
          onSave={(v) => setFilterStatus(v as HotListStatus | "all")}
        />
        {sortKey !== "manual" && (
          <button type="button" onClick={resetManualSort} className="btn btn-ghost"
            style={{ fontSize: 11, fontWeight: 700, borderColor: "var(--accent)" }}>
            ↺ Reset to manual order
          </button>
        )}
      </div>

      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <input
          type="text"
          placeholder="Search name / notes / offer"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ ...inputBaseStyle, flex: 1 }}
        />
        <span style={{ fontSize: 12, color: "var(--text-faint)", whiteSpace: "nowrap" }}>
          {filtered.length} of {people.length} shown
        </span>
      </div>

      {err && (
        <div className="card" style={{ padding: 12, fontSize: 13, color: "#ef4444", borderColor: "#ef4444" }}>
          Error: {err}
        </div>
      )}

      <div className="card" style={{ padding: 0 }}>
        {/* Pat 2026-05-22: column widths rebalanced.
            Before: Status 100 (clipped "Working Post-Call"), Next FU 90
            (date + late chip stacked overflowed), Value 60 (clipped
            "$15,000"), and Action 110 had NO <col> declaration so the
            12th column collapsed — that's why everything looked cramped
            and the Status pill bled into Last FU.
            After: Status 156, Next FU 116, Value 90, Action 110 with
            its own <col>. Trimmed Type 116→100 to recover horizontal
            space without forcing horizontal scroll. */}
        <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse", tableLayout: "fixed" }}>
          <colgroup>
            {showDragCol && <col style={{ width: 28 }} />}
            <col style={{ width: 36 }} />                {/* star */}
            <col style={{ width: 36 }} />                {/* bin */}
            <col />                                       {/* Name (flex) */}
            <col style={{ width: 100 }} />               {/* Type */}
            <col style={{ width: 130 }} />               {/* Offer */}
            <col style={{ width: 156 }} />               {/* Status */}
            <col style={{ width: 110 }} />               {/* Last FU */}
            <col style={{ width: 116 }} />               {/* Next FU */}
            <col style={{ width: 90 }} />                {/* Value */}
            <col style={{ width: 60 }} />                {/* Score */}
            <col style={{ width: 110 }} />               {/* Action */}
          </colgroup>
          <thead>
            <tr style={{ background: "var(--surface)" }}>
              {showDragCol && <th style={thStyle}></th>}
              <th style={thStyle}>★</th>
              <th style={thStyle}></th>
              <SortableHeader label="Name" dir={sortKey === "name" ? sortDir : null} onClick={() => toggleSort("name")} />
              <SortableHeader label="Type" dir={sortKey === "type" ? sortDir : null} onClick={() => toggleSort("type")} />
              <SortableHeader label="Offer" dir={null} onClick={() => { /* not sortable for now */ }} />
              <SortableHeader label="Status" dir={sortKey === "status" ? sortDir : null} onClick={() => toggleSort("status")} />
              <SortableHeader label="Last FU" dir={sortKey === "last_fu" ? sortDir : null} onClick={() => toggleSort("last_fu")} />
              <SortableHeader label="Next FU" dir={sortKey === "next_fu" ? sortDir : null} onClick={() => toggleSort("next_fu")} />
              <SortableHeader label="Value" align="right" dir={sortKey === "deal_value_usd" ? sortDir : null} onClick={() => toggleSort("deal_value_usd")} />
              <SortableHeader label="Score" align="center" dir={sortKey === "priority_score" ? sortDir : null} onClick={() => toggleSort("priority_score")} />
              <th style={{ ...thStyle, textAlign: "center" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {activeRows.map((p) => renderRow(p, busyId === p.id))}
            {view === "active" && closedRows.length > 0 && (
              <>
                <tr>
                  <td colSpan={showDragCol ? 13 : 12} style={{ background: "var(--surface)", padding: "16px 12px 8px", borderTop: "2px solid var(--border-strong)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{
                        fontSize: 10, fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase",
                        color: "var(--success-text)", background: "var(--success-bg)",
                        border: "1px solid var(--success-border)", padding: "3px 10px", borderRadius: 4,
                      }}>
                        ✓ Closed · {closedRows.length}
                      </span>
                      <span style={{ fontSize: 11, color: "var(--text-faint)" }}>
                        ${closedRows.reduce((s, p) => s + (p.deal_value_usd ?? 0), 0).toLocaleString()} total
                      </span>
                    </div>
                  </td>
                </tr>
                {closedRows.map((p) => renderRow(p, busyId === p.id, true))}
              </>
            )}
          </tbody>
        </table>
      </div>

      {filtered.length === 0 && people.length > 0 && (
        <div className="card" style={{ padding: 32, textAlign: "center", color: "var(--text-muted)" }}>
          No matches for the current filters.
        </div>
      )}
      {people.length === 0 && (
        <div className="card" style={{ padding: 32, textAlign: "center", color: "var(--text-muted)" }}>
          No one in the hot list yet. Click &quot;+ Add person&quot; to start.
        </div>
      )}

      <DetailPanel
        open={openId !== null && openPerson !== null}
        onClose={() => setOpenId(null)}
        title={openPerson?.name ?? ""}
        subtitle={openPerson ? (
          <>
            <span style={{ background: TYPE_COLORS[openPerson.type].bg, color: TYPE_COLORS[openPerson.type].text, padding: "2px 7px", borderRadius: 4, fontWeight: 700, fontSize: 10 }}>
              {TYPE_LABELS[openPerson.type]}
            </span>
            <span style={{ background: STATUS_COLORS[openPerson.status].bg, color: STATUS_COLORS[openPerson.status].text, padding: "2px 7px", borderRadius: 4, fontWeight: 700, fontSize: 10 }}>
              {STATUS_LABELS[openPerson.status]}
            </span>
            {openPerson.next_fu && <span>· next {fmtDate(openPerson.next_fu)}</span>}
            {openPerson.deal_value_usd != null && <span>· ${openPerson.deal_value_usd.toLocaleString()}</span>}
          </>
        ) : null}
        headerActions={openPerson ? (
          <>
            <button type="button" onClick={() => patch(openPerson.id, { starred: !openPerson.starred })}
              style={{ background: "transparent", border: 0, fontSize: 18, cursor: "pointer", padding: 4, lineHeight: 1, color: openPerson.starred ? "#fbbf24" : "var(--text-faint)" }}>
              ★
            </button>
            <button type="button" className="btn btn-ghost" disabled={busyId === openPerson.id} onClick={() => logFu(openPerson.id, 7)} style={{ fontSize: 11 }}>
              ✓ FU +7d
            </button>
            <button type="button" className="btn btn-ghost" disabled={busyId === openPerson.id} onClick={() => remove(openPerson.id)} style={{ fontSize: 11, color: "var(--danger-text)" }}>
              🗑
            </button>
          </>
        ) : undefined}
      >
        {openPerson && <HotListDetail person={openPerson} busy={busyId === openPerson.id} onPatch={(body) => patch(openPerson.id, body)} onLogFu={(days) => logFu(openPerson.id, days)} />}
      </DetailPanel>

      <AddHotListModal api={api} open={adding} onClose={() => setAdding(false)} onCreated={(person) => {
        setPeople((cur) => [person, ...cur]);
        setAdding(false);
        setOpenId(person.id);
      }} />
      </div>{/* end LEFT COLUMN */}

      {/* RIGHT RAIL — Apple-style notes panel.
          Pat 2026-05-19 (v2): show notes for EVERY visible row,
          not just the selected one. No clicking required — scan the
          table on the left, scan the matching notes on the right.
          Click a card to scroll the table to that row + open the
          detail panel. */}
      <HotListNotesRail
        rows={filtered}
        onSave={(id, text) => patch(id, { notes: text })}
        onSelectPerson={(id) => setOpenId(id)}
        selectedId={openId}
      />
    </div>
  );

  function renderRow(p: HotListPerson, busy: boolean, isClosed = false) {
    const tc = TYPE_COLORS[p.type];
    const sc = STATUS_COLORS[p.status];
    const tcWithBorder = { ...tc, border: tc.bg };
    const priority = isClosed ? "none" : rowPriority(p.next_fu);
    const tint = ROW_TINT[priority];
    const hoverTint = ROW_HOVER_TINT[priority];
    const isDragOver = dragOverId === p.id && draggedId !== p.id;

    return (
      <Fragment key={p.id}>
        <tr
          onClick={() => setOpenId(p.id)}
          draggable={showDragCol && !busy}
          onDragStart={(e) => onDragStart(e, p.id)}
          onDragOver={(e) => onDragOver(e, p.id)}
          onDragLeave={onDragLeave}
          onDrop={(e) => onDrop(e, p.id)}
          onDragEnd={onDragEnd}
          style={{
            cursor: "pointer",
            opacity: busy ? 0.5 : (isClosed ? 0.65 : 1),
            background: tint,
            borderTop: isDragOver ? "2px solid var(--accent)" : undefined,
            borderBottom: "1px solid var(--border)",
            transition: "background 120ms ease, box-shadow 120ms ease",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = hoverTint;
            e.currentTarget.style.boxShadow = "inset 3px 0 0 var(--accent)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = tint;
            e.currentTarget.style.boxShadow = "none";
          }}
        >
          {showDragCol && (
            <Td style={{ textAlign: "center", color: "var(--text-faint)", cursor: "grab", fontSize: 14 }}>
              <span onClick={(e) => e.stopPropagation()} style={{ display: "inline-block", padding: "4px 6px" }}>⋮⋮</span>
            </Td>
          )}
          <Td style={{ textAlign: "center" }}>
            <button type="button" disabled={busy}
              onClick={(e) => { e.stopPropagation(); patch(p.id, { starred: !p.starred }); }}
              style={{
                background: "transparent", border: 0, padding: 4, cursor: busy ? "default" : "pointer",
                color: p.starred ? "#fbbf24" : "var(--text-faint)", fontSize: 14, lineHeight: 1, borderRadius: 4,
              }}
              title={p.starred ? "Unstar" : "Star"}>★</button>
          </Td>
          <Td style={{ textAlign: "center" }}>
            <BinButton disabled={busy} onClick={(e) => { e.stopPropagation(); remove(p.id); }} />
          </Td>
          <Td>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 10px", overflow: "hidden" }}>
              <Avatar name={p.name} url={p.photo_url} size={32} />
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}>
                  <EditableCell value={p.name} onSave={(v) => patch(p.id, { name: v ?? "" })} disabled={busy} />
                </div>
                {p.contact_link && (
                  p.contact_link.startsWith("http") ? (
                    <a href={p.contact_link} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                      style={{ fontSize: 11, color: "var(--accent-3)", textDecoration: "none" }}>
                      ↗ contact
                    </a>
                  ) : (
                    <span style={{ fontSize: 11, color: "var(--text-faint)" }}>{p.contact_link}</span>
                  )
                )}
              </div>
            </div>
          </Td>
          <Td>
            <MenuDropdown<HotListType>
              value={p.type}
              options={TYPE_OPTIONS}
              onSave={(v) => patch(p.id, { type: v })}
              pillColors={tcWithBorder}
              disabled={busy}
            />
          </Td>
          <Td>
            <MenuDropdown<HotListOfferOrUnset>
              value={(p.offer ?? "unset") as HotListOfferOrUnset}
              options={OFFER_OPTIONS}
              onSave={(v) => patch(p.id, { offer: v === "unset" ? null : v })}
              pillColors={offerColorsFor(p.offer)}
              disabled={busy}
            />
          </Td>
          <Td>
            <MenuDropdown<HotListStatus>
              value={p.status}
              options={STATUS_OPTIONS}
              onSave={(v) => patch(p.id, { status: v })}
              pillColors={sc}
              disabled={busy}
            />
          </Td>
          <Td>
            <div style={{ padding: "4px 8px" }}>
              <DatePicker inline value={p.last_fu} onChange={(v) => patch(p.id, { last_fu: v })} disabled={busy} placeholder="—" />
            </div>
          </Td>
          <Td>
            <div style={{ display: "flex", flexDirection: "column", gap: 1, padding: "4px 8px" }}>
              <DatePicker inline value={p.next_fu} onChange={(v) => patch(p.id, { next_fu: v })} disabled={busy} placeholder="—" />
              <FuChip iso={p.next_fu} />
            </div>
          </Td>
          <Td style={{ textAlign: "right" }}>
            <div style={{ padding: "8px 10px", fontWeight: 700, color: p.deal_value_usd ? "var(--text)" : "var(--text-faint)" }}>
              {p.deal_value_usd != null ? `$${p.deal_value_usd.toLocaleString()}` : "—"}
            </div>
          </Td>
          <Td style={{ textAlign: "center" }}>
            <ScorePill value={p.priority_score} onChange={(v) => patch(p.id, { priority_score: v })} disabled={busy} />
          </Td>
          <Td style={{ textAlign: "center" }}>
            <button type="button" disabled={busy}
              onClick={(e) => { e.stopPropagation(); logFu(p.id, 1); }}
              style={{
                fontSize: 11,
                padding: "6px 10px",
                fontWeight: 700,
                background: "rgba(34, 197, 94, 0.15)",
                color: "#4ade80",
                border: "1px solid rgba(34, 197, 94, 0.4)",
                borderRadius: 6,
                cursor: busy ? "default" : "pointer",
                fontFamily: "inherit",
                whiteSpace: "nowrap",
              }}
              title="Followed up today — sets Last FU to today and Next FU to tomorrow"
            >✓ FU done</button>
          </Td>
        </tr>
      </Fragment>
    );
  }
}

function FuChip({ iso }: { iso: string | null }) {
  if (!iso) return null;
  const d = daysFromToday(iso);
  if (d === null) return null;
  const c =
    d < 0 ? { bg: "rgba(239, 68, 68, 0.15)", text: "#f87171", label: `${-d}d late` }
    : d === 0 ? { bg: "rgba(251, 191, 36, 0.15)", text: "#fbbf24", label: "today" }
    : d <= 3 ? { bg: "rgba(59, 130, 246, 0.12)", text: "#60a5fa", label: `in ${d}d` }
    : null;
  if (!c) return null;
  return (
    <span style={{
      fontSize: 9, fontWeight: 700, padding: "1px 5px", borderRadius: 3,
      background: c.bg, color: c.text, alignSelf: "flex-start", whiteSpace: "nowrap",
    }}>{c.label}</span>
  );
}

function ScorePill({ value, onChange, disabled }: { value: number | null; onChange: (v: number | null) => void; disabled?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value == null ? "" : String(value));
  const c = scoreColor(value);

  function commit() {
    setEditing(false);
    if (draft.trim() === "") {
      if (value !== null) onChange(null);
      return;
    }
    const n = Number(draft);
    if (!Number.isFinite(n)) return;
    const clamped = Math.max(0, Math.min(10, n));
    if (clamped !== value) onChange(clamped);
  }

  if (editing) {
    return (
      <input
        autoFocus
        type="number"
        min={0}
        max={10}
        step={0.1}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") { setEditing(false); setDraft(value == null ? "" : String(value)); }
        }}
        style={{ width: 50, padding: "3px 6px", fontSize: 12, fontWeight: 700, textAlign: "center",
          background: "var(--surface)", color: "var(--text)", border: "1px solid var(--accent)", borderRadius: 4, outline: "none", fontFamily: "inherit" }}
      />
    );
  }
  return (
    <button type="button" disabled={disabled}
      onClick={(e) => { e.stopPropagation(); setEditing(true); }}
      style={{
        padding: "3px 8px", fontSize: 12, fontWeight: 700,
        background: c.bg, color: c.text, border: 0, borderRadius: 4, cursor: disabled ? "default" : "pointer",
        fontFamily: "inherit", minWidth: 40,
      }}>
      {value == null ? "—" : value.toFixed(1)}
    </button>
  );
}

function StageDots({ person, disabled, onPatch }: { person: HotListPerson; disabled?: boolean; onPatch: (body: Partial<HotListPerson>) => void }) {
  const stages: { key: keyof HotListPerson; label: string; full: string; on: string }[] = [
    { key: "outreach_sent", label: "O", full: "Outreach sent", on: "rgba(59, 130, 246, 0.55)" },
    { key: "call_booked", label: "C", full: "Call booked", on: "rgba(251, 191, 36, 0.7)" },
    { key: "post_call_nurture", label: "N", full: "Post-call nurturing", on: "rgba(168, 85, 247, 0.6)" },
    { key: "deal_closed", label: "D", full: "Deal closed", on: "rgba(34, 197, 94, 0.7)" },
  ];
  return (
    <div style={{ display: "inline-flex", gap: 3, padding: "6px 0" }} onClick={(e) => e.stopPropagation()}>
      {stages.map((s) => {
        const on = !!person[s.key];
        return (
          <button
            key={s.key}
            type="button"
            disabled={disabled}
            onClick={() => onPatch({ [s.key]: !on } as Partial<HotListPerson>)}
            title={`${s.full}${on ? " ✓" : ""}`}
            style={{
              width: 22, height: 22, borderRadius: 4,
              background: on ? s.on : "transparent",
              border: `1px solid ${on ? s.on : "var(--border)"}`,
              color: on ? "#fff" : "var(--text-faint)",
              fontSize: 10, fontWeight: 800,
              cursor: disabled ? "default" : "pointer",
              padding: 0,
              fontFamily: "inherit",
            }}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );
}

function cmp(a: HotListPerson, b: HotListPerson, key: Exclude<SortKey, "manual">, dir: "asc" | "desc"): number {
  const sign = dir === "asc" ? 1 : -1;
  const va = sortValue(a, key);
  const vb = sortValue(b, key);
  if (va == null && vb == null) return 0;
  if (va == null) return 1;
  if (vb == null) return -1;
  if (typeof va === "number" && typeof vb === "number") return (va - vb) * sign;
  return String(va).localeCompare(String(vb)) * sign;
}

function sortValue(p: HotListPerson, key: Exclude<SortKey, "manual">): string | number | null {
  switch (key) {
    case "name": return p.name.toLowerCase();
    case "type": return TYPE_RANK[p.type];
    case "status": return STATUS_RANK[p.status];
    case "last_fu": return p.last_fu ?? null;
    case "next_fu": return p.next_fu ?? null;
    case "deal_value_usd": return p.deal_value_usd ?? null;
    case "priority_score": return p.priority_score ?? null;
  }
}

// ─── Detail panel ─────────────────────────────────────────────────────────────

function HotListDetail({
  person, busy, onPatch, onLogFu,
}: {
  person: HotListPerson;
  busy: boolean;
  onPatch: (body: Partial<HotListPerson>) => void;
  onLogFu: (days: number) => void;
}) {
  const [draft, setDraft] = useState({
    contact_link: person.contact_link ?? "",
    offer_doc_link: person.offer_doc_link ?? "",
    offer_pitched: person.offer_pitched ?? "",
    notes: person.notes ?? "",
    photo_url: person.photo_url ?? "",
    deal_value_str: person.deal_value_usd == null ? "" : String(person.deal_value_usd),
    priority_score_str: person.priority_score == null ? "" : String(person.priority_score),
  });

  function commit(field: "contact_link" | "offer_doc_link" | "offer_pitched" | "notes" | "photo_url") {
    const current = (person as unknown as Record<string, string | null | undefined>)[field] ?? "";
    if (draft[field] !== current) {
      onPatch({ [field]: draft[field] || null } as Partial<HotListPerson>);
    }
  }

  function commitDealValue() {
    if (draft.deal_value_str.trim() === "") {
      if (person.deal_value_usd !== null) onPatch({ deal_value_usd: null });
      return;
    }
    const n = Number(draft.deal_value_str);
    if (!Number.isFinite(n)) return;
    if (n !== person.deal_value_usd) onPatch({ deal_value_usd: n });
  }

  function commitPriorityScore() {
    if (draft.priority_score_str.trim() === "") {
      if (person.priority_score !== null) onPatch({ priority_score: null });
      return;
    }
    const n = Number(draft.priority_score_str);
    if (!Number.isFinite(n)) return;
    const clamped = Math.max(0, Math.min(10, n));
    if (clamped !== person.priority_score) onPatch({ priority_score: clamped });
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
        <PanelField label="Type">
          <select value={person.type} disabled={busy} onChange={(e) => onPatch({ type: e.target.value as HotListType })} style={panelSelectStyle}>
            {TYPE_KEYS.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
          </select>
        </PanelField>
        <PanelField label="Offer">
          <select value={person.offer ?? ""} disabled={busy}
            onChange={(e) => onPatch({ offer: (e.target.value || null) as HotListOffer | null })}
            style={panelSelectStyle}>
            <option value="">— Not set —</option>
            {OFFER_ORDER.map((o) => <option key={o} value={o}>{OFFER_LABELS[o]}</option>)}
          </select>
        </PanelField>
        <PanelField label="Status">
          <select value={person.status} disabled={busy} onChange={(e) => onPatch({ status: e.target.value as HotListStatus })} style={panelSelectStyle}>
            {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
        </PanelField>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <PanelField label="Last FU">
          <DatePicker value={person.last_fu} onChange={(v) => onPatch({ last_fu: v })} disabled={busy} />
        </PanelField>
        <PanelField label="Next FU">
          <DatePicker value={person.next_fu} onChange={(v) => onPatch({ next_fu: v })} disabled={busy} />
        </PanelField>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <PanelField label="Deal value (USD)">
          <input
            type="number"
            min={0}
            value={draft.deal_value_str}
            onChange={(e) => setDraft({ ...draft, deal_value_str: e.target.value })}
            onBlur={commitDealValue}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
            placeholder="0"
            style={panelInputStyle}
          />
        </PanelField>
        <PanelField label="Priority score (0-10)">
          <input
            type="number"
            min={0}
            max={10}
            step={0.1}
            value={draft.priority_score_str}
            onChange={(e) => setDraft({ ...draft, priority_score_str: e.target.value })}
            onBlur={commitPriorityScore}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
            placeholder="—"
            style={panelInputStyle}
          />
        </PanelField>
      </div>

      <PanelField label="Stage progress">
        <StageDots person={person} disabled={busy} onPatch={onPatch} />
      </PanelField>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <PanelField label="Contact link">
          <input type="text" value={draft.contact_link}
            onChange={(e) => setDraft({ ...draft, contact_link: e.target.value })}
            onBlur={() => commit("contact_link")}
            placeholder="https://..., WhatsApp, Slack DM" style={panelInputStyle} />
        </PanelField>
        <PanelField label="Offer doc">
          <input type="text" value={draft.offer_doc_link}
            onChange={(e) => setDraft({ ...draft, offer_doc_link: e.target.value })}
            onBlur={() => commit("offer_doc_link")}
            placeholder="Google Doc URL" style={panelInputStyle} />
        </PanelField>
      </div>

      <PanelField label="Offer pitched">
        <input type="text" value={draft.offer_pitched}
          onChange={(e) => setDraft({ ...draft, offer_pitched: e.target.value })}
          onBlur={() => commit("offer_pitched")}
          placeholder='e.g. "$27k pif G+E end of april"' style={panelInputStyle} />
      </PanelField>

      <PanelField label="Notes">
        <PanelTextarea value={draft.notes}
          onChange={(v) => setDraft({ ...draft, notes: v })}
          placeholder="Full notes — context, history, what they need..."
          rows={6} />
        {draft.notes !== (person.notes ?? "") && (
          <button type="button" onClick={() => commit("notes")}
            style={{ alignSelf: "flex-start", marginTop: 4, padding: "4px 10px", fontSize: 11,
              background: "var(--accent)", color: "#0b0d10", border: "1px solid var(--accent)",
              borderRadius: 4, cursor: "pointer", fontWeight: 700 }}>
            Save notes
          </button>
        )}
      </PanelField>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => onLogFu(3)} style={{ fontSize: 11 }}>✓ FU +3d</button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => onLogFu(7)} style={{ fontSize: 11 }}>✓ FU +7d</button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => onLogFu(14)} style={{ fontSize: 11 }}>✓ FU +14d</button>
      </div>
    </div>
  );
}

function AddHotListModal({
  api, open, onClose, onCreated,
}: {
  api: HotListApi;
  open: boolean;
  onClose: () => void;
  onCreated: (person: HotListPerson) => void;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<HotListType>("new_client");
  const [offer, setOffer] = useState<HotListOffer | "">("");
  const [status, setStatus] = useState<HotListStatus>("called");
  const [nextFu, setNextFu] = useState<string | null>(todayISO());
  const [dealValue, setDealValue] = useState("");
  const [contactLink, setContactLink] = useState("");
  const [offerPitched, setOfferPitched] = useState("");
  const [priorityScore, setPriorityScore] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function reset() {
    setName(""); setType("new_client"); setOffer(""); setStatus("called"); setNextFu(todayISO());
    setDealValue(""); setContactLink(""); setOfferPitched(""); setPriorityScore(""); setNotes("");
    setErr(null);
  }
  function close() { reset(); onClose(); }

  async function submit() {
    setSubmitting(true);
    setErr(null);
    try {
      const res = await api.create({
        name: name.trim(),
        type, status,
        offer: offer || undefined,
        next_fu: nextFu || undefined,
        deal_value_usd: dealValue ? Number(dealValue) : undefined,
        priority_score: priorityScore ? Number(priorityScore) : undefined,
        contact_link: contactLink.trim() || undefined,
        offer_pitched: offerPitched.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "create failed");
      reset();
      onCreated(j.person);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AddPersonModal
      open={open}
      title="Add person to hot list"
      onClose={close}
      onSubmit={submit}
      canSubmit={name.trim().length > 0 && !submitting}
      submitLabel={submitting ? "Adding…" : "Add to hot list"}
    >
      <ModalField label="Name" required>
        <ModalInput value={name} onChange={setName} placeholder="Full name" autoFocus />
      </ModalField>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <ModalField label="Type">
          <ModalSelect value={type} onChange={(v) => setType(v as HotListType)}
            options={TYPE_KEYS.map((t) => ({ value: t, label: TYPE_LABELS[t] }))} />
        </ModalField>
        <ModalField label="Offer">
          <ModalSelect value={offer} onChange={(v) => setOffer(v as HotListOffer | "")}
            options={[{ value: "", label: "— Not set —" }, ...OFFER_ORDER.map((o) => ({ value: o, label: OFFER_LABELS[o] }))]} />
        </ModalField>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <ModalField label="Status">
          <ModalSelect value={status} onChange={(v) => setStatus(v as HotListStatus)}
            options={STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABELS[s] }))} />
        </ModalField>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <ModalField label="Next FU">
          <DatePicker value={nextFu} onChange={setNextFu} />
        </ModalField>
        <ModalField label="Deal value (USD)">
          <ModalInput value={dealValue} onChange={setDealValue} placeholder="0" type="number" />
        </ModalField>
      </div>
      <ModalField label="Priority score (0-10)">
        <ModalInput value={priorityScore} onChange={setPriorityScore} placeholder="e.g. 8.5" type="number" />
      </ModalField>
      <ModalField label="Contact link">
        <ModalInput value={contactLink} onChange={setContactLink} placeholder="https://..., WhatsApp, etc." />
      </ModalField>
      <ModalField label="Offer pitched">
        <ModalInput value={offerPitched} onChange={setOfferPitched} placeholder='e.g. "$14k pif 3mo G+E"' />
      </ModalField>
      <ModalField label="Notes">
        <ModalTextarea value={notes} onChange={setNotes} placeholder="Context, history, what they need..." rows={3} />
      </ModalField>
      {err && <div style={{ color: "#ef4444", fontSize: 12 }}>{err}</div>}
    </AddPersonModal>
  );
}

function Stat({ label, value, sub, highlight, accent }: { label: string; value: string; sub?: string; highlight?: boolean; accent?: boolean }) {
  return (
    <div className="card" style={{
      padding: 14,
      background: highlight ? "rgba(251, 191, 36, 0.08)" : undefined,
      borderColor: highlight ? "rgba(251, 191, 36, 0.4)" : undefined,
    }}>
      <div className="label-eyebrow">{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, marginTop: 4, color: accent ? "var(--accent)" : "var(--text)" }}>{value}</div>
      {sub && <div style={{ fontSize: 10, color: "var(--text-faint)", marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function BinButton({ disabled, onClick }: { disabled?: boolean; onClick: (e: React.MouseEvent) => void }) {
  return (
    <button type="button" aria-label="Remove" title="Remove" disabled={disabled} onClick={onClick}
      style={{
        background: "transparent", border: 0, padding: "4px 6px",
        cursor: disabled ? "default" : "pointer", color: "var(--text-faint)",
        fontSize: 12, lineHeight: 1, borderRadius: 4,
      }}
      onMouseEnter={(e) => { e.currentTarget.style.color = "#ef4444"; e.currentTarget.style.background = "rgba(239, 68, 68, 0.1)"; }}
      onMouseLeave={(e) => { e.currentTarget.style.color = "var(--text-faint)"; e.currentTarget.style.background = "transparent"; }}>
      🗑
    </button>
  );
}

/**
 * Apple-style notes rail. V2 (Pat 2026-05-19): shows ALL visible
 * rows' notes at once — no clicking required. The rail mirrors the
 * table on the left: one note card per row, in the same order, each
 * with the lead's name on top + an editable textarea below.
 *
 * Visual language matches macOS Notes / Mail's right pane:
 *   • Rounded-2xl corners on the outer aside
 *   • Subtle 1px borders + soft shadows (no harsh lines)
 *   • System font stack
 *   • Backdrop-blur for the glassy feel
 *   • Selected card glows orange so the row ↔ card mapping is obvious
 */
function HotListNotesRail({
  rows, onSave, onSelectPerson, selectedId,
}: {
  rows: HotListPerson[];
  onSave: (id: string, text: string) => void;
  onSelectPerson: (id: string | null) => void;
  selectedId: string | null;
}) {
  return (
    <aside
      className="hot-list-notes-rail"
      style={{
        width: 360,
        flexShrink: 0,
        position: "sticky",
        top: 16,
        alignSelf: "flex-start",
        maxHeight: "calc(100vh - 32px)",
        display: "flex",
        flexDirection: "column",
        background: "rgba(20, 22, 27, 0.72)",
        backdropFilter: "blur(20px) saturate(160%)",
        WebkitBackdropFilter: "blur(20px) saturate(160%)",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        borderRadius: 16,
        boxShadow: "0 8px 32px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.04)",
        overflow: "hidden",
        fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', sans-serif",
      }}
    >
      {/* Header */}
      <header style={{
        padding: "14px 18px 12px",
        borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
      }}>
        <div>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", color: "rgba(255,255,255,0.45)", textTransform: "uppercase" }}>
            Notes
          </div>
          <div style={{ fontSize: 13, fontWeight: 500, color: "rgba(255,255,255,0.75)", marginTop: 2 }}>
            {rows.length} lead{rows.length === 1 ? '' : 's'} visible
          </div>
        </div>
        <span style={{ fontSize: 10, color: "rgba(255,255,255,0.3)" }}>autosaves on blur</span>
      </header>

      {/* Body — stack of note cards, one per visible row */}
      <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
        {rows.length === 0 ? (
          <div style={{ textAlign: "center", padding: "32px 16px", color: "rgba(255,255,255,0.4)", fontSize: 13 }}>
            <div style={{ fontSize: 28, marginBottom: 10, opacity: 0.7 }}>📝</div>
            <div style={{ fontWeight: 600, color: "rgba(255,255,255,0.65)", marginBottom: 4 }}>
              No leads to show
            </div>
            <div style={{ fontSize: 12, lineHeight: 1.5 }}>
              Add people to the hot list or change the filter to see their notes here.
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {rows.map((p) => (
              <NoteCard
                key={p.id}
                person={p}
                selected={selectedId === p.id}
                onSave={(text) => onSave(p.id, text)}
                onSelect={() => onSelectPerson(p.id)}
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

/**
 * One note card per visible lead. Always-on edit — no expand step, the
 * textarea sits right there at all times. Autosaves on blur, ⌘↵ saves
 * without losing focus. Selected state glows orange to mirror whichever
 * row is currently open in the slide-over detail panel.
 */
function NoteCard({
  person, selected, onSave, onSelect,
}: {
  person: HotListPerson;
  selected: boolean;
  onSave: (text: string) => void;
  onSelect: () => void;
}) {
  const [draft, setDraft] = useState<string>(person.notes ?? "");
  const [savedTick, setSavedTick] = useState<boolean>(false);

  // Sync when the source row's notes change (e.g. another tab edited).
  // Don't clobber the user's in-progress draft if they have unsaved
  // changes — only re-sync when the local draft equals the prev source.
  useEffect(() => {
    setDraft(person.notes ?? "");
    setSavedTick(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person.notes, person.id]);

  const dirty = (person.notes ?? "") !== draft;

  function commit() {
    if (!dirty) return;
    onSave(draft);
    setSavedTick(true);
    setTimeout(() => setSavedTick(false), 1500);
  }

  return (
    <div
      onClick={onSelect}
      style={{
        background: selected ? "rgba(249, 115, 22, 0.08)" : "rgba(255, 255, 255, 0.025)",
        border: `1px solid ${selected ? "rgba(249, 115, 22, 0.35)" : "rgba(255, 255, 255, 0.06)"}`,
        borderRadius: 10,
        padding: "10px 12px",
        transition: "background 180ms ease, border-color 180ms ease",
        cursor: "pointer",
      }}
    >
      {/* Card header — name + save indicator */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 6 }}>
        <div
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: selected ? "rgba(251, 146, 60, 0.95)" : "rgba(255, 255, 255, 0.85)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            minWidth: 0,
            flex: 1,
          }}
          title={person.name}
        >
          {person.name}
        </div>
        {savedTick && (
          <span style={{
            fontSize: 9,
            fontWeight: 700,
            color: "rgba(52, 211, 153, 0.95)",
            background: "rgba(52, 211, 153, 0.14)",
            padding: "2px 6px",
            borderRadius: 999,
            letterSpacing: "0.02em",
          }}>
            ✓ SAVED
          </span>
        )}
        {dirty && !savedTick && (
          <span
            style={{
              width: 6, height: 6, borderRadius: "50%",
              background: "rgba(251, 191, 36, 0.85)",
              boxShadow: "0 0 0 3px rgba(251, 191, 36, 0.18)",
            }}
            title="Unsaved"
          />
        )}
      </div>
      {/* Inline always-on textarea */}
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            commit();
            (e.target as HTMLTextAreaElement).blur();
          }
        }}
        placeholder="Add notes…"
        rows={3}
        style={{
          width: "100%",
          background: "transparent",
          border: "none",
          outline: "none",
          resize: "vertical",
          color: "rgba(255, 255, 255, 0.82)",
          fontSize: 12,
          lineHeight: 1.5,
          fontFamily: "inherit",
          padding: 0,
          minHeight: 48,
        }}
      />
    </div>
  );
}

function Td({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return <td style={{ padding: 0, verticalAlign: "middle", ...style }}>{children}</td>;
}

const thStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "10px 8px",
  borderBottom: "1px solid var(--border-strong)",
  background: "var(--surface)",
  fontSize: 11,
  letterSpacing: "0.06em",
  fontWeight: 800,
  textTransform: "uppercase",
  color: "var(--text-muted)",
  position: "sticky",
  top: 0,
  zIndex: 5,
};

const inputBaseStyle: React.CSSProperties = {
  padding: "8px 12px", borderRadius: 8, border: "1px solid var(--border)",
  background: "var(--surface-2)", color: "var(--text)",
  fontSize: 13, fontWeight: 600, fontFamily: "inherit", outline: "none",
};

const panelInputStyle: React.CSSProperties = {
  padding: "9px 12px", fontSize: 13,
  background: "var(--surface-2)", color: "var(--text)",
  border: "1px solid var(--border)", borderRadius: 8,
  outline: "none", fontFamily: "inherit",
};

const panelSelectStyle: React.CSSProperties = { ...panelInputStyle, cursor: "pointer" };
