"use client";

import { useRef, useState } from "react";
import Avatar from "./Avatar";

interface Props {
  name: string;
  url: string | null;
  onChange: (url: string | null) => void;
  size?: number;
}

export default function AvatarUpload({ name, url, onChange, size }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const s = size ?? 56;

  async function handleFile(file: File) {
    setUploading(true);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      // When this component is rendered inside the public /h/<token>
      // hot-list view, the upload endpoint is in PUBLIC_PATHS but rejects
      // requests with no auth. Forward the share token so the handler can
      // validate it.
      let uploadUrl = "/api/avatars/upload";
      if (typeof window !== "undefined") {
        const m = window.location.pathname.match(/^\/h\/([^\/?#]+)/);
        if (m && m[1]) uploadUrl += `?t=${encodeURIComponent(m[1])}`;
      }
      const res = await fetch(uploadUrl, { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "upload failed");
      onChange(j.url);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={uploading}
        title="Click to upload a photo"
        style={{
          background: "transparent",
          border: 0,
          padding: 0,
          cursor: uploading ? "default" : "pointer",
          position: "relative",
          opacity: uploading ? 0.5 : 1,
        }}
      >
        <Avatar name={name} url={url} size={s} />
        <span
          style={{
            position: "absolute",
            bottom: -2,
            right: -2,
            background: "var(--accent)",
            color: "#0b0d10",
            width: 22,
            height: 22,
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 11,
            fontWeight: 800,
            border: "2px solid var(--surface)",
          }}
        >
          {uploading ? "…" : "+"}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = "";
        }}
      />
      <div style={{ display: "grid", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
        <span>Click photo to upload</span>
        {url && (
          <button
            type="button"
            onClick={() => onChange(null)}
            style={{ background: "transparent", border: 0, color: "var(--danger-text)", fontSize: 11, cursor: "pointer", padding: 0, textAlign: "left", fontFamily: "inherit" }}
          >
            Remove photo
          </button>
        )}
        {err && <span style={{ color: "var(--danger-text)" }}>{err}</span>}
      </div>
    </div>
  );
}
