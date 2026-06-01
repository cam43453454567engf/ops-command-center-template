"use client";

interface Props {
  name: string;
  url: string | null;
  size?: number;
}

const PALETTE = [
  { bg: "rgba(59, 130, 246, 0.2)",  text: "#60a5fa" },
  { bg: "rgba(168, 85, 247, 0.2)",  text: "#c084fc" },
  { bg: "rgba(236, 72, 153, 0.2)",  text: "#f472b6" },
  { bg: "rgba(34, 197, 94, 0.2)",   text: "#4ade80" },
  { bg: "rgba(251, 191, 36, 0.2)",  text: "#fbbf24" },
  { bg: "rgba(249, 115, 22, 0.2)",  text: "#fb923c" },
  { bg: "rgba(239, 68, 68, 0.2)",   text: "#f87171" },
  { bg: "rgba(45, 212, 191, 0.2)",  text: "#2dd4bf" },
];

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function Avatar({ name, url, size }: Props) {
  const s = size ?? 32;
  if (url) {
    return (
      <img
        src={url}
        alt={name}
        width={s}
        height={s}
        style={{
          width: s, height: s,
          borderRadius: "50%",
          objectFit: "cover",
          flexShrink: 0,
          border: "1px solid var(--border)",
        }}
        onError={(e) => {
          // Hide broken images so the initials fallback shows
          (e.target as HTMLImageElement).style.display = "none";
        }}
      />
    );
  }
  const c = PALETTE[hashName(name) % PALETTE.length];
  return (
    <div
      aria-label={name}
      style={{
        width: s, height: s,
        borderRadius: "50%",
        background: c.bg,
        color: c.text,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: s * 0.4,
        fontWeight: 700,
        letterSpacing: "0.02em",
        flexShrink: 0,
        userSelect: "none",
      }}
    >
      {initials(name)}
    </div>
  );
}
