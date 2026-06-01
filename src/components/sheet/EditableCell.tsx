"use client";

import { useState, useRef, useEffect } from "react";

interface Props {
  value: string | null;
  placeholder?: string;
  /** When set and value is null, shows "+ {emptyAction}" as a clickable affordance instead of placeholder text. */
  emptyAction?: string;
  onSave: (next: string | null) => void | Promise<void>;
  multiline?: boolean;
  renderDisplay?: (v: string | null) => React.ReactNode;
  disabled?: boolean;
}

export default function EditableCell({
  value,
  placeholder,
  emptyAction,
  onSave,
  multiline,
  renderDisplay,
  disabled,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const ref = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (editing && ref.current) ref.current.focus();
  }, [editing]);

  useEffect(() => {
    setDraft(value ?? "");
  }, [value]);

  if (!editing) {
    let display: React.ReactNode;
    if (renderDisplay) {
      display = renderDisplay(value);
    } else if (value) {
      display = value;
    } else if (emptyAction) {
      display = (
        <span
          style={{
            color: "var(--text-faint)",
            fontSize: 11,
            fontStyle: "italic",
            border: "1px dashed var(--border)",
            padding: "2px 8px",
            borderRadius: 4,
            display: "inline-block",
            transition: "all 120ms ease",
          }}
        >
          + {emptyAction}
        </span>
      );
    } else {
      display = <span style={{ color: "var(--text-faint)" }}>{placeholder ?? "—"}</span>;
    }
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
          cursor: disabled ? "default" : "text",
          borderRadius: 4,
          fontSize: 12,
        }}
      >
        {display}
      </div>
    );
  }

  function commit() {
    setEditing(false);
    const next = draft.trim() === "" ? null : draft;
    if (next !== value) void onSave(next);
  }

  function cancel() {
    setEditing(false);
    setDraft(value ?? "");
  }

  const sharedStyle: React.CSSProperties = {
    width: "100%",
    padding: "6px 8px",
    fontSize: 12,
    background: "var(--surface)",
    color: "var(--text)",
    border: "1px solid var(--accent)",
    borderRadius: 4,
    outline: "none",
    fontFamily: "inherit",
  };

  if (multiline) {
    return (
      <textarea
        ref={ref as React.RefObject<HTMLTextAreaElement>}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancel();
        }}
        rows={3}
        style={{ ...sharedStyle, resize: "vertical" }}
      />
    );
  }
  return (
    <input
      ref={ref as React.RefObject<HTMLInputElement>}
      type="text"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") cancel();
      }}
      style={sharedStyle}
    />
  );
}
