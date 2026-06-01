// Public hot list landing — one URL, three roles:
//
//   Closer-scope token   → renders the closer's hot list with full UI
//                          (same as /sales/hotlists/[closer])
//   Manager-scope token  → renders the public 4-tab sales-team shell
//                          (Overview / AI ROI Audits / Call Grading /
//                          Call Coaching), mirroring /sales/team but
//                          with admin actions hidden.
//   Invalid / revoked    → friendly "invalid link" landing
//
// The token resolves server-side via /api/hotlist/public (no closer=);
// the response includes a `scope` discriminator we branch on here.
//
// Pat 2026-05-18 — the manager-scope branch used to render an
// outdated "Hot Lists — Sales Manager Overview" of closer cards. Replaced
// with PublicSalesTeamShell so the share link matches the modern
// /sales/team view. Closer-scope branch is untouched.

'use client';

import { useEffect, useState, use } from 'react';
import { Loader2 } from 'lucide-react';
import type { HotListPerson } from '@/lib/hotlist';
import PublicCloserProfile from '@/components/sales/PublicCloserProfile';
import PublicSalesTeamShell from '@/components/sales/team/PublicSalesTeamShell';

export default function PublicHotListPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'bad' }
    | { kind: 'closer'; closerEmail: string; people: HotListPerson[] }
    | { kind: 'manager' }
  >({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/hotlist/public?t=${encodeURIComponent(token)}`);
        const j = await r.json();
        if (cancelled) return;
        if (!r.ok) { setState({ kind: 'bad' }); return; }
        if (j.scope === 'manager') setState({ kind: 'manager' });
        else setState({ kind: 'closer', closerEmail: j.closer_email, people: j.people ?? [] });
      } catch {
        if (!cancelled) setState({ kind: 'bad' });
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  if (state.kind === 'loading') {
    return (
      <div className="min-h-screen bg-[#0a0c0f] text-gray-200 flex items-center justify-center">
        <Loader2 size={20} className="animate-spin text-orange-400" />
      </div>
    );
  }
  if (state.kind === 'bad') {
    return (
      <div className="min-h-screen bg-[#0a0c0f] text-gray-200 flex items-center justify-center px-6">
        <div className="max-w-md text-center">
          <div className="text-4xl mb-3">🔥</div>
          <h1 className="text-white font-bold text-xl">Invalid or revoked link</h1>
          <p className="text-sm text-white/40 mt-2">
            This hot list share link isn&apos;t valid anymore. Ping Pat for a new one.
          </p>
        </div>
      </div>
    );
  }

  if (state.kind === 'closer') {
    return (
      <PublicCloserProfile
        token={token}
        closerEmail={state.closerEmail}
        initialPeople={state.people}
      />
    );
  }

  // Manager scope — public 4-tab sales-team shell.
  return <PublicSalesTeamShell token={token} />;
}
