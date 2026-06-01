'use client';

/**
 * Shared sales-call detail panel.
 *
 * Extracted from src/components/SalesCallsTab.tsx (2026-05-18) so the
 * CRM tab's Calls sub-tab can render the same rich qualitative detail
 * (pain points, objections, pitch summary, etc.) when a booking row is
 * expanded.
 *
 * Both SalesCallsTab and CRMTab.CallsView import from here.
 */
import type { ReactNode } from 'react';

export interface SalesCall {
  id: string;
  call_date: string;
  call_title: string;
  duration_min: number | null;
  closer_email: string | null;
  grain_url: string | null;
  transcript_txt_url: string | null;
  prospect_name: string | null;
  ghl_contact_id: string | null;
  booking_id: string | null;

  // Quality analysis (Claude-generated)
  qual_score: number | null;
  qual_summary: string | null;
  why_didnt_close: string | null;
  objections: string[] | null;
  motivation_to_show: string | null;
  pain_points: string | null;
  desires_goals: string | null;
  pitch_summary: string | null;
  buying_questions: string[] | null;
  ai_use_cases: string | null;
  prospect_context: string | null;
  offer: string | null;

  // Enrichment
  lead_email: string | null;
  lead_name: string | null;
  lead_source: string | null;
  contact_link: string | null;
  booking_status: string | null;
  booking_date: string | null;
  closed: boolean;
  close_cash: number | null;
  close_contracted: number | null;
  close_offer: string | null;
  close_date: string | null;
}

export function money(n: number | null): string {
  if (!n) return '—';
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
}

export function scoreColor(score: number | null): string {
  if (score == null) return 'bg-neutral-800 text-neutral-500';
  if (score >= 8) return 'bg-emerald-900/60 text-emerald-300 border-emerald-700';
  if (score >= 6) return 'bg-amber-900/60 text-amber-300 border-amber-700';
  if (score >= 3) return 'bg-orange-900/60 text-orange-300 border-orange-700';
  return 'bg-red-900/60 text-red-300 border-red-700';
}

export function closerShort(email: string | null): string {
  if (!email) return '—';
  const name = email.split('@')[0].replace('.', ' ');
  return name.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Inner contents (without the wrapping <tr><td>) so callers can embed
 *  inside whatever colspan they have. */
export function CallDetailBody({ call }: { call: SalesCall }) {
  return (
    <div className="p-6 space-y-5">
      {/* Top row: meta + quick links */}
      <div className="flex flex-wrap gap-3 items-center text-xs text-neutral-400">
        <span>Call title: <span className="text-neutral-200">{call.call_title}</span></span>
        {call.closer_email && <span>• Closer: <span className="text-neutral-200">{call.closer_email}</span></span>}
        {call.booking_status && <span>• Booking: <span className="text-neutral-200">{call.booking_status}</span></span>}
        {call.lead_source && <span>• Source: <span className="text-neutral-200">{call.lead_source}</span></span>}
      </div>

      {/* Links */}
      <div className="flex flex-wrap gap-3 text-xs">
        {call.grain_url && (
          <a href={call.grain_url} target="_blank" rel="noopener noreferrer" className="bg-blue-900/40 border border-blue-700 text-blue-300 px-3 py-1.5 rounded hover:bg-blue-900/60">
            Grain recording ↗
          </a>
        )}
        {call.transcript_txt_url && (
          <a href={call.transcript_txt_url} target="_blank" rel="noopener noreferrer" className="bg-neutral-800 border border-neutral-700 text-neutral-300 px-3 py-1.5 rounded hover:bg-neutral-700">
            Transcript ↗
          </a>
        )}
        {call.contact_link && (
          <a href={call.contact_link} target="_blank" rel="noopener noreferrer" className="bg-neutral-800 border border-neutral-700 text-neutral-300 px-3 py-1.5 rounded hover:bg-neutral-700">
            GHL contact ↗
          </a>
        )}
      </div>

      {/* Close summary (if closed) */}
      {call.closed && (
        <div className="bg-emerald-950/40 border border-emerald-800 rounded p-3 text-sm">
          <span className="text-emerald-300 font-semibold">✓ CLOSED DEAL</span>
          <span className="text-neutral-300 ml-3">
            {call.close_offer} · Cash {money(call.close_cash)} · Contracted {money(call.close_contracted)} · {call.close_date}
          </span>
        </div>
      )}

      {/* Quality analysis grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Section title="Quality Summary" emoji="📊" colorClass={scoreColor(call.qual_score)}>
          {call.qual_summary ?? <em className="text-neutral-500">Not scored yet.</em>}
        </Section>

        <Section title="Why didn't close" emoji="❓">
          {call.why_didnt_close ?? <em className="text-neutral-500">Not analyzed.</em>}
        </Section>

        <Section title="Motivation to show" emoji="🔥">
          {call.motivation_to_show ?? <em className="text-neutral-500">Not analyzed.</em>}
        </Section>

        <Section title="Pitch summary" emoji="💡">
          {call.pitch_summary ?? <em className="text-neutral-500">Not analyzed.</em>}
        </Section>

        <Section title="Pain points" emoji="💢">
          <PreformattedList text={call.pain_points} />
        </Section>

        <Section title="Desires / goals" emoji="🎯">
          <PreformattedList text={call.desires_goals} />
        </Section>

        <Section title="Objections" emoji="🛑">
          {call.objections && call.objections.length > 0 ? (
            <ul className="list-disc ml-4 space-y-1">
              {call.objections.map((o, i) => <li key={i}>{o}</li>)}
            </ul>
          ) : <em className="text-neutral-500">None recorded.</em>}
        </Section>

        <Section title="Buying questions" emoji="💬">
          {call.buying_questions && call.buying_questions.length > 0 ? (
            <ul className="list-disc ml-4 space-y-1">
              {call.buying_questions.map((o, i) => <li key={i}>{o}</li>)}
            </ul>
          ) : <em className="text-neutral-500">None recorded.</em>}
        </Section>

        <Section title="AI use cases" emoji="🤖">
          <PreformattedList text={call.ai_use_cases} />
        </Section>

        <Section title="Prospect context" emoji="🧑‍💼">
          {call.prospect_context ?? <em className="text-neutral-500">Not analyzed.</em>}
        </Section>
      </div>
    </div>
  );
}

/** Convenience wrapper for callers using a <table> — renders the body
 *  inside a full-width spanning <tr><td>. */
export function CallDetailRow({ call, colSpan }: { call: SalesCall; colSpan: number }) {
  return (
    <tr>
      <td colSpan={colSpan} className="p-0 bg-neutral-950">
        <CallDetailBody call={call} />
      </td>
    </tr>
  );
}

export function Section({ title, emoji, colorClass, children }: { title: string; emoji: string; colorClass?: string; children: ReactNode }) {
  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded p-3">
      <div className={`inline-block text-xs uppercase tracking-wide mb-2 px-2 py-0.5 rounded ${colorClass ?? 'text-neutral-400'}`}>
        {emoji} {title}
      </div>
      <div className="text-sm text-neutral-200 whitespace-pre-wrap leading-relaxed">{children}</div>
    </div>
  );
}

export function PreformattedList({ text }: { text: string | null }) {
  if (!text) return <em className="text-neutral-500">Not analyzed.</em>;
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const looksLikeBullets = lines.length > 1 && lines.every(l => /^[-•]/.test(l));
  if (looksLikeBullets) {
    return (
      <ul className="list-disc ml-4 space-y-1">
        {lines.map((l, i) => <li key={i}>{l.replace(/^[-•]\s*/, '')}</li>)}
      </ul>
    );
  }
  return <div>{text}</div>;
}
