// GET /api/sync/audit-objection-fill
//
// Once the audit call is in the past (status = 'Call Taken - Follow Up'),
// pull the call's analysis from t04_call_recordings (already populated by the
// /api/scoring/calls Claude analysis pipeline) and auto-fill:
//   - objection            (one-sentence summary of why_didnt_close, or first
//                           objection from analysis.objections[])
//   - objection_category   (keyword-matched against the canonical 6 buckets)
//
// Match strategy mirrors audit-kickoffs: ghl_contact_id first, fall back to
// email lookup against t01_leads → t04 rows. Only fills when the audit row's
// objection field is currently null — a closer's manual edit always wins.
//
// Schedule: daily at 22:00 UTC (after the scoring/calls Claude run, which
// fires earlier in the evening).

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { postMessage } from '@/lib/bot/slack';
import { postSyncErrorAlert, clearSyncErrorState } from '@/lib/sync/runner';

export const maxDuration = 60;

const DEPOSIT_CHANNEL = process.env.SLACK_AUDIT_DEPOSIT_CHANNEL ?? 'YOUR_SLACK_CHANNEL_ID';

// Map free-text → canonical category. First-match-wins on lowercase substring.
const CATEGORY_PATTERNS: Array<[RegExp, string]> = [
  [/partner|spouse|wife|husband|business partner|co.?founder/i, 'Partner Sign-off'],
  [/timing|next month|next quarter|busy|travel|holiday|vacation|too soon/i, 'Timing'],
  [/contract|nda|legal|terms|agreement|trust|sign first|review with lawyer/i, 'Contract/Trust'],
  [/diy|in.?house|do it (myself|ourselves)|build (it )?myself|hire someone|already (have|hired)/i, 'In-House/DIY'],
  [/case stud|proof|testimonial|references?|results|other clients|similar/i, 'Social Proof'],
  [/(price|cost|expensive|too much|budget|afford|roi|investment|money)/i, 'Price/ROI'],
];

function categorize(text: string | null | undefined): string | null {
  if (!text) return null;
  for (const [re, cat] of CATEGORY_PATTERNS) {
    if (re.test(text)) return cat;
  }
  return null;
}

/** Trim multi-line objection to a clean single sentence. */
function firstSentence(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ');
  const m = t.match(/^.+?[.!?](?:\s|$)/);
  const sent = (m?.[0] ?? t).trim();
  return sent.length > 240 ? sent.slice(0, 237) + '…' : sent;
}

// Pat 2026-05-07: inline alert wrapper since the handler takes no
// Request param. Posts to SLACK_OPS_CHANNEL on throw + clears state on
// success — same dedup pipeline as runSync.
export async function POST() {
  const startedAt = Date.now();
  try {
    const res = await handlePost();
    if (res.status >= 200 && res.status < 300) {
      clearSyncErrorState('audit-objection-fill').catch(() => {});
    }
    return res;
  } catch (err) {
    const message = (err as { message?: string })?.message ?? String(err);
    postSyncErrorAlert('audit-objection-fill', message, Date.now() - startedAt).catch(() => {});
    throw err;
  }
}

async function handlePost() {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Find audit rows that need filling. We also re-fill audit_call_link
  // when it's still null/Calendly-only so the closer can jump into the
  // Grain recording without hunting for it.
  const { data: candidates, error: candErr } = await supa
    .from('t30_ai_roi_audits')
    .select('id, email, ghl_contact_id, kickoff_date, status, client_name, audit_call_link, objection')
    .eq('status', 'Call Taken - Follow Up');
  if (candErr) return NextResponse.json({ error: candErr.message }, { status: 500 });

  if (!candidates || candidates.length === 0) {
    return NextResponse.json({ filled: 0, candidates: 0 });
  }

  let filled = 0;
  let skippedNoCall = 0;
  let skippedNoAnalysis = 0;

  for (const row of candidates) {
    // Find a t04 call recording for this prospect. Source-agnostic — picks
    // up Grain OR Fathom rows since both write to t04_call_recordings.
    let callRow: {
      why_didnt_close: string | null;
      objections: string[] | null;
      qual_summary: string | null;
      pain_points: string | null;
      desires_goals: string | null;
      pitch_summary: string | null;
      grain_url: string | null;
      source?: string | null;
    } | null = null;

    if (row.ghl_contact_id) {
      const { data } = await supa
        .from('t04_call_recordings')
        .select('why_didnt_close, objections, qual_summary, pain_points, desires_goals, pitch_summary, grain_url, source, call_date')
        .eq('ghl_contact_id', row.ghl_contact_id)
        .order('call_date', { ascending: false })
        .limit(1);
      if (data && data.length > 0) callRow = data[0];
    }

    // Fallback — email-based via t01_leads → t04
    if (!callRow && row.email) {
      const { data: leadRow } = await supa
        .from('t01_leads')
        .select('id')
        .eq('email', row.email)
        .limit(1)
        .maybeSingle();
      if (leadRow?.id) {
        const { data } = await supa
          .from('t04_call_recordings')
          .select('why_didnt_close, objections, qual_summary, pain_points, desires_goals, pitch_summary, grain_url, source')
          .eq('ghl_contact_id', leadRow.id)
          .order('call_date', { ascending: false })
          .limit(1);
        if (data && data.length > 0) callRow = data[0];
      }
    }

    if (!callRow) {
      skippedNoCall++;
      continue;
    }

    // Always update audit_call_link with the recording URL if we have
    // one and it wasn't already pointing at a recording (Calendly Zoom
    // links are short-lived join URLs, not the recording).
    const update: Record<string, unknown> = {};
    if (callRow.grain_url) {
      const cur = (row.audit_call_link ?? '').toLowerCase();
      const isRecording = cur.includes('grain.com/share') || cur.includes('grain.com/note') || cur.includes('fathom.video');
      if (!isRecording) update.audit_call_link = callRow.grain_url;
    }

    // Only fill objection if it's still empty — manual edits always win.
    if (!row.objection) {
      let objectionText: string | null = null;
      if (callRow.why_didnt_close && !/^n\/?a\b|outcome unclear|closed on call/i.test(callRow.why_didnt_close)) {
        objectionText = firstSentence(callRow.why_didnt_close);
      } else if (Array.isArray(callRow.objections) && callRow.objections.length > 0) {
        objectionText = firstSentence(callRow.objections[0]);
      } else if (callRow.qual_summary) {
        objectionText = firstSentence(callRow.qual_summary);
      }

      if (objectionText) {
        const fullForCategorize = [
          callRow.why_didnt_close ?? '',
          ...(callRow.objections ?? []),
          callRow.qual_summary ?? '',
        ].join(' \n ');
        update.objection = objectionText;
        update.objection_category = categorize(fullForCategorize) ?? categorize(objectionText);
      } else {
        skippedNoAnalysis++;
      }
    }

    if (Object.keys(update).length === 0) continue;

    const { error: upErr } = await supa
      .from('t30_ai_roi_audits')
      .update(update)
      .eq('id', row.id);

    if (upErr) {
      console.error(`[audit-objection-fill] update error ${row.id}:`, upErr.message);
      continue;
    }
    filled++;

    // First-fill notification — only when we just set the objection text
    // (not when we're only stamping audit_call_link). This is the
    // "ROI audit call completed" Slack summary the team asked for.
    const justFilledObjection = !row.objection && typeof update.objection === 'string';
    if (justFilledObjection) {
      try {
        const bullets: string[] = [];
        const addBullet = (label: string, text: string | null | undefined) => {
          if (!text) return;
          const t = text.trim();
          if (!t || /^n\/?a\b|not discussed|outcome unclear/i.test(t)) return;
          // Truncate per-bullet so the Slack message stays scannable.
          const oneLine = t.replace(/\s+/g, ' ');
          bullets.push(`• *${label}:* ${oneLine.length > 220 ? oneLine.slice(0, 217) + '…' : oneLine}`);
        };
        addBullet('Pitch', callRow.pitch_summary);
        addBullet('Pain', callRow.pain_points);
        addBullet('Desires', callRow.desires_goals);
        if (Array.isArray(callRow.objections) && callRow.objections.length > 0) {
          bullets.push(`• *Objections:* ${callRow.objections.slice(0, 3).map((o) => o.replace(/\s+/g, ' ').slice(0, 140)).join(' / ')}`);
        }
        addBullet('Outcome', callRow.why_didnt_close);
        addBullet('Summary', callRow.qual_summary);

        const sourceTag = callRow.source === 'fathom' ? 'Fathom' : 'Grain';
        const lines = [
          `:white_check_mark: *ROI Audit Call Completed* — \`${row.client_name}\` (${row.email ?? '—'})`,
          ...(bullets.length > 0 ? bullets : ['_(no analysis bullets available — check the recording)_']),
          callRow.grain_url ? `\n🎙️ <${callRow.grain_url}|${sourceTag} recording>` : '',
          `\n<https://your-dashboard.vercel.app/audits|View in dashboard>`,
        ].filter(Boolean);

        await postMessage({ channel: DEPOSIT_CHANNEL, text: lines.join('\n') });
      } catch (e) {
        console.error('[audit-objection-fill] slack post failed:', e);
      }
    }
  }

  return NextResponse.json({
    candidates: candidates.length,
    filled,
    skippedNoCall,
    skippedNoAnalysis,
  });
}

export const GET = POST;
