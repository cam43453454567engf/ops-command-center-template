/**
 * POST /api/slack/eod-announcement
 *
 * Posts a "missed EODs — please backlog" announcement to the sales
 * announcements Slack channel (YOUR_SLACK_CHANNEL_ID by default, overridable via
 * SLACK_CHANNEL_EOD_ANNOUNCEMENTS).
 *
 * Pat 2026-05-18: surfaced from the Daily Review Queue "EOD Issues"
 * tab — one click sends a structured nudge to the sales team listing
 * exactly which (closer, date) pairs are missing so they can fill them
 * in retroactively.
 *
 * Body:
 *   {
 *     missing:  Array<{ closer: string; date: string; dayLabel: string;
 *                       role?: 'closer' | 'setter' }>,
 *     anomalies?: Array<{ closer: string; dayLabel: string;
 *                         fieldLabel: string; value: number;
 *                         multiplier: number; severity: string;
 *                         role?: 'closer' | 'setter' }>,
 *   }
 *
 * The message groups missing EODs by closer, badges setter rows
 * distinctly, and lists any anomaly rows separately so the team can
 * also re-verify suspicious numbers.
 */

import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const DEFAULT_CHANNEL = 'YOUR_SLACK_CHANNEL_ID';

interface MissingRow {
  closer: string;
  date: string;
  dayLabel: string;
  role?: 'closer' | 'setter';
}

interface AnomalyRow {
  closer: string;
  dayLabel: string;
  fieldLabel: string;
  value: number;
  multiplier: number;
  severity: string;
  role?: 'closer' | 'setter';
}

interface Body {
  missing?: MissingRow[];
  anomalies?: AnomalyRow[];
}

function buildMessage(missing: MissingRow[], anomalies: AnomalyRow[], baseUrl: string): string {
  const lines: string[] = [];
  lines.push(':rotating_light: *Missed EOD reports — please backlog today*');
  lines.push('');
  lines.push("The dashboard caught the following gaps. Fill these in retroactively so the funnel numbers reflect what actually happened. If a day was excused (off, sick, etc.), reply in-thread and Pat will mark it excused.");
  lines.push('');

  if (missing.length > 0) {
    // Group by closer for readability — one bullet per person with their
    // missing days collapsed underneath.
    const byCloser = new Map<string, MissingRow[]>();
    for (const m of missing) {
      const key = `${m.closer}|${m.role ?? 'closer'}`;
      const existing = byCloser.get(key) ?? [];
      existing.push(m);
      byCloser.set(key, existing);
    }
    lines.push(`*Missing EODs (${missing.length})*`);
    for (const [key, rows] of byCloser.entries()) {
      const [name, role] = key.split('|');
      const badge = role === 'setter' ? ' _(Phone Setter EOD)_' : '';
      const days = rows
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((r) => r.dayLabel)
        .join(', ');
      lines.push(`• *${name}*${badge} — ${days}`);
    }
    lines.push('');
  }

  if (anomalies.length > 0) {
    lines.push(`*Suspicious numbers (${anomalies.length}) — please re-verify*`);
    for (const a of anomalies) {
      const sev = a.severity === 'critical' ? ':red_circle:' : ':warning:';
      const valStr = `$${a.value.toLocaleString()}`;
      lines.push(`${sev} *${a.closer}* (${a.dayLabel}) — ${a.fieldLabel}: ${valStr} (${a.multiplier}× median)`);
    }
    lines.push('');
  }

  lines.push(`<${baseUrl}/|Open dashboard>`);
  return lines.join('\n');
}

export async function POST(req: NextRequest) {
  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'SLACK_BOT_TOKEN not configured' }, { status: 500 });
  }

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }
  const missing = Array.isArray(body.missing) ? body.missing : [];
  const anomalies = Array.isArray(body.anomalies) ? body.anomalies : [];
  if (missing.length === 0 && anomalies.length === 0) {
    return NextResponse.json({ ok: false, error: 'nothing_to_announce' }, { status: 400 });
  }

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    `https://${req.headers.get('host') ?? 'your-dashboard.vercel.app'}`;
  const channel = process.env.SLACK_CHANNEL_EOD_ANNOUNCEMENTS || DEFAULT_CHANNEL;
  const text = buildMessage(missing, anomalies, baseUrl);

  const res = await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({ channel, text, unfurl_links: false }),
  });
  const data = await res.json().catch(() => ({}));
  if (!data?.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: data?.error ?? 'slack_post_failed',
        channel,
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    channel,
    ts: data.ts,
    missingCount: missing.length,
    anomalyCount: anomalies.length,
  });
}
