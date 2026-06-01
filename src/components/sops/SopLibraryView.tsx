'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen, Search, ExternalLink, ChevronDown, ChevronRight, Crown,
  Loader2, Lock, FileText, Video as VideoIcon, Filter, Plus, Edit3, Trash2, Upload,
} from 'lucide-react';
import type {
  SopRole, SopTeamMember, SopOngoing, SopCeoVault, Department,
} from '@/lib/sop/types';
import { useViewAs } from '@/hooks/useViewAs';
import {
  SopFormModal, CsvImportModal, VaultFormModal, ConfirmDeleteModal,
} from '@/components/sops/AdminModals';
import { BootcampPanel } from '@/components/sops/BootcampPanel';
import { AISearchResults } from '@/components/sops/AISearchResults';

const DEPARTMENT_TABS: { value: Department | 'all'; label: string; ceoOnly?: boolean }[] = [
  { value: 'all',        label: 'All SOPs' },
  { value: 'ceo',        label: 'CEO',         ceoOnly: true },
  { value: 'ops',        label: 'Ops' },
  { value: 'creative',   label: 'Creative' },
  { value: 'sales',      label: 'Sales' },
  { value: 'client',     label: 'Client' },
  { value: 'marketing',  label: 'Marketing' },
];

export function SopLibraryView() {
  const [loading, setLoading]           = useState(true);
  const [roles, setRoles]               = useState<SopRole[]>([]);
  const [teamMembers, setTeamMembers]   = useState<SopTeamMember[]>([]);
  const [ongoingSops, setOngoingSops]   = useState<SopOngoing[]>([]);
  const [ceoVault, setCeoVault]         = useState<SopCeoVault[]>([]);

  // First load — fetch without ceo data; once we know we're CEO, refetch with it
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const r1 = await fetch('/api/sops/data', { cache: 'no-store' });
      if (!r1.ok) { setLoading(false); return; }
      const d = await r1.json();
      if (cancelled) return;
      setRoles(d.roles ?? []);
      setTeamMembers(d.teamMembers ?? []);
      setOngoingSops(d.ongoingSops ?? []);

      // Now check if active view is CEO; if so refetch including the vault
      const active = (d.teamMembers as SopTeamMember[]).find((m) => {
        try { return m.id === window.localStorage.getItem('sop:view-as-member-id'); }
        catch { return false; }
      }) ?? (d.teamMembers as SopTeamMember[]).find((m) => m.user_type === 'ceo');

      if (active?.user_type === 'ceo') {
        const r2 = await fetch('/api/sops/data?include_ceo=true', { cache: 'no-store' });
        if (r2.ok && !cancelled) {
          const d2 = await r2.json();
          setCeoVault(d2.ceoVault ?? []);
        }
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  const { activeMember, activeRole, isCeo, setActive, hydrated } =
    useViewAs(teamMembers, roles);

  /* ── Admin modal state (CEO only) ───────────────────────────────── */
  const [sopModalOpen,    setSopModalOpen]    = useState(false);
  const [csvModalOpen,    setCsvModalOpen]    = useState(false);
  const [vaultModalOpen,  setVaultModalOpen]  = useState(false);
  const [editingSop,      setEditingSop]      = useState<SopOngoing | null>(null);
  const [editingVault,    setEditingVault]    = useState<SopCeoVault | null>(null);
  const [deleteSop,       setDeleteSop]       = useState<SopOngoing | null>(null);
  const [deleteVault,     setDeleteVault]     = useState<SopCeoVault | null>(null);
  const [deleteBusy,      setDeleteBusy]      = useState(false);
  const [importToast,     setImportToast]     = useState<string | null>(null);

  /** Refetch directory + vault after a write. */
  const refetch = async () => {
    const r = await fetch('/api/sops/data?include_ceo=' + (isCeo ? 'true' : 'false'), { cache: 'no-store' });
    if (!r.ok) return;
    const d = await r.json();
    setOngoingSops(d.ongoingSops ?? []);
    if (isCeo) setCeoVault(d.ceoVault ?? []);
  };

  const confirmDeleteSop = async () => {
    if (!deleteSop) return;
    setDeleteBusy(true);
    await fetch(`/api/sops/ongoing/${deleteSop.id}`, { method: 'DELETE' });
    setDeleteBusy(false);
    setDeleteSop(null);
    refetch();
  };
  const confirmDeleteVault = async () => {
    if (!deleteVault) return;
    setDeleteBusy(true);
    await fetch(`/api/sops/ceo-vault/${deleteVault.id}`, { method: 'DELETE' });
    setDeleteBusy(false);
    setDeleteVault(null);
    refetch();
  };

  // When the user switches role, refetch ceo vault on demand
  useEffect(() => {
    if (!hydrated || ceoVault.length > 0 || !isCeo) return;
    (async () => {
      const r = await fetch('/api/sops/data?include_ceo=true', { cache: 'no-store' });
      if (r.ok) setCeoVault((await r.json()).ceoVault ?? []);
    })();
  }, [isCeo, hydrated, ceoVault.length]);

  // Per-role filter for the directory rows. CEO sees everything.
  const visibleSops = useMemo(() => {
    if (isCeo) return ongoingSops;
    if (!activeRole) return [];
    const visibleDepts = new Set(activeRole.visible_departments);
    const offerSet = new Set(activeRole.offers);
    return ongoingSops.filter((s) =>
      s.department !== 'ceo'
      && visibleDepts.has(s.department)
      && (s.offer === 'all' || offerSet.has(s.offer)),
    );
  }, [ongoingSops, isCeo, activeRole]);

  const [activeTab, setActiveTab] = useState<Department | 'all'>('all');
  const [filterText, setFilterText] = useState('');
  const [sortKey, setSortKey] = useState<'position' | 'name' | 'software' | 'department'>('department');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const tabsForView = DEPARTMENT_TABS.filter((t) => !t.ceoOnly || isCeo);

  const filteredSops = useMemo(() => {
    let rows = visibleSops;
    if (activeTab !== 'all') rows = rows.filter((s) => s.department === activeTab);
    if (filterText.trim()) {
      const q = filterText.toLowerCase();
      rows = rows.filter((s) =>
        s.name.toLowerCase().includes(q)
        || (s.position ?? '').toLowerCase().includes(q)
        || (s.software ?? '').toLowerCase().includes(q),
      );
    }
    const key = sortKey;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const av = (a[key] ?? '').toString().toLowerCase();
      const bv = (b[key] ?? '').toString().toLowerCase();
      return av.localeCompare(bv) * dir;
    });
  }, [visibleSops, activeTab, filterText, sortKey, sortDir]);

  const toggleSort = (key: typeof sortKey) => {
    if (sortKey === key) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  };

  return (
    <div className="px-6 py-6 max-w-[1700px] mx-auto">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <BookOpen size={24} className="text-blue-400" />
            SOP Library
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            {isCeo
              ? 'All team SOPs, training, and your CEO Vault.'
              : activeRole
                ? `Your training and reference SOPs (${activeRole.name}).`
                : 'Pick a role to view their SOP set.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isCeo && (
            <>
              <button
                onClick={() => setCsvModalOpen(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-300 hover:text-white bg-gray-900/60 hover:bg-gray-800 border border-gray-700 hover:border-blue-500/40 px-3 py-2 rounded-lg"
                title="Bulk-import SOPs from a CSV (paste from Google Sheets)"
              >
                <Upload size={12} /> Import CSV
              </button>
              <button
                onClick={() => { setEditingSop(null); setSopModalOpen(true); }}
                className="inline-flex items-center gap-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white px-3 py-2 rounded-lg"
              >
                <Plus size={12} /> Add SOP
              </button>
            </>
          )}
          <RoleSwitcher
            activeMember={activeMember}
            activeRole={activeRole}
            teamMembers={teamMembers}
            roles={roles}
            onSelect={setActive}
          />
        </div>
      </div>

      {/* Import toast — appears briefly after a CSV import */}
      {importToast && (
        <div className="mb-3 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded px-3 py-2 flex items-center justify-between">
          <span>{importToast}</span>
          <button onClick={() => setImportToast(null)} className="text-gray-500 hover:text-white">×</button>
        </div>
      )}

      {/* Search bar — drives BOTH the directory table filter AND the AI
          semantic search panel below. Type 3+ chars to trigger AI search. */}
      <div className="mb-4">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            placeholder="Ask anything — &quot;how do I onboard a client&quot;, &quot;quoting SOP&quot;, &quot;ad creative process&quot;…"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="w-full bg-gray-900/40 border border-gray-800 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-gray-500 outline-none focus:border-fuchsia-500"
          />
        </div>
        <AISearchResults query={filterText} includeVault={isCeo} />
      </div>

      {/* CEO Vault — only when active view is CEO */}
      {isCeo && (
        <CeoVaultPanel
          entries={ceoVault}
          adminMode
          onAdd={() => { setEditingVault(null); setVaultModalOpen(true); }}
          onEdit={(v) => { setEditingVault(v); setVaultModalOpen(true); }}
          onDelete={(v) => setDeleteVault(v)}
        />
      )}

      {/* Bootcamps — Phase 5: shown for the active team_member with
          folder-locking enforced server-side. CEO mode unlocks all. */}
      <BootcampPanel memberId={activeMember?.id ?? null} isCeo={isCeo} />

      {/* SOP Directory */}
      <div className="bg-gray-900/40 border border-gray-800 rounded-xl">
        <div className="px-4 py-3 border-b border-gray-800 flex items-center gap-2 flex-wrap">
          {tabsForView.map((t) => {
            const count = t.value === 'all'
              ? visibleSops.length
              : visibleSops.filter((s) => s.department === t.value).length;
            const active = activeTab === t.value;
            return (
              <button
                key={t.value}
                onClick={() => setActiveTab(t.value)}
                className={`text-xs font-medium px-2.5 py-1.5 rounded-md transition-colors ${
                  active
                    ? 'bg-blue-500/15 text-blue-300 ring-1 ring-blue-500/30'
                    : 'text-gray-400 hover:text-white hover:bg-gray-800/40'
                }`}
              >
                {t.label} <span className="text-gray-500">({count})</span>
              </button>
            );
          })}
          <div className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-gray-500">
            <Filter size={11} /> {filteredSops.length} SOP{filteredSops.length === 1 ? '' : 's'}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-800">
                <th className="text-left px-4 py-2 font-semibold cursor-pointer hover:text-white" onClick={() => toggleSort('position')}>
                  Position {sortKey === 'position' && (sortDir === 'asc' ? '↑' : '↓')}
                </th>
                <th className="text-left px-4 py-2 font-semibold cursor-pointer hover:text-white" onClick={() => toggleSort('name')}>
                  SOP Name {sortKey === 'name' && (sortDir === 'asc' ? '↑' : '↓')}
                </th>
                <th className="text-left px-4 py-2 font-semibold">Link</th>
                <th className="text-left px-4 py-2 font-semibold cursor-pointer hover:text-white" onClick={() => toggleSort('software')}>
                  Software {sortKey === 'software' && (sortDir === 'asc' ? '↑' : '↓')}
                </th>
                <th className="text-left px-4 py-2 font-semibold cursor-pointer hover:text-white" onClick={() => toggleSort('department')}>
                  Dept {sortKey === 'department' && (sortDir === 'asc' ? '↑' : '↓')}
                </th>
                {isCeo && <th className="px-4 py-2 w-[80px]" />}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-gray-500">
                    <Loader2 size={16} className="animate-spin inline mr-2" /> Loading SOPs…
                  </td>
                </tr>
              )}
              {!loading && filteredSops.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-gray-500">
                    No SOPs match. {!isCeo && activeRole && (
                      <span>Your role ({activeRole.name}) sees: {activeRole.visible_departments.join(', ')}.</span>
                    )}
                  </td>
                </tr>
              )}
              {filteredSops.map((s) => (
                <tr key={s.id} className="group border-b border-gray-800/60 hover:bg-gray-800/30">
                  <td className="px-4 py-2.5 text-gray-300">
                    {s.position ? <PositionChip position={s.position} /> : <span className="text-gray-600">—</span>}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-white">{s.name}</td>
                  <td className="px-4 py-2.5">
                    {s.link ? (
                      <a href={s.link} target="_blank" rel="noopener noreferrer"
                         className="inline-flex items-center gap-1 text-xs text-blue-300 hover:text-blue-200">
                        {s.link_type === 'loom' ? <VideoIcon size={11} /> : <FileText size={11} />}
                        {s.link_type === 'loom' ? 'Loom' : 'Doc'}
                        <ExternalLink size={10} />
                      </a>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-gray-600">
                        <Lock size={10} /> No link yet
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    {s.software ? <SoftwareChip software={s.software} /> : <span className="text-gray-600">—</span>}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-500 uppercase tracking-wider">{s.department}</td>
                  {isCeo && (
                    <td className="px-3 py-2.5 text-right">
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1">
                        <button
                          onClick={() => { setEditingSop(s); setSopModalOpen(true); }}
                          className="p-1 rounded text-gray-500 hover:text-blue-300 hover:bg-gray-800"
                          title="Edit"
                        >
                          <Edit3 size={12} />
                        </button>
                        <button
                          onClick={() => setDeleteSop(s)}
                          className="p-1 rounded text-gray-500 hover:text-rose-400 hover:bg-gray-800"
                          title="Delete"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-4 text-[11px] text-gray-600 text-center">
        Phase 4 of 5 · Bootcamps + AI search land in Phase 5.
      </div>

      {/* Modals — only mounted for CEO */}
      {isCeo && (
        <>
          <SopFormModal
            open={sopModalOpen}
            onClose={() => setSopModalOpen(false)}
            onSaved={refetch}
            editing={editingSop}
          />
          <CsvImportModal
            open={csvModalOpen}
            onClose={() => setCsvModalOpen(false)}
            onImported={(s) => {
              setImportToast(
                `Imported: ${s.inserted} new, ${s.upserted} updated${s.skipped > 0 ? `, ${s.skipped} skipped` : ''}.`
              );
              refetch();
            }}
          />
          <VaultFormModal
            open={vaultModalOpen}
            onClose={() => setVaultModalOpen(false)}
            onSaved={refetch}
            editing={editingVault}
          />
          <ConfirmDeleteModal
            open={!!deleteSop}
            onClose={() => setDeleteSop(null)}
            onConfirm={confirmDeleteSop}
            busy={deleteBusy}
            title="Delete SOP"
            message={`Delete "${deleteSop?.name}"? This can't be undone.`}
          />
          <ConfirmDeleteModal
            open={!!deleteVault}
            onClose={() => setDeleteVault(null)}
            onConfirm={confirmDeleteVault}
            busy={deleteBusy}
            title="Delete Vault Entry"
            message={`Delete "${deleteVault?.name}" from the CEO Vault?`}
          />
        </>
      )}
    </div>
  );
}

/* ── CEO Vault collapsible ──────────────────────────────────────────── */
function CeoVaultPanel({
  entries, adminMode, onAdd, onEdit, onDelete,
}: {
  entries: SopCeoVault[];
  adminMode?: boolean;
  onAdd?: () => void;
  onEdit?: (v: SopCeoVault) => void;
  onDelete?: (v: SopCeoVault) => void;
}) {
  const [open, setOpen] = useState(false);
  const grouped = useMemo(() => {
    const map = new Map<string, SopCeoVault[]>();
    for (const e of entries) {
      const list = map.get(e.category) ?? [];
      list.push(e);
      map.set(e.category, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [entries]);

  return (
    <div className="mb-4 bg-amber-500/5 border border-amber-500/30 rounded-xl">
      <div className="flex items-center justify-between px-4 py-3 hover:bg-amber-500/10 rounded-t-xl">
        <button onClick={() => setOpen(!open)} className="flex items-center gap-2 flex-1 text-left">
          <Crown size={16} className="text-amber-400" />
          <div>
            <div className="text-sm font-semibold text-white">CEO Vault</div>
            <div className="text-[11px] text-gray-500">
              {entries.length} personal SOP{entries.length === 1 ? '' : 's'} — only visible to you
            </div>
          </div>
        </button>
        <div className="flex items-center gap-2">
          {adminMode && onAdd && (
            <button
              onClick={(e) => { e.stopPropagation(); onAdd(); }}
              className="text-[11px] font-medium text-amber-300 hover:text-amber-200 inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-amber-500/15"
            >
              <Plus size={11} /> Add
            </button>
          )}
          <button onClick={() => setOpen(!open)}>
            {open ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
          </button>
        </div>
      </div>
      {open && (
        <div className="border-t border-amber-500/20 p-4 space-y-4">
          {entries.length === 0 && (
            <div className="text-xs text-gray-500 text-center py-3">
              No vault entries yet. Click <span className="text-amber-300">Add</span> to create one.
            </div>
          )}
          {grouped.map(([cat, items]) => (
            <div key={cat}>
              <div className="text-[10px] uppercase tracking-wider text-amber-400 font-semibold mb-2">{cat}</div>
              <div className="space-y-1">
                {items.map((e) => (
                  <div
                    key={e.id}
                    className={`group flex items-center justify-between px-3 py-2 rounded border border-gray-800 ${
                      e.link ? 'hover:bg-gray-800/40 hover:border-amber-500/40' : 'opacity-70'
                    }`}
                  >
                    <a
                      href={e.link ?? '#'}
                      target={e.link ? '_blank' : undefined}
                      rel="noopener noreferrer"
                      onClick={(ev) => { if (!e.link) ev.preventDefault(); }}
                      className="flex items-center gap-2 flex-1 min-w-0"
                    >
                      <span className="text-sm text-gray-200 truncate">{e.name}</span>
                      {e.link ? <ExternalLink size={11} className="text-gray-500 flex-shrink-0" /> : <Lock size={11} className="text-gray-600 flex-shrink-0" />}
                    </a>
                    {adminMode && (
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1 ml-2">
                        <button onClick={() => onEdit?.(e)}     className="p-1 rounded text-gray-500 hover:text-blue-300 hover:bg-gray-800"  title="Edit"><Edit3  size={11} /></button>
                        <button onClick={() => onDelete?.(e)}   className="p-1 rounded text-gray-500 hover:text-rose-400 hover:bg-gray-800" title="Delete"><Trash2 size={11} /></button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Role switcher (top-right) ──────────────────────────────────────── */
function RoleSwitcher({
  activeMember, activeRole, teamMembers, roles, onSelect,
}: {
  activeMember: SopTeamMember | null;
  activeRole: SopRole | null;
  teamMembers: SopTeamMember[];
  roles: SopRole[];
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (teamMembers.length === 0) return null;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-2 bg-gray-900/40 hover:bg-gray-800/60 border border-gray-800 hover:border-blue-500/40 rounded-lg px-3 py-2 text-sm text-white"
      >
        <span className="text-base">{activeMember?.avatar ?? '👤'}</span>
        <div className="text-left">
          <div className="font-medium leading-tight">{activeMember?.name ?? 'Pick role'}</div>
          <div className="text-[10px] text-gray-500 leading-tight">
            {activeMember?.user_type === 'ceo' ? 'CEO view' : (activeRole?.name ?? '—')}
          </div>
        </div>
        <ChevronDown size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-1 z-50 w-64 bg-[#0d0f12] border border-gray-700 rounded-lg shadow-2xl py-1 max-h-[420px] overflow-y-auto">
            <div className="px-3 py-2 text-[10px] uppercase tracking-wider text-gray-500 font-semibold border-b border-gray-800">
              View as…
            </div>
            {teamMembers.map((m) => {
              const role = roles.find((r) => r.id === m.role_id);
              const active = activeMember?.id === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => { onSelect(m.id); setOpen(false); }}
                  className={`w-full text-left px-3 py-2 hover:bg-gray-800/60 flex items-center gap-2 ${
                    active ? 'bg-blue-500/10' : ''
                  }`}
                >
                  <span className="text-base">{m.avatar ?? '👤'}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-white truncate">{m.name}</div>
                    <div className="text-[11px] text-gray-500 truncate">
                      {m.user_type === 'ceo' ? 'CEO' : (role?.name ?? '—')}
                    </div>
                  </div>
                  {m.user_type === 'ceo' && <Crown size={11} className="text-amber-400" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/* ── Chips ─────────────────────────────────────────────────────────── */
function PositionChip({ position }: { position: string }) {
  const TONES: Record<string, string> = {
    'CEO':                      'bg-amber-500/15  text-amber-300  border-amber-500/30',
    'Director of Ops':          'bg-red-500/15    text-red-300    border-red-500/30',
    'Social Media Manager':     'bg-pink-500/15   text-pink-300   border-pink-500/30',
    'Creative Director':        'bg-purple-500/15 text-purple-300 border-purple-500/30',
    'Copywriter':               'bg-violet-500/15 text-violet-300 border-violet-500/30',
    'Media Buyer':              'bg-blue-500/15   text-blue-300   border-blue-500/30',
    'Phone Setter':             'bg-cyan-500/15   text-cyan-300   border-cyan-500/30',
    'Closer':                   'bg-orange-500/15 text-orange-300 border-orange-500/30',
    'IG DM Setter':             'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
    'Client Success Manager':   'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
  };
  const tone = TONES[position] ?? 'bg-gray-500/15 text-gray-300 border-gray-500/30';
  return (
    <span className={`inline-flex items-center text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${tone}`}>
      {position}
    </span>
  );
}

function SoftwareChip({ software }: { software: string }) {
  const TONES: Record<string, string> = {
    'Airtable':       'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
    'Slack':          'bg-purple-500/15 text-purple-300 border-purple-500/30',
    'Telegram':       'bg-blue-500/15   text-blue-300   border-blue-500/30',
    'Google Sheets':  'bg-green-500/15  text-green-300  border-green-500/30',
    'Google Docs':    'bg-blue-500/15   text-blue-300   border-blue-500/30',
    'GHL':            'bg-orange-500/15 text-orange-300 border-orange-500/30',
    'Etsy':           'bg-orange-500/15 text-orange-300 border-orange-500/30',
    'Ingage':         'bg-pink-500/15   text-pink-300   border-pink-500/30',
    'Instagram':      'bg-pink-500/15   text-pink-300   border-pink-500/30',
    'Stripe':         'bg-violet-500/15 text-violet-300 border-violet-500/30',
    'ChatGPT':        'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    'Midjourney':     'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
    'LinkedIn':       'bg-sky-500/15    text-sky-300    border-sky-500/30',
    'Canva':          'bg-cyan-500/15   text-cyan-300   border-cyan-500/30',
    'Loom':           'bg-purple-500/15 text-purple-300 border-purple-500/30',
  };
  const tone = TONES[software] ?? 'bg-gray-500/15 text-gray-300 border-gray-500/30';
  return (
    <span className={`inline-flex items-center text-[10px] px-1.5 py-0.5 rounded border ${tone}`}>
      {software}
    </span>
  );
}
