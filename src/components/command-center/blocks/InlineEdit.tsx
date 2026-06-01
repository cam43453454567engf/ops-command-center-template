"use client";

import {
  useState,
  useRef,
  useEffect,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/command-center/utils";

// ─── InlineEdit ─────────────────────────────────────────
/**
 * Click-to-edit text field. Press Enter or blur to save.
 */

interface InlineEditProps {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  editClassName?: string;
  placeholder?: string;
  multiline?: boolean;
  as?: "span" | "h3" | "p" | "div";
}

export function InlineEdit({
  value,
  onChange,
  className = "text-sm text-gray-300",
  editClassName,
  placeholder = "Click to edit...",
  multiline = false,
  as: Tag = "span",
}: InlineEditProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const save = () => {
    setEditing(false);
    if (draft.trim() !== value) {
      onChange(draft.trim());
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !multiline) {
      e.preventDefault();
      save();
    }
    if (e.key === "Escape") {
      setDraft(value);
      setEditing(false);
    }
  };

  if (editing) {
    const cls =
      editClassName ||
      cn(
        className,
        "bg-transparent border-b border-blue-500/50 focus:outline-none focus:border-blue-400 w-full"
      );
    if (multiline) {
      return (
        <textarea
          ref={inputRef as React.RefObject<HTMLTextAreaElement>}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={handleKeyDown}
          className={cn(cls, "resize-none min-h-[40px]")}
          rows={2}
        />
      );
    }
    return (
      <input
        ref={inputRef as React.RefObject<HTMLInputElement>}
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={handleKeyDown}
        className={cls}
      />
    );
  }

  return (
    <Tag
      onClick={() => setEditing(true)}
      className={cn(
        className,
        "inline-editable",
        !value && "italic text-text-dim"
      )}
    >
      {value || placeholder}
    </Tag>
  );
}

// ─── InlineNumber ───────────────────────────────────────

interface InlineNumberProps {
  value: number;
  onChange: (value: number) => void;
  className?: string;
  prefix?: string;
  suffix?: string;
  min?: number;
  max?: number;
  step?: number;
}

export function InlineNumber({
  value,
  onChange,
  className = "text-sm text-white font-semibold",
  prefix = "",
  suffix = "",
  min,
  max,
  step = 1,
}: InlineNumberProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value.toString());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setDraft(value.toString()), [value]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const save = () => {
    setEditing(false);
    const n = parseFloat(draft);
    if (!isNaN(n) && n !== value) {
      onChange(
        Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n))
      );
    }
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="number"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") {
            setDraft(value.toString());
            setEditing(false);
          }
        }}
        step={step}
        min={min}
        max={max}
        className={cn(
          className,
          "bg-transparent border-b border-blue-500/50 focus:outline-none w-16 text-center"
        )}
      />
    );
  }

  return (
    <span
      onClick={() => setEditing(true)}
      className={cn(className, "inline-editable")}
    >
      {prefix}
      {value}
      {suffix}
    </span>
  );
}

// ─── InlineSelect ───────────────────────────────────────

interface InlineSelectProps<T extends string> {
  value: T;
  options: { value: T; label: string; className?: string }[];
  onChange: (value: T) => void;
  renderValue?: (value: T) => ReactNode;
}

export function InlineSelect<T extends string>({
  value,
  options,
  onChange,
  renderValue,
}: InlineSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        setOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="cursor-pointer hover:opacity-80 transition-opacity"
      >
        {renderValue ? (
          renderValue(value)
        ) : (
          <span>
            {options.find((o) => o.value === value)?.label || value}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute z-50 mt-1 right-0 min-w-[140px] bg-surface-elevated border border-white/[0.1] rounded-lg shadow-lg py-1">
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className={cn(
                "w-full text-left px-3 py-1.5 text-xs hover:bg-white/[0.06] transition-colors",
                opt.value === value && "bg-white/[0.04] font-medium",
                opt.className || "text-gray-300"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
