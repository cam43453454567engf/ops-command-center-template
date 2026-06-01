"use client";

import { useEffect, useRef, useState } from "react";

interface PillColors { bg: string; text: string; border: string; }

interface Option<T extends string> {
  value: T;
  label: string;
  colors?: PillColors;
}

interface Props<T extends string> {
  value: T;
  options: Option<T>[];
  onSave: (next: T) => void | Promise<void>;
  pillColors?: PillColors;
  disabled?: boolean;
  /** When true, renders trigger as plain text instead of a colored pill (for filter dropdowns). */
  asFilter?: boolean;
  /** Render the trigger to look like a textbox (used by FilterMenu). */
  filterPlaceholder?: string;
}

/**
 * Custom dropdown to replace native <select>. Each option can carry its own
 * color (so the menu shows colored pills, not plain text).
 */
export default function MenuDropdown<T extends string>({
  value, options, onSave, pillColors, disabled, asFilter, filterPlaceholder,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({ position: "fixed", left: -9999, top: -9999 });

  function computePosition(): React.CSSProperties {
    const t = triggerRef.current;
    if (!t) return menuStyle;
    const r = t.getBoundingClientRect();
    const menuWidth = Math.max(180, r.width);
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < 240 && r.top > 240;
    return {
      position: "fixed",
      left: Math.min(r.left, window.innerWidth - menuWidth - 8),
      top: openUp ? undefined : r.bottom + 4,
      bottom: openUp ? window.innerHeight - r.top + 4 : undefined,
      minWidth: menuWidth,
      zIndex: 1000,
    };
  }

  const current = options.find((o) => o.value === value);
  const triggerColors = pillColors ?? current?.colors ?? { bg: "var(--surface-2)", text: "var(--text)", border: "var(--border)" };

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onScrollResize = () => setMenuStyle(computePosition());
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
  }, [open]);

  const triggerStyle: React.CSSProperties = asFilter
    ? {
        padding: "8px 12px",
        fontSize: 13,
        fontWeight: 600,
        borderRadius: 8,
        border: "1px solid var(--border)",
        background: "var(--surface-2)",
        color: "var(--text)",
        cursor: disabled ? "default" : "pointer",
        fontFamily: "inherit",
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        minWidth: 130,
        justifyContent: "space-between",
      }
    : {
        padding: "4px 8px",
        margin: "6px 6px",
        fontSize: 11,
        fontWeight: 800,
        borderRadius: 6,
        border: `1px solid ${triggerColors.border}`,
        background: triggerColors.bg,
        color: triggerColors.text,
        cursor: disabled ? "default" : "pointer",
        fontFamily: "inherit",
        letterSpacing: "0.02em",
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        // Pat 2026-05-12: don't clip the pill — show the full
        // status/type/offer label so "Deposit Taken" doesn't read as
        // "Deposit…". whiteSpace below keeps it on one line; the cell
        // grows to fit.
        whiteSpace: "nowrap",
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
            setMenuStyle(computePosition());
            setOpen(true);
          } else {
            setOpen(false);
          }
        }}
        style={triggerStyle}
      >
        <span style={{ whiteSpace: "nowrap" }}>
          {current?.label ?? filterPlaceholder ?? value}
        </span>
        <span style={{ fontSize: 9, opacity: 0.7, flexShrink: 0 }}>▾</span>
      </button>
      {open && (
        <div
          ref={menuRef}
          role="listbox"
          style={{
            ...menuStyle,
            background: "var(--surface)",
            border: "1px solid var(--border-strong)",
            borderRadius: 8,
            padding: 4,
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.5)",
            display: "grid",
            gap: 2,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {options.map((o) => {
            const selected = o.value === value;
            const optColors = o.colors;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  if (!selected) void onSave(o.value);
                  setOpen(false);
                }}
                style={{
                  textAlign: "left",
                  padding: "6px 10px",
                  fontSize: 12,
                  fontWeight: selected ? 700 : 600,
                  background: optColors ? optColors.bg : (selected ? "var(--surface-2)" : "transparent"),
                  color: optColors ? optColors.text : "var(--text)",
                  border: optColors ? `1px solid ${optColors.border}` : "1px solid transparent",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontFamily: "inherit",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  letterSpacing: "0.02em",
                }}
                onMouseEnter={(e) => {
                  if (!selected && !optColors) e.currentTarget.style.background = "var(--surface-2)";
                }}
                onMouseLeave={(e) => {
                  if (!selected && !optColors) e.currentTarget.style.background = "transparent";
                }}
              >
                <span style={{ width: 12, fontSize: 10, color: optColors ? optColors.text : "var(--accent)", opacity: selected ? 1 : 0 }}>✓</span>
                <span>{o.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
