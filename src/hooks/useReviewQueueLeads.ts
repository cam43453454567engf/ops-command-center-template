'use client';

/**
 * useReviewQueueLeads — minimal lead fetcher for the Daily Review
 * Queue banner. Replaces useDashboardData() on the Main Dashboard,
 * which fired 10 parallel API calls (leads/ads/daily-metrics/expenses
 * /youtube/instagram/manychat/backend-revenue/monday-clients/sheet-
 * revenue) but only `leads` was actually consumed.
 *
 * Pat 2026-05-18: the main dashboard was showing donut spinners
 * for 5-10s on cold loads because useDashboardData was fan-out-fetching
 * everything. The 9 unused responses were slowing down the leads fetch
 * (and the KPI card fetches) by saturating the dev server and the
 * network. Cutting them dropped the perceived load time substantially.
 */
import { useEffect, useState } from 'react';
import type { Lead } from '@/lib/types';

export function useReviewQueueLeads(): {
  leads: Lead[];
  refresh: () => void;
} {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/data/leads')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data)) setLeads(data);
      })
      .catch(() => { /* fail soft — review banner just won't populate */ });
    return () => { cancelled = true; };
  }, [tick]);

  return {
    leads,
    refresh: () => setTick((t) => t + 1),
  };
}
