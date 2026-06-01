// Manager drill page — the sales manager (using their manager-scope
// token) clicks a closer card on /h/<token> and lands here to see and
// edit that closer's full profile (Overview / Hot List / Closes /
// Projections / Coaching). Token must be manager-scope; closer-scope
// tokens get a "not available" splash.
//
// Pat 2026-05-14: this used to render only the hot list. Now matches
// the closer's own share-link view so the team sees the same thing.

'use client';

import { useEffect, useState, use } from 'react';
import { Loader2 } from 'lucide-react';
import { makePublicApi } from '@/lib/hotlist-api';
import type { HotListPerson } from '@/lib/hotlist';
import PublicCloserProfile from '@/components/sales/PublicCloserProfile';

function slugToEmail(slug: string): string {
  return `${slug.replace(/-/g, '.')}@acme.example.com`;
}

export default function ManagerDrillPage({ params }: { params: Promise<{ token: string; closer: string }> }) {
  const { token, closer: closerSlug } = use(params);
  const closerEmail = slugToEmail(closerSlug);
  const api = makePublicApi(token, closerEmail);

  const [people, setPeople] = useState<HotListPerson[] | null>(null);
  const [bad, setBad] = useState(false);

  useEffect(() => {
    api.list().then(async r => {
      const j = await r.json();
      if (!r.ok) { setBad(true); return; }
      // Reject closer-scope tokens trying to reach the manager drill URL.
      if (j.scope !== 'manager') { setBad(true); return; }
      setPeople(j.people ?? []);
    }).catch(() => setBad(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, closerEmail]);

  if (bad) {
    return (
      <div className="min-h-screen bg-[#0a0c0f] text-gray-200 flex items-center justify-center px-6">
        <div className="max-w-md text-center">
          <div className="text-4xl mb-3">🔥</div>
          <h1 className="text-white font-bold text-xl">Not available</h1>
          <p className="text-sm text-white/40 mt-2">
            This URL needs a manager-scope share link. Your link doesn&apos;t cover this view.
          </p>
        </div>
      </div>
    );
  }
  if (people === null) {
    return (
      <div className="min-h-screen bg-[#0a0c0f] text-gray-200 flex items-center justify-center">
        <Loader2 size={20} className="animate-spin text-orange-400" />
      </div>
    );
  }
  return (
    <PublicCloserProfile
      token={token}
      closerEmail={closerEmail}
      initialPeople={people}
      backHref={`/h/${token}`}
      managerScope
    />
  );
}
