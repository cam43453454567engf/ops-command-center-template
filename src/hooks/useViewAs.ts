'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SopRole, SopTeamMember } from '@/lib/sop/types';

const STORAGE_KEY = 'sop:view-as-member-id';

/**
 * Role-switcher hook. The dashboard uses a single shared password
 * (no real per-user auth yet — see sop_library_spec.md decision log).
 * Pat flips between viewing the SOP Library "as the CEO" vs "as a
 * Media Buyer" etc. via this hook. Selection persists in localStorage.
 *
 * Default view = the CEO row (user_type='ceo'). When set, the hook
 * returns the active team_member + their role + a convenience
 * `isCeo` flag for gating CEO-only UI.
 *
 * Real per-user auth replaces this hook later — the API is stable
 * (returns the active member + role) so consumers don't change.
 */
export function useViewAs(teamMembers: SopTeamMember[], roles: SopRole[]) {
  const [memberId, setMemberId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) setMemberId(stored);
    } catch { /* noop */ }
    setHydrated(true);
  }, []);

  // Default to the CEO row if nothing's stored AND we have data
  useEffect(() => {
    if (!hydrated || memberId) return;
    const ceo = teamMembers.find((m) => m.user_type === 'ceo');
    if (ceo) setMemberId(ceo.id);
  }, [hydrated, memberId, teamMembers]);

  const setActive = useCallback((id: string) => {
    setMemberId(id);
    try { window.localStorage.setItem(STORAGE_KEY, id); } catch { /* noop */ }
  }, []);

  const activeMember = teamMembers.find((m) => m.id === memberId) ?? null;
  const activeRole   = activeMember?.role_id
    ? roles.find((r) => r.id === activeMember.role_id) ?? null
    : null;
  const isCeo = activeMember?.user_type === 'ceo';

  return { activeMember, activeRole, isCeo, setActive, hydrated };
}
