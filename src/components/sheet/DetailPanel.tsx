"use client";

import { useEffect, useState } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

const ANIM_MS = 240;

/**
 * Side panel from the right with a smooth slide-in animation. Does NOT dim
 * the page or lock scrolling. Closes on Escape or X button (animates out).
 */
export default function DetailPanel({ open, onClose, title, subtitle, headerActions, children }: Props) {
  const [mounted, setMounted] = useState(false);
  const [showing, setShowing] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      // Two RAFs to ensure the initial off-screen state paints before the transition starts
      const id1 = requestAnimationFrame(() => {
        const id2 = requestAnimationFrame(() => setShowing(true));
        return () => cancelAnimationFrame(id2);
      });
      return () => cancelAnimationFrame(id1);
    } else {
      setShowing(false);
      const t = setTimeout(() => setMounted(false), ANIM_MS);
      return () => clearTimeout(t);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  return (
    <aside
      role="dialog"
      aria-label={title}
      style={{
        position: "fixed",
        top: 0,
        right: showing ? 0 : "-500px",
        height: "100vh",
        width: "min(480px, 96vw)",
        background: "var(--surface)",
        borderLeft: "1px solid var(--border-strong)",
        boxShadow: showing ? "-20px 0 48px rgba(0, 0, 0, 0.5)" : "-12px 0 32px rgba(0, 0, 0, 0.0)",
        zIndex: 50,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        opacity: showing ? 1 : 0.4,
        transition: `right ${ANIM_MS}ms cubic-bezier(0.16, 1, 0.3, 1), opacity ${ANIM_MS}ms ease, box-shadow ${ANIM_MS}ms ease`,
      }}
    >
      <header
        style={{
          padding: "16px 20px",
          borderBottom: "1px solid var(--border)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 12,
          background: "var(--surface)",
          flexShrink: 0,
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "var(--text)", lineHeight: 1.2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {title}
          </h2>
          {subtitle && (
            <div style={{ marginTop: 6, fontSize: 11, color: "var(--text-muted)", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              {subtitle}
            </div>
          )}
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          {headerActions}
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{
              background: "transparent",
              border: 0,
              color: "var(--text-muted)",
              fontSize: 22,
              lineHeight: 1,
              cursor: "pointer",
              padding: 4,
              borderRadius: 4,
              width: 28,
              height: 28,
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = "var(--surface-2)"; e.currentTarget.style.color = "var(--text)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-muted)"; }}
          >
            ×
          </button>
        </div>
      </header>
      <div style={{ padding: "16px 20px 32px", overflowY: "auto", flex: 1 }}>
        {children}
      </div>
    </aside>
  );
}

export function PanelField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "grid", gap: 6, marginBottom: 16 }}>
      <span style={{ fontSize: 10, fontWeight: 800, color: "var(--text-muted)", letterSpacing: "0.06em", textTransform: "uppercase" }}>
        {label}
      </span>
      {children}
    </div>
  );
}

export function PanelInput({
  value, onChange, placeholder, type,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <input
      type={type ?? "text"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      style={{
        padding: "9px 12px",
        fontSize: 13,
        background: "var(--surface-2)",
        color: "var(--text)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        outline: "none",
        fontFamily: "inherit",
      }}
      onFocus={(e) => { e.currentTarget.style.borderColor = "var(--accent)"; }}
      onBlur={(e) => { e.currentTarget.style.borderColor = "var(--border)"; }}
    />
  );
}

export function PanelTextarea({
  value, onChange, placeholder, rows,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows ?? 4}
      style={{
        padding: "10px 12px",
        fontSize: 13,
        lineHeight: 1.55,
        background: "var(--surface-2)",
        color: "var(--text)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        outline: "none",
        fontFamily: "inherit",
        resize: "vertical",
      }}
      onFocus={(e) => { e.currentTarget.style.borderColor = "var(--accent)"; }}
      onBlur={(e) => { e.currentTarget.style.borderColor = "var(--border)"; }}
    />
  );
}
