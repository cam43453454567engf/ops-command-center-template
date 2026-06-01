"use client";

import { useState, useEffect } from "react";

interface Props {
  value: number | null;
  prefix?: string;
  placeholder?: string;
  onSave: (next: number | null) => void | Promise<void>;
  disabled?: boolean;
}

export default function NumberCell({ value, prefix, placeholder, onSave, disabled }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value === null ? "" : String(value));

  useEffect(() => {
    setDraft(value === null ? "" : String(value));
  }, [value]);

  if (!editing) {
    return (
      <div
        onClick={(e) => {
          if (disabled) return;
          e.stopPropagation();
          setEditing(true);
        }}
        style={{
          padding: "6px 8px",
          minHeight: 28,
          fontSize: 12,
          fontWeight: 700,
          cursor: disabled ? "default" : "text",
        }}
      >
        {value === null ? (
          <span style={{ color: "var(--text-faint)", fontWeight: 500 }}>{placeholder ?? "—"}</span>
        ) : (
          <span>
            {prefix}
            {value.toLocaleString()}
          </span>
        )}
      </div>
    );
  }

  function commit() {
    setEditing(false);
    if (draft.trim() === "") {
      if (value !== null) void onSave(null);
      return;
    }
    const n = Number(draft);
    if (Number.isNaN(n)) return;
    if (n !== value) void onSave(n);
  }

  return (
    <input
      autoFocus
      type="number"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          setEditing(false);
          setDraft(value === null ? "" : String(value));
        }
      }}
      onClick={(e) => e.stopPropagation()}
      style={{
        width: "100%",
        padding: "6px 8px",
        fontSize: 12,
        fontWeight: 700,
        background: "var(--surface)",
        color: "var(--text)",
        border: "1px solid var(--accent)",
        borderRadius: 4,
        outline: "none",
      }}
    />
  );
}
