"use client";

interface Props {
  value: boolean;
  onSave: (next: boolean) => void | Promise<void>;
  disabled?: boolean;
}

export default function CheckboxCell({ value, onSave, disabled }: Props) {
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "6px 8px" }}
    >
      <input
        type="checkbox"
        checked={value}
        disabled={disabled}
        onChange={(e) => void onSave(e.target.checked)}
        style={{ width: 16, height: 16, cursor: disabled ? "default" : "pointer", accentColor: "var(--accent)" }}
      />
    </div>
  );
}
