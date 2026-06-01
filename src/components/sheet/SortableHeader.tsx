"use client";

export type SortDir = "asc" | "desc" | null;

interface Props {
  label: string;
  dir: SortDir;
  onClick: () => void;
  align?: "left" | "right" | "center";
}

export default function SortableHeader({ label, dir, onClick, align }: Props) {
  return (
    <th
      style={{
        textAlign: align ?? "left",
        padding: "10px 8px",
        borderBottom: "1px solid var(--border-strong)",
        position: "sticky",
        top: 0,
        background: "var(--surface)",
        zIndex: 5,
      }}
    >
      <button
        type="button"
        onClick={onClick}
        style={{
          background: "transparent",
          border: 0,
          padding: 0,
          cursor: "pointer",
          color: dir ? "var(--text)" : "var(--text-muted)",
          fontSize: 11,
          letterSpacing: "0.06em",
          fontWeight: 800,
          textTransform: "uppercase",
          fontFamily: "inherit",
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
        }}
      >
        <span>{label}</span>
        <span style={{ fontSize: 9, opacity: dir ? 1 : 0.4, lineHeight: 1 }}>
          {dir === "asc" ? "▲" : dir === "desc" ? "▼" : "↕"}
        </span>
      </button>
    </th>
  );
}
