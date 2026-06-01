'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Users, Plus, Edit3, Trash2, Loader2, ChevronDown, ChevronRight,
  Mail, Send, Crown,
} from 'lucide-react';
import type { SopRole, SopTeamMember } from '@/lib/sop/types';
import {
  RoleFormModal, TeamMemberAddModal, InviteLinkModal, ConfirmDeleteModal,
} from '@/components/sops/AdminModals';

/**
 * Team & Roles view — Phase 4 admin surface.
 *
 * CEO-only screen for defining roles, assigning bootcamps + visible
 * departments + offers, and inviting team members. The current auth
 * model (single shared password) means every operator who can reach
 * /sops?tab=team is implicitly the CEO; once real per-user auth lands
 * we'll gate this on user_type='ceo' check.
 */
export function TeamRolesView() {
  const [loading, setLoading]         = useState(true);
  const [roles, setRoles]             = useState<SopRole[]>([]);
  const [members, setMembers]         = useState<SopTeamMember[]>([]);

  const [expandedRole, setExpandedRole] = useState<string | null>(null);

  /* Modal state */
  const [roleModalOpen, setRoleModalOpen]     = useState(false);
  const [editingRole, setEditingRole]         = useState<SopRole | null>(null);
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [memberPresetRole, setMemberPresetRole] = useState<string | null>(null);
  const [inviteRole, setInviteRole]           = useState<SopRole | null>(null);
  const [deleteRole, setDeleteRole]           = useState<SopRole | null>(null);
  const [deleteMember, setDeleteMember]       = useState<SopTeamMember | null>(null);
  const [deleteBusy, setDeleteBusy]           = useState(false);

  const refetch = async () => {
    setLoading(true);
    const r = await fetch('/api/sops/data', { cache: 'no-store' });
    if (r.ok) {
      const d = await r.json();
      setRoles(d.roles ?? []);
      setMembers(d.teamMembers ?? []);
    }
    setLoading(false);
  };

  useEffect(() => { refetch(); }, []);

  const membersByRole = useMemo(() => {
    const map = new Map<string, SopTeamMember[]>();
    for (const m of members) {
      if (!m.role_id) continue;
      const list = map.get(m.role_id) ?? [];
      list.push(m);
      map.set(m.role_id, list);
    }
    return map;
  }, [members]);

  const ceo = members.find((m) => m.user_type === 'ceo') ?? null;
  const totalMembers = members.length;
  const totalRoles   = roles.length;

  const confirmDeleteRole = async () => {
    if (!deleteRole) return;
    setDeleteBusy(true);
    await fetch(`/api/sops/roles/${deleteRole.id}`, { method: 'DELETE' });
    setDeleteBusy(false);
    setDeleteRole(null);
    refetch();
  };
  const confirmDeleteMember = async () => {
    if (!deleteMember) return;
    setDeleteBusy(true);
    await fetch(`/api/sops/team-members/${deleteMember.id}`, { method: 'DELETE' });
    setDeleteBusy(false);
    setDeleteMember(null);
    refetch();
  };

  return (
    <div className="px-6 py-6 max-w-[1700px] mx-auto">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Users size={24} className="text-indigo-400" />
            Team & Roles
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            {totalRoles} role{totalRoles === 1 ? '' : 's'} · {totalMembers} member{totalMembers === 1 ? '' : 's'}{ceo ? ` (incl. ${ceo.name})` : ''}
          </p>
        </div>
        <button
          onClick={() => { setEditingRole(null); setRoleModalOpen(true); }}
          className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium px-4 py-2 rounded-lg"
        >
          <Plus size={14} /> Add Role
        </button>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        <Stat label="Total Members" value={String(totalMembers)} />
        <Stat label="Active Roles"  value={String(totalRoles)} />
        <Stat label="CEO"           value={ceo ? `1 — ${ceo.name.split(' ')[0]}` : '—'} />
      </div>

      {loading && (
        <div className="text-sm text-gray-500 flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      )}

      {/* Role cards */}
      <div className="space-y-2">
        {roles.map((role) => {
          const roleMembers = membersByRole.get(role.id) ?? [];
          const expanded = expandedRole === role.id;
          return (
            <div key={role.id} className="bg-gray-900/40 border border-gray-800 rounded-xl">
              <div className="flex items-center justify-between px-4 py-3 gap-3">
                <button
                  onClick={() => setExpandedRole(expanded ? null : role.id)}
                  className="flex items-center gap-3 flex-1 min-w-0 text-left"
                >
                  <div
                    className="size-9 rounded-lg flex items-center justify-center text-lg flex-shrink-0"
                    style={{ backgroundColor: `${role.color}25`, border: `1px solid ${role.color}55` }}
                  >
                    {role.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white truncate">{role.name}</div>
                    <div className="text-[11px] text-gray-500 truncate">
                      {role.bootcamp_name ?? 'No bootcamp'} · {role.visible_departments.join(', ') || 'no SOPs visible'}
                    </div>
                  </div>
                  <span className="text-[11px] text-gray-500 flex-shrink-0">
                    {roleMembers.length} member{roleMembers.length === 1 ? '' : 's'}
                  </span>
                </button>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    onClick={() => setInviteRole(role)}
                    className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 px-2 py-1.5 rounded hover:bg-indigo-500/10"
                    title="Copy invite link"
                  >
                    <Send size={11} /> Invite
                  </button>
                  <button
                    onClick={() => { setEditingRole(role); setRoleModalOpen(true); }}
                    className="p-1.5 rounded text-gray-500 hover:text-blue-300 hover:bg-gray-800"
                    title="Edit role"
                  >
                    <Edit3 size={12} />
                  </button>
                  <button
                    onClick={() => setDeleteRole(role)}
                    className="p-1.5 rounded text-gray-500 hover:text-rose-400 hover:bg-gray-800"
                    title="Delete role"
                  >
                    <Trash2 size={12} />
                  </button>
                  <button onClick={() => setExpandedRole(expanded ? null : role.id)} className="p-1.5 text-gray-500">
                    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                </div>
              </div>

              {expanded && (
                <div className="border-t border-gray-800 px-4 py-3 space-y-3">
                  <div className="grid grid-cols-3 gap-3">
                    <ConfigCell label="Bootcamp"   value={role.bootcamp_name ?? '—'} />
                    <ConfigCell label="Visible Departments" value={role.visible_departments.length > 0 ? role.visible_departments.join(', ') : '—'} />
                    <ConfigCell label="Offer Access" value={role.offers.join(', ')} />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <div className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">
                        Members ({roleMembers.length})
                      </div>
                      <button
                        onClick={() => { setMemberPresetRole(role.id); setMemberModalOpen(true); }}
                        className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1"
                      >
                        <Plus size={11} /> Add member
                      </button>
                    </div>
                    {roleMembers.length === 0 ? (
                      <div className="text-xs text-gray-500 bg-gray-950/40 border border-gray-800 rounded px-3 py-3 text-center">
                        No members yet. Use Invite or Add member to bring someone in.
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {roleMembers.map((m) => (
                          <div key={m.id} className="group flex items-center justify-between px-3 py-2 rounded border border-gray-800 bg-gray-950/40 hover:border-gray-700">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-base">{m.avatar ?? '👤'}</span>
                              <div className="min-w-0">
                                <div className="text-sm text-white truncate">{m.name}</div>
                                <div className="text-[11px] text-gray-500 inline-flex items-center gap-1">
                                  <Mail size={10} /> {m.email}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <span className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                                m.status === 'active'    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' :
                                m.status === 'pending'   ? 'border-amber-500/40   bg-amber-500/10   text-amber-300' :
                                                            'border-gray-500/40   bg-gray-500/10    text-gray-300'
                              }`}>
                                {m.status}
                              </span>
                              <button
                                onClick={() => setDeleteMember(m)}
                                className="opacity-0 group-hover:opacity-100 p-1 rounded text-gray-500 hover:text-rose-400 hover:bg-gray-800 transition-opacity"
                                title="Remove member"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* CEO row at the bottom (no role assigned, but it's a real member) */}
        {ceo && (
          <div className="bg-amber-500/5 border border-amber-500/30 rounded-xl px-4 py-3 flex items-center gap-3">
            <div className="size-9 rounded-lg flex items-center justify-center text-lg bg-amber-500/15 border border-amber-500/40 flex-shrink-0">
              {ceo.avatar ?? '👑'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                {ceo.name}
                <Crown size={12} className="text-amber-400" />
              </div>
              <div className="text-[11px] text-gray-500 inline-flex items-center gap-1">
                <Mail size={10} /> {ceo.email} · CEO view (sees everything)
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <RoleFormModal
        open={roleModalOpen}
        onClose={() => setRoleModalOpen(false)}
        onSaved={refetch}
        editing={editingRole}
      />
      <TeamMemberAddModal
        open={memberModalOpen}
        onClose={() => setMemberModalOpen(false)}
        onSaved={refetch}
        roles={roles}
        presetRoleId={memberPresetRole}
      />
      <InviteLinkModal
        open={!!inviteRole}
        onClose={() => setInviteRole(null)}
        role={inviteRole}
      />
      <ConfirmDeleteModal
        open={!!deleteRole}
        onClose={() => setDeleteRole(null)}
        onConfirm={confirmDeleteRole}
        busy={deleteBusy}
        title="Delete Role"
        message={`Delete "${deleteRole?.name}"? Members assigned to this role will keep their accounts but lose role-based access.`}
      />
      <ConfirmDeleteModal
        open={!!deleteMember}
        onClose={() => setDeleteMember(null)}
        onConfirm={confirmDeleteMember}
        busy={deleteBusy}
        title="Remove Team Member"
        message={`Remove ${deleteMember?.name} from the team?`}
      />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-4">
      <div className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">{label}</div>
      <div className="mt-1 text-xl font-bold text-white">{value || '—'}</div>
    </div>
  );
}

function ConfigCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-gray-950/40 border border-gray-800 rounded-lg px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">{label}</div>
      <div className="text-xs text-gray-200 mt-0.5">{value}</div>
    </div>
  );
}
