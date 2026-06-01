"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface Props {
  value: string | null;
  onChange: (next: string | null) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Render the trigger as a small inline cell (table) vs a full input (panel/modal). */
  inline?: boolean;
}

function fmt(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" });
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function pad(n: number): string { return String(n).padStart(2, "0"); }

function isoFor(year: number, month: number, day: number): string {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

const DOW = ["S", "M", "T", "W", "T", "F", "S"];

export default function DatePicker({ value, onChange, disabled, placeholder, inline }: Props) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [popStyle, setPopStyle] = useState<React.CSSProperties>({ position: "fixed", left: -9999, top: -9999 });

  function computePosition(): React.CSSProperties {
    const t = triggerRef.current;
    if (!t) return popStyle;
    const r = t.getBoundingClientRect();
    const popWidth = 280;
    const popHeight = 320;
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < popHeight && r.top > popHeight;
    return {
      position: "fixed",
      left: Math.min(r.left, window.innerWidth - popWidth - 8),
      top: openUp ? undefined : r.bottom + 4,
      bottom: openUp ? window.innerHeight - r.top + 4 : undefined,
      width: popWidth,
      zIndex: 1100,
    };
  }

  const today = new Date();
  const init = value ? new Date(value + "T00:00:00") : today;
  const [viewYear, setViewYear] = useState(init.getFullYear());
  const [viewMonth, setViewMonth] = useState(init.getMonth());

  useEffect(() => {
    if (!open) return;
    if (value) {
      const d = new Date(value + "T00:00:00");
      setViewYear(d.getFullYear());
      setViewMonth(d.getMonth());
    }
    const onClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onScrollResize = () => setPopStyle(computePosition());
    window.addEventListener("scroll", onScrollResize, true);
    window.addEventListener("resize", onScrollResize);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", onScrollResize, true);
      window.removeEventListener("resize", onScrollResize);
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, value]);

  function prevMonth() {
    if (viewMonth === 0) { setViewMonth(11); setViewYear((y) => y - 1); }
    else setViewMonth((m) => m - 1);
  }
  function nextMonth() {
    if (viewMonth === 11) { setViewMonth(0); setViewYear((y) => y + 1); }
    else setViewMonth((m) => m + 1);
  }

  // Build calendar grid: 6 weeks × 7 days
  const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
  const startOffset = firstDayOfMonth.getDay(); // 0=Sun
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: { iso: string; label: number; current: boolean }[] = [];
  // Leading days from previous month
  const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
  for (let i = startOffset - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const m = viewMonth === 0 ? 11 : viewMonth - 1;
    const y = viewMonth === 0 ? viewYear - 1 : viewYear;
    cells.push({ iso: isoFor(y, m, d), label: d, current: false });
  }
  for (let d = 1; d <= daysInMonth; d++) cells.push({ iso: isoFor(viewYear, viewMonth, d), label: d, current: true });
  // Trailing days from next month
  while (cells.length < 42) {
    const idx = cells.length - (startOffset + daysInMonth);
    const d = idx + 1;
    const m = viewMonth === 11 ? 0 : viewMonth + 1;
    const y = viewMonth === 11 ? viewYear + 1 : viewYear;
    cells.push({ iso: isoFor(y, m, d), label: d, current: false });
  }

  const todayIso = todayISO();

  const triggerInline: React.CSSProperties = {
    padding: "6px 8px",
    fontSize: 12,
    background: "transparent",
    color: value ? "var(--text)" : "var(--text-faint)",
    border: 0,
    cursor: disabled ? "default" : "pointer",
    fontFamily: "inherit",
    textAlign: "left",
    minHeight: 28,
    width: "100%",
  };
  const triggerFull: React.CSSProperties = {
    padding: "9px 12px",
    fontSize: 13,
    background: "var(--surface-2)",
    color: value ? "var(--text)" : "var(--text-faint)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    cursor: disabled ? "default" : "pointer",
    fontFamily: "inherit",
    textAlign: "left",
    width: "100%",
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          if (disabled) return;
          if (!open) {
            setPopStyle(computePosition());
            setOpen(true);
          } else {
            setOpen(false);
          }
        }}
        style={inline ? triggerInline : triggerFull}
      >
        {value ? fmt(value) : (placeholder ?? "—")}
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={popRef}
          style={{
            ...popStyle,
            background: "var(--surface)",
            border: "1px solid var(--border-strong)",
            borderRadius: 12,
            padding: 12,
            boxShadow: "0 16px 48px rgba(0, 0, 0, 0.5)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <button type="button" onClick={prevMonth} style={navBtn}>‹</button>
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>
              {new Date(viewYear, viewMonth, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
            </div>
            <button type="button" onClick={nextMonth} style={navBtn}>›</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, marginBottom: 4 }}>
            {DOW.map((d, i) => (
              <div key={i} style={{ fontSize: 10, fontWeight: 700, color: "var(--text-faint)", textAlign: "center", padding: "4px 0", letterSpacing: "0.04em" }}>{d}</div>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }}>
            {cells.map((c) => {
              const isToday = c.iso === todayIso;
              const isSelected = c.iso === value;
              return (
                <button
                  key={c.iso}
                  type="button"
                  onClick={() => { onChange(c.iso); setOpen(false); }}
                  style={{
                    padding: "8px 0",
                    fontSize: 12,
                    fontWeight: isSelected ? 800 : (isToday ? 700 : 500),
                    background: isSelected ? "var(--accent)" : (isToday ? "var(--surface-2)" : "transparent"),
                    color: isSelected ? "#0b0d10" : (c.current ? "var(--text)" : "var(--text-faint)"),
                    border: isToday && !isSelected ? "1px solid var(--accent)" : "1px solid transparent",
                    borderRadius: 6,
                    cursor: "pointer",
                    fontFamily: "inherit",
                  }}
                  onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = "var(--surface-2)"; }}
                  onMouseLeave={(e) => { if (!isSelected && !isToday) e.currentTarget.style.background = "transparent"; }}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12, gap: 6 }}>
            <button type="button" onClick={() => { onChange(null); setOpen(false); }} style={footerBtn}>Clear</button>
            <button type="button" onClick={() => { onChange(todayIso); setOpen(false); }} style={{ ...footerBtn, color: "var(--accent)", fontWeight: 700 }}>Today</button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

const navBtn: React.CSSProperties = {
  background: "transparent",
  border: 0,
  color: "var(--text-muted)",
  fontSize: 18,
  cursor: "pointer",
  padding: "4px 10px",
  borderRadius: 4,
  fontFamily: "inherit",
};

const footerBtn: React.CSSProperties = {
  background: "transparent",
  border: 0,
  color: "var(--text-muted)",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
  padding: "4px 8px",
  borderRadius: 4,
  fontFamily: "inherit",
};
