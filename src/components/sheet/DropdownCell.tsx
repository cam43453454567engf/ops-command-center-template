"use client";

interface Option<T extends string> {
  value: T;
  label: string;
}

interface Props<T extends string> {
  value: T;
  options: Option<T>[];
  onSave: (next: T) => void | Promise<void>;
  pillColors?: { bg: string; text: string; border: string };
  disabled?: boolean;
}

export default function DropdownCell<T extends string>({
  value,
  options,
  onSave,
  pillColors,
  disabled,
}: Props<T>) {
  const c = pillColors ?? { bg: "var(--surface-2)", text: "var(--text)", border: "var(--border)" };
  return (
    <select
      value={value}
      disabled={disabled}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const next = e.target.value as T;
        if (next !== value) void onSave(next);
      }}
      style={{
        padding: "3px 8px",
        margin: "6px 8px",
        fontSize: 11,
        fontWeight: 800,
        borderRadius: 6,
        border: `1px solid ${c.border}`,
        background: c.bg,
        color: c.text,
        cursor: disabled ? "default" : "pointer",
        fontFamily: "inherit",
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
