'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown, ChevronRight, Lock, Check, Circle, Play, FileText, ExternalLink, Loader2,
} from 'lucide-react';

interface BootcampModule {
  id: string;
  name: string;
  sort_order: number;
  video_url: string | null;
  video_duration: string | null;
  sop_link: string | null;
  is_static: boolean;
  description: string | null;
  completed: boolean;
}

interface BootcampFolder {
  id: string;
  name: string;
  sort_order: number;
  locked: boolean;
  completedCount: number;
  totalCount: number;
  modules: BootcampModule[];
}

interface Bootcamp {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  totalModules: number;
  doneModules: number;
  progressPct: number;
  folders: BootcampFolder[];
}

/**
 * Bootcamp tree for /sops. Shows the active team_member's bootcamps
 * with folder locking + per-module completion checkboxes.
 *
 * Per spec §5: a folder is locked until ALL modules in the previous
 * folder are completed. The locking rule is enforced server-side in
 * /api/sops/bootcamps; we just render the `locked` flag.
 *
 * CEO mode (passed via the active team_member's user_type) unlocks
 * everything — useful for QA + reviewing what a team member sees.
 */
export function BootcampPanel({
  memberId, isCeo,
}: {
  memberId: string | null;
  isCeo: boolean;
}) {
  const [loading, setLoading]   = useState(true);
  const [bootcamps, setBcs]     = useState<Bootcamp[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const refetch = useCallback(async () => {
    if (!memberId) return;
    setLoading(true);
    try {
      const r = await fetch(`/api/sops/bootcamps?member_id=${memberId}${isCeo ? '&ceo=true' : ''}`, { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      setBcs(d.bootcamps ?? []);
      // Auto-expand the first bootcamp on first load (don't override
      // the user's later collapse decisions)
      if (d.bootcamps?.[0] && expanded.size === 0) {
        setExpanded(new Set([d.bootcamps[0].id]));
      }
    } finally {
      setLoading(false);
    }
  }, [memberId, isCeo, expanded.size]);

  useEffect(() => { refetch(); }, [refetch]);

  const toggleBootcamp = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleModule = useCallback(async (moduleId: string, completed: boolean) => {
    if (!memberId) return;
    // Optimistic UI flip
    setBcs((prev) =>
      prev.map((bc) => ({
        ...bc,
        folders: bc.folders.map((f) => ({
          ...f,
          modules: f.modules.map((m) =>
            m.id === moduleId ? { ...m, completed: !completed } : m,
          ),
        })),
      })),
    );
    await fetch('/api/sops/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        team_member_id: memberId,
        module_id:      moduleId,
        completed:      !completed,
      }),
    });
    refetch();
  }, [memberId, refetch]);

  if (!memberId) return null;
  if (loading && bootcamps.length === 0) {
    return (
      <div className="mb-4 text-xs text-gray-500 flex items-center gap-2">
        <Loader2 size={12} className="animate-spin" /> Loading bootcamps…
      </div>
    );
  }
  if (bootcamps.length === 0) return null;

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">
          {isCeo ? 'All Bootcamps' : 'Your Bootcamps'}
        </h2>
        {isCeo && (
          <span className="text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded">
            CEO mode — folder locking off
          </span>
        )}
      </div>
      <div className="space-y-3">
        {bootcamps.map((bc) => (
          <BootcampCard
            key={bc.id}
            bootcamp={bc}
            expanded={expanded.has(bc.id)}
            onToggle={() => toggleBootcamp(bc.id)}
            onToggleModule={toggleModule}
          />
        ))}
      </div>
    </div>
  );
}

function BootcampCard({
  bootcamp, expanded, onToggle, onToggleModule,
}: {
  bootcamp: Bootcamp;
  expanded: boolean;
  onToggle: () => void;
  onToggleModule: (moduleId: string, currentlyCompleted: boolean) => void;
}) {
  const [openFolders, setOpenFolders] = useState<Set<string>>(() => {
    // Default: open the first unlocked, not-yet-complete folder
    const seed = new Set<string>();
    for (const f of bootcamp.folders) {
      if (!f.locked && f.completedCount < f.totalCount) {
        seed.add(f.id);
        break;
      }
    }
    return seed;
  });

  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-xl overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-800/40 transition-colors"
      >
        <div
          className="size-9 rounded-lg flex items-center justify-center text-lg flex-shrink-0"
          style={{ backgroundColor: `${bootcamp.color}25`, border: `1px solid ${bootcamp.color}55` }}
        >
          {bootcamp.icon}
        </div>
        <div className="min-w-0 flex-1 text-left">
          <div className="text-sm font-semibold text-white truncate">{bootcamp.name}</div>
          <div className="text-[11px] text-gray-500">
            {bootcamp.doneModules} of {bootcamp.totalModules} modules · {bootcamp.progressPct}% complete
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {/* Mini progress bar */}
          <div className="w-24 h-1.5 bg-gray-800 rounded-full overflow-hidden">
            <div
              className="h-full transition-all"
              style={{
                width: `${bootcamp.progressPct}%`,
                backgroundColor: bootcamp.progressPct === 100 ? '#22c55e' : bootcamp.color,
              }}
            />
          </div>
          {expanded ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-gray-800 p-3 space-y-2">
          {bootcamp.folders.map((folder) => {
            const isOpen = openFolders.has(folder.id);
            const allDone = folder.completedCount === folder.totalCount && folder.totalCount > 0;
            return (
              <div key={folder.id} className={`bg-gray-950/40 border rounded-lg ${folder.locked ? 'border-gray-800/60 opacity-60' : 'border-gray-800'}`}>
                <button
                  onClick={() => {
                    if (folder.locked) return;
                    setOpenFolders((prev) => {
                      const n = new Set(prev);
                      if (n.has(folder.id)) n.delete(folder.id);
                      else n.add(folder.id);
                      return n;
                    });
                  }}
                  disabled={folder.locked}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-left ${folder.locked ? 'cursor-not-allowed' : 'hover:bg-gray-800/40'}`}
                >
                  <div className="size-5 rounded flex items-center justify-center flex-shrink-0">
                    {folder.locked
                      ? <Lock size={11} className="text-gray-600" />
                      : allDone
                        ? <Check size={12} className="text-emerald-400" />
                        : <Circle size={11} className="text-gray-600" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-white truncate">{folder.name}</div>
                    <div className="text-[11px] text-gray-500">
                      {folder.completedCount}/{folder.totalCount} modules
                      {folder.locked && ' · locked until previous folder is complete'}
                    </div>
                  </div>
                  {/* Bar */}
                  <div className="w-16 h-1 bg-gray-800 rounded-full overflow-hidden flex-shrink-0">
                    <div
                      className="h-full bg-emerald-500/70"
                      style={{ width: folder.totalCount > 0 ? `${(folder.completedCount / folder.totalCount) * 100}%` : '0%' }}
                    />
                  </div>
                  {!folder.locked && (
                    isOpen ? <ChevronDown size={12} className="text-gray-500 flex-shrink-0" /> : <ChevronRight size={12} className="text-gray-500 flex-shrink-0" />
                  )}
                </button>
                {isOpen && !folder.locked && (
                  <div className="border-t border-gray-800/60 p-1">
                    {folder.modules.map((m) => (
                      <ModuleRow key={m.id} module={m} onToggle={() => onToggleModule(m.id, m.completed)} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ModuleRow({
  module: m, onToggle,
}: {
  module: BootcampModule;
  onToggle: () => void;
}) {
  return (
    <div className={`flex items-center gap-2 px-2 py-1.5 rounded hover:bg-gray-800/30 group ${m.completed ? 'opacity-60' : ''}`}>
      <button
        onClick={onToggle}
        className={`size-5 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${
          m.completed
            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
            : 'border-gray-700 hover:border-emerald-500/60'
        }`}
        title={m.completed ? 'Mark incomplete' : 'Mark complete'}
      >
        {m.completed && <Check size={11} />}
      </button>
      <div className={`min-w-0 flex-1 text-sm ${m.completed ? 'line-through text-gray-500' : 'text-gray-200'}`}>
        {m.name}
      </div>
      <div className="flex items-center gap-1.5 flex-shrink-0">
        {m.video_duration && (
          <span className="text-[10px] text-gray-500 inline-flex items-center gap-0.5">
            <Play size={9} /> {m.video_duration}
          </span>
        )}
        {m.video_url && (
          <a href={m.video_url} target="_blank" rel="noopener noreferrer"
             className="text-[11px] text-purple-300 hover:text-purple-200 inline-flex items-center gap-0.5">
            <Play size={11} /> <ExternalLink size={9} />
          </a>
        )}
        {m.sop_link && (
          <a href={m.sop_link} target="_blank" rel="noopener noreferrer"
             className="text-[11px] text-blue-300 hover:text-blue-200 inline-flex items-center gap-0.5">
            <FileText size={11} /> <ExternalLink size={9} />
          </a>
        )}
        {m.is_static && (
          <span className="text-[9px] uppercase tracking-wider px-1 py-0.5 rounded bg-gray-800 text-gray-500" title="Use Mine — static content">
            ref
          </span>
        )}
      </div>
    </div>
  );
}
