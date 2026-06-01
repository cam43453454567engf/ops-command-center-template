'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, BookOpen, Plus, Trash2, Save, X, Edit3, Loader2,
  Upload, CheckCircle2, AlertCircle, FileText,
} from 'lucide-react';
import type { KBEntry, KBEntryType } from '@/lib/ad-factory/types';
import { useMarketingToken } from '@/hooks/useMarketingToken';

const TYPES: { value: KBEntryType; label: string }[] = [
  { value: 'skill', label: 'Skill / Framework' },
  { value: 'video_ad_example', label: 'Video Ad Example' },
  { value: 'image_ad_example', label: 'Image Ad Example' },
  { value: 'competitor_breakdown', label: 'Competitor Breakdown' },
  { value: 'custom', label: 'Custom' },
];

const ACCEPTED_TYPES = '.pdf,.txt,.md,.markdown,.csv,.json';

interface UploadingFile {
  name: string;
  size: number;
  status: 'uploading' | 'complete' | 'error';
  error?: string;
}

export default function KnowledgeBasePage() {
  const { apiUrl, pageHref } = useMarketingToken();
  const [rows, setRows] = useState<KBEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: '', content: '', type: 'skill' as KBEntryType });
  const [busy, setBusy] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [uploads, setUploads] = useState<UploadingFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    const res = await fetch(apiUrl('/api/marketing/kb'), { cache: 'no-store' });
    if (res.ok) setRows((await res.json()).rows ?? []);
    setLoading(false);
  }, [apiUrl]);

  useEffect(() => { refetch(); }, [refetch]);

  const seed = async () => {
    setBusy(true);
    await fetch(apiUrl('/api/marketing/kb/seed'), { method: 'POST' });
    await refetch();
    setBusy(false);
  };

  const save = async () => {
    if (!draft.title.trim() || !draft.content.trim()) return;
    setBusy(true);
    if (editing) {
      await fetch(apiUrl(`/api/marketing/kb/${editing}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
    } else {
      await fetch(apiUrl('/api/marketing/kb'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
    }
    setBusy(false);
    setAdding(false);
    setEditing(null);
    setDraft({ title: '', content: '', type: 'skill' });
    refetch();
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this entry?')) return;
    await fetch(apiUrl(`/api/marketing/kb/${id}`), { method: 'DELETE' });
    refetch();
  };

  const startEdit = (e: KBEntry) => {
    setAdding(false);
    setEditing(e.id);
    setDraft({ title: e.title, content: e.content, type: e.type });
  };

  /* ── File-drop ingestion ─────────────────────────────────────────── */
  const uploadFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    // Track all files in `uploading` state up front
    const newRows: UploadingFile[] = files.map((f) => ({
      name: f.name, size: f.size, status: 'uploading',
    }));
    setUploads((prev) => [...prev, ...newRows]);

    const form = new FormData();
    for (const f of files) form.append('files', f);

    try {
      const res = await fetch(apiUrl('/api/marketing/kb/upload'), {
        method: 'POST',
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      const results: { name: string; ok: boolean; error?: string }[] = data.results ?? [];
      // Mark each upload row by name
      setUploads((prev) =>
        prev.map((u) => {
          const r = results.find((x) => x.name === u.name);
          if (!r) return u;
          return { ...u, status: r.ok ? 'complete' : 'error', error: r.error };
        }),
      );
      await refetch();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'upload_failed';
      setUploads((prev) =>
        prev.map((u) => newRows.some((n) => n.name === u.name) ? { ...u, status: 'error', error: msg } : u),
      );
    }
  }, [apiUrl, refetch]);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files.length > 0) void uploadFiles(e.dataTransfer.files);
  }, [uploadFiles]);

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const clearFinishedUploads = () =>
    setUploads((prev) => prev.filter((u) => u.status === 'uploading'));

  const activeUploads = uploads.filter((u) => u.status === 'uploading').length;
  const finishedUploads = uploads.filter((u) => u.status !== 'uploading').length;

  return (
    <div className="px-6 py-6 max-w-5xl mx-auto">
      <Link href={pageHref('/marketing')} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1 mb-3">
        <ArrowLeft size={12} /> Asset Factory
      </Link>
      <div className="flex items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <BookOpen size={22} className="text-blue-400" /> Knowledge Base
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            Frameworks, hook banks, examples — feeds every AI prompt verbatim.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {rows.length === 0 && !loading && (
            <button
              onClick={seed}
              disabled={busy}
              className="bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white text-sm font-medium px-4 py-2 rounded-lg"
            >
              {busy ? 'Seeding…' : 'Seed default 19 entries'}
            </button>
          )}
          <button
            onClick={() => { setAdding(true); setEditing(null); setDraft({ title: '', content: '', type: 'skill' }); }}
            className="inline-flex items-center gap-2 bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-sm font-medium px-4 py-2 rounded-lg"
          >
            <Plus size={14} /> Add entry
          </button>
        </div>
      </div>

      {/* File-drop zone */}
      <div
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onClick={() => fileInputRef.current?.click()}
        className={`mb-4 border-2 border-dashed rounded-xl py-8 text-center cursor-pointer transition-all ${
          isDragging
            ? 'border-fuchsia-500 bg-fuchsia-500/5 scale-[1.005]'
            : 'border-gray-700 hover:border-fuchsia-500/40 hover:bg-fuchsia-500/[0.02]'
        }`}
      >
        <Upload size={28} className={`mx-auto mb-2 ${isDragging ? 'text-fuchsia-400' : 'text-gray-500'}`} />
        <p className="text-sm font-medium text-gray-200">Drop files here to train the AI</p>
        <p className="text-xs text-gray-500 mt-1">
          PDFs, text files, markdown, CSV — extracted and added to the knowledge base automatically.
        </p>
        <p className="text-[10px] text-gray-600 mt-2">
          Supported: PDF, TXT, MD, CSV, JSON · DOCX requires manual paste.
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_TYPES}
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void uploadFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {/* Active / completed uploads list */}
      {uploads.length > 0 && (
        <div className="mb-6 bg-gray-900/40 border border-gray-800 rounded-xl p-3 space-y-1.5">
          <div className="flex items-center justify-between mb-1">
            <div className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">
              Uploads {activeUploads > 0 ? `· ${activeUploads} in progress` : ''}
            </div>
            {finishedUploads > 0 && (
              <button onClick={clearFinishedUploads} className="text-[11px] text-gray-500 hover:text-white">
                Clear finished
              </button>
            )}
          </div>
          {uploads.map((u, i) => (
            <div key={`${u.name}-${i}`} className="flex items-center gap-2 text-sm">
              {u.status === 'uploading' && <Loader2 size={12} className="animate-spin text-fuchsia-400 flex-shrink-0" />}
              {u.status === 'complete' && <CheckCircle2 size={12} className="text-emerald-400 flex-shrink-0" />}
              {u.status === 'error' && <AlertCircle size={12} className="text-red-400 flex-shrink-0" />}
              <FileText size={12} className="text-gray-500 flex-shrink-0" />
              <span className="text-gray-200 truncate">{u.name}</span>
              <span className="text-[11px] text-gray-500 flex-shrink-0">{prettyBytes(u.size)}</span>
              {u.status === 'error' && u.error && (
                <span className="text-[11px] text-red-300 truncate" title={u.error}>· {prettyError(u.error)}</span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Add/edit drawer */}
      {(adding || editing) && (
        <div className="bg-gray-900/60 border border-gray-700 rounded-xl p-4 mb-4 space-y-3">
          <input
            type="text"
            placeholder="Title"
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-fuchsia-500"
          />
          <select
            value={draft.type}
            onChange={(e) => setDraft({ ...draft, type: e.target.value as KBEntryType })}
            className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-fuchsia-500"
          >
            {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <textarea
            placeholder="Content (markdown OK — fed straight into the AI prompt)"
            value={draft.content}
            rows={10}
            onChange={(e) => setDraft({ ...draft, content: e.target.value })}
            className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-fuchsia-500 font-mono"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => { setAdding(false); setEditing(null); }} className="text-gray-400 hover:text-white text-sm px-4 py-2">
              <X size={14} className="inline mr-1" /> Cancel
            </button>
            <button
              onClick={save}
              disabled={busy || !draft.title.trim() || !draft.content.trim()}
              className="inline-flex items-center gap-2 bg-fuchsia-600 hover:bg-fuchsia-500 disabled:bg-gray-700 text-white text-sm font-semibold px-4 py-2 rounded-lg"
            >
              <Save size={14} /> {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      )}

      {loading && <div className="text-sm text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</div>}

      <div className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold mb-2">
        {rows.length} knowledge base item{rows.length === 1 ? '' : 's'}
      </div>

      <div className="space-y-2">
        {rows.map((e) => (
          <div key={e.id} className="bg-gray-900/40 border border-gray-800 rounded-lg p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-white">{e.title}</span>
                  <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-blue-500/40 bg-blue-500/15 text-blue-300">
                    {e.type}
                  </span>
                  <span className="text-[10px] text-gray-500">
                    {wordCount(e.content)} words
                  </span>
                </div>
                <div className="mt-2 text-xs text-gray-400 line-clamp-3 whitespace-pre-wrap">{e.content}</div>
              </div>
              <div className="flex flex-col gap-1">
                <button onClick={() => startEdit(e)} className="text-gray-500 hover:text-blue-300 p-1" title="Edit"><Edit3 size={14} /></button>
                <button onClick={() => remove(e.id)} className="text-gray-500 hover:text-rose-400 p-1" title="Delete"><Trash2 size={14} /></button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function prettyBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function prettyError(code: string): string {
  if (code === 'docx_not_supported_paste_manually') return 'DOCX not supported — copy text manually';
  if (code === 'pdf_unreadable_or_image_only')      return 'PDF unreadable (image-only?)';
  if (code === 'empty_or_unreadable')               return 'Empty / unreadable';
  if (code === 'ANTHROPIC_API_KEY_not_set_for_pdf_extraction') return 'PDF extraction needs ANTHROPIC_API_KEY';
  return code;
}

function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}
