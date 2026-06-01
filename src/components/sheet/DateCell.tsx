"use client";

import { useRef } from "react";

interface Props {
  value: string | null;
  onSave: (next: string | null) => void | Promise<void>;
  disabled?: boolean;
}

function fmt(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" });
}

export default function DateCell({ value, onSave, disabled }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  function openPicker() {
    if (disabled) return;
    const el = inputRef.current;
    if (!el) return;
    // Modern browsers expose showPicker; fall back to focus.
    if (typeof (el as HTMLInputElement & { showPicker?: () => void }).showPicker === "function") {
      try {
        (el as HTMLInputElement & { showPicker: () => void }).showPicker();
        return;
      } catch {}
    }
    el.focus();
  }

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        openPicker();
      }}
      style={{
        padding: "6px 8px",
        minHeight: 28,
        cursor: disabled ? "default" : "pointer",
        fontSize: 12,
        position: "relative",
        display: "flex",
        alignItems: "center",
      }}
    >
      <input
        ref={inputRef}
        type="date"
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.value || null;
          if (next !== value) void onSave(next);
        }}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "absolute",
          inset: 0,
          opacity: 0,
          pointerEvents: "none",
          cursor: disabled ? "default" : "pointer",
        }}
      />
      {value ? (
        <span style={{ color: "var(--text)" }}>{fmt(value)}</span>
      ) : (
        <span style={{ color: "var(--text-faint)" }}>—</span>
      )}
    </div>
  );
}
