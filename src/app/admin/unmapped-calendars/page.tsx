'use client';

/**
 * /admin/unmapped-calendars
 *
 * Review queue for Calendly event_names the bookings sync saw but can't
 * map to an offer. Each unmapped event_name gets a "map to offer" dropdown
 * — clicking Save writes to t03b_calendly_offer_map and backfills any
 * already-synced t03_bookings rows.
 *
 * Pat 2026-05-17: this is Rule 2's UI. Whenever Pat creates a new
 * Calendly calendar, his next sync run lands the event_name here, he picks
 * an offer, done — no code change required.
 */

import { useEffect, useState } from 'react';

const KNOWN_OFFERS = ['AI Installation', 'Pro Plan', 'Mastermind', 'Internal'];

interface UnmappedRow {
  event_name: string;
  first_seen_at: string;
  last_seen_at: string;
  occurrences: number;
  ignored: boolean;
  sample_event_uri: string | null;
  notes: string | null;
}
interface MappedRow {
  event_name: string;
  offer: string;
  active: boolean;
}

export default function UnmappedCalendarsPage() {
  const [unmapped, setUnmapped] = useState<UnmappedRow[]>([]);
  const [mapped, setMapped] = useState<MappedRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      const r = await fetch('/api/admin/unmapped-calendars', { cache: 'no-store' });
      const d = await r.json();
      setUnmapped(d.unmapped ?? []);
      setMapped(d.mapped ?? []);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { refresh(); }, []);

  async function mapToOffer(event_name: string, offer: string) {
    setBusy(event_name);
    try {
      await fetch('/api/admin/unmapped-calendars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_name, offer }),
      });
      await refresh();
    } finally {
      setBusy(null);
    }
  }
  async function ignore(event_name: string) {
    setBusy(event_name);
    try {
      await fetch(`/api/admin/unmapped-calendars?event_name=${encodeURIComponent(event_name)}`, { method: 'DELETE' });
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  const pending = unmapped.filter((r) => !r.ignored);

  return (
    <div className="min-h-screen bg-black text-gray-100 p-8">
      <h1 className="text-2xl font-bold mb-1">Unmapped Calendly Events</h1>
      <p className="text-sm text-gray-400 mb-6">
        Calendly event names the bookings sync saw but couldn&apos;t map to an offer. Map each one, or mark as ignored.
        After mapping, any historical bookings with this event_name get their offer backfilled automatically.
      </p>

      {loading ? (
        <div className="text-gray-500 text-sm">Loading…</div>
      ) : pending.length === 0 ? (
        <div className="bg-emerald-950/30 border border-emerald-800/40 rounded p-4 mb-8">
          <div className="text-emerald-300 font-semibold">All event names mapped</div>
          <div className="text-gray-400 text-sm mt-1">Nothing in the review queue. The next sync will repopulate this list if new Calendly calendars appear.</div>
        </div>
      ) : (
        <table className="w-full text-sm mb-10">
          <thead>
            <tr className="text-[11px] text-gray-400 uppercase tracking-wider border-b border-gray-800">
              <th className="text-left py-2">Event name (raw from Calendly)</th>
              <th className="text-right py-2 px-3">Bookings seen</th>
              <th className="text-left py-2 px-3">Last seen</th>
              <th className="text-left py-2 px-3 w-80">Map to offer</th>
              <th className="py-2 px-3"></th>
            </tr>
          </thead>
          <tbody>
            {pending.map((r) => (
              <tr key={r.event_name} className="border-b border-gray-800/50">
                <td className="py-3 text-white font-mono text-xs">{r.event_name}</td>
                <td className="py-3 px-3 text-right tabular-nums text-gray-300">{r.occurrences}</td>
                <td className="py-3 px-3 text-gray-500 text-xs">{new Date(r.last_seen_at).toLocaleString()}</td>
                <td className="py-3 px-3">
                  <MapForm
                    eventName={r.event_name}
                    disabled={busy === r.event_name}
                    onMap={(offer) => mapToOffer(r.event_name, offer)}
                  />
                </td>
                <td className="py-3 px-3 text-right">
                  <button
                    onClick={() => ignore(r.event_name)}
                    disabled={busy === r.event_name}
                    className="text-[11px] text-rose-300 hover:text-rose-200 underline"
                  >
                    Ignore
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2 className="text-lg font-semibold mt-10 mb-3">Active mappings</h2>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-[11px] text-gray-400 uppercase tracking-wider border-b border-gray-800">
            <th className="text-left py-2">Event name</th>
            <th className="text-left py-2 px-3">→ Offer</th>
            <th className="text-left py-2 px-3">Status</th>
          </tr>
        </thead>
        <tbody>
          {mapped.map((r) => (
            <tr key={r.event_name} className="border-b border-gray-800/50">
              <td className="py-2 text-gray-200 font-mono text-xs">{r.event_name}</td>
              <td className="py-2 px-3 text-gray-300">{r.offer}</td>
              <td className="py-2 px-3 text-xs">
                {r.active
                  ? <span className="text-emerald-300">Active</span>
                  : <span className="text-gray-500">Inactive</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MapForm({
  eventName, disabled, onMap,
}: {
  eventName: string; disabled: boolean;
  onMap: (offer: string) => void;
}) {
  const [offer, setOffer] = useState(KNOWN_OFFERS[0]);
  const [custom, setCustom] = useState('');
  const final = offer === '__custom__' ? custom.trim() : offer;
  return (
    <div className="flex items-center gap-2">
      <select
        value={offer}
        onChange={(e) => setOffer(e.target.value)}
        disabled={disabled}
        className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs"
      >
        {KNOWN_OFFERS.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
        <option value="__custom__">Custom…</option>
      </select>
      {offer === '__custom__' && (
        <input
          type="text"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          disabled={disabled}
          placeholder="Custom offer name"
          className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs w-40"
        />
      )}
      <button
        onClick={() => onMap(final)}
        disabled={disabled || !final}
        className="bg-emerald-700 hover:bg-emerald-600 disabled:bg-gray-700 text-white text-xs px-3 py-1 rounded transition-colors"
      >
        {disabled ? 'Saving…' : 'Map'}
      </button>
    </div>
  );
}
