# Command Center Dashboard

A self-hostable business performance dashboard for marketing and sales teams.
It pulls leads, ad spend, booked calls, call recordings, payments, expenses,
commissions, and content metrics from the tools you already use, unifies them
in one database, and renders a set of operator views (Today / Week / Month,
CRM, Sales Calls, Commissions, Back End, Expenses, Content, and more).

This repository is a **template**. It ships with realistic mock data so every
screen renders the moment you run it, and each integration switches to live
data as soon as you add its credentials. There is no business-specific data in
this repo. Plug in your own.

> Built with Next.js 15 (App Router), React 19, TypeScript, Tailwind v4, and
> Supabase. Designed to deploy on Vercel.

---

## Quick start

```bash
# 1. Install dependencies
npm install

# 2. Create your local env file and fill in what you have
cp .env.example .env.local

# 3. Run the dev server
npm run dev
```

Open http://localhost:3000. With no credentials set, the dashboard renders from
built-in mock data so you can explore every view immediately.

The default login is gated by a simple password. Set `DASHBOARD_AUTH_SECRET`
(any long random string) and `DASHBOARD_AUTH_PASS` (the password your team
types) in `.env.local`.

---

## How data flows

```
[ Your tools: Meta / GHL / Whop / Fanbasis / Grain / Fathom / Slack /
  Typeform / Calendly / Monday / Mercury / YouTube / IG / X ]
                          |
                          v
            Sync workers (Vercel Cron) -> src/app/api/sync/*
                          |
                          v
                  Supabase Postgres (numbered tables: t01_leads,
                  t02_ads, t06_deals_closed, t08_expenses, ...)
                          |
                          v
              src/lib/dataSources.ts  (the switching layer)
        Live source -> Supabase -> mock fallback, with user edits
        (the `overrides` table) left-joined on every read.
                          |
                          v
                  Dashboard views, charts, and the AI chat panel
```

Three rules make this predictable:

1. **All reads go through `src/lib/dataSources.ts`.** Components never call a
   third-party API directly and never import mock data directly.
2. **Live data wins, then Supabase, then mock.** If an integration's
   credentials are missing or a call fails, the layer falls back gracefully so
   the UI never breaks.
3. **User edits live in the `overrides` table** and are left-joined on read, so
   a correction you make in the UI never mutates a raw source row.

---

## Connect your integrations

Everything is optional and env-driven. Add a credential, restart, and that
integration goes live. See `.env.example` for the full list with descriptions.

| Data | Source | Key env vars |
|---|---|---|
| Database, storage, realtime | Supabase | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| Leads, pipeline, conversations | GoHighLevel | `GHL_API_KEY`, `GHL_LOCATION_ID` |
| Ad spend, impressions, CPL, ROAS | Meta Ads | `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID` |
| Applications + booked calls | Typeform / Calendly | `TYPEFORM_TOKEN`, `CALENDLY_TOKEN` |
| Payments / cash collected | Whop / Fanbasis | `WHOP_API_KEY`, `FANBASIS_API_KEY` |
| Call recordings + transcripts | Grain / Fathom | `GRAIN_API_KEY`, `FATHOM_API_KEY` |
| EODs, new clients, payments, alerts | Slack | `SLACK_BOT_TOKEN`, `SLACK_CHANNEL_*` |
| CSM client tracking | Monday.com | `MONDAY_API_KEY`, `MONDAY_BOARD_ID_*` |
| Bank feed -> expenses | Mercury | `MERCURY_API_KEY` |
| Lead scoring, AI chat, ad copy | Anthropic / OpenAI | `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` |
| Content performance | YouTube / Instagram / X | `YOUTUBE_API_KEY`, `INSTAGRAM_ACCESS_TOKEN`, `TWITTER_BEARER_TOKEN` |

---

## Set up Supabase

1. Create a free project at https://supabase.com.
2. Run the SQL files in `supabase/migrations/` **in filename order** (use the
   SQL editor in the Supabase dashboard, or the Supabase CLI). They create the
   numbered tables, the `overrides` table, storage buckets, and the pgvector
   extension used for semantic search.
3. Copy your project URL, service-role key, and anon key into `.env.local`.

Until Supabase tables have rows, the dashboard keeps rendering mock data. As
your sync workers populate tables, the switching layer serves the live rows.

---

## Customize for your business

A few places hold example values you will want to replace with your own. Search
for `YOUR_` and `TEMPLATE:` across the repo to find them quickly.

- **Team roster + commission plan:** `src/lib/commission-config.ts` (closers,
  setters, CSMs, rates) and `src/lib/mock-data.ts` (`CLOSERS`, `SETTERS`).
- **GoHighLevel custom field IDs:** `src/lib/mappers/ghl.ts` (the `CF` object).
  Replace each `GHL_FIELD_ID_*` placeholder with the real field ID from your
  GHL sub-account.
- **Monday.com board + column IDs:** `src/lib/mappers/monday.ts` and the
  `MONDAY_BOARD_ID_*` env vars.
- **Whop product IDs -> programs:** `src/lib/mappers/whop.ts` (`PRODUCT_MAP`).
- **Expense categorization keywords:** `src/lib/mappers/mercury.ts`
  (`categorizeExpense`). Add your vendors and team-member names.
- **Ad knowledge base:** `src/lib/ad-factory/kb-seed.json`. Replace the
  placeholder entries with your real offer, proof, and frameworks before
  generating ads. Seed it via `POST /api/marketing/kb/seed`.
- **Branding:** the dashboard title lives in `src/app/layout.tsx` and the
  sidebar wordmark in `src/components/Sidebar.tsx`.

---

## Deploy to Vercel

1. Push this repo to your own GitHub repository.
2. Import it into Vercel.
3. Add the environment variables from `.env.example` in the Vercel project
   settings (Production at minimum).
4. Deploy.

**Cron note:** `vercel.json` defines scheduled sync jobs. The Vercel Hobby plan
limits the number and frequency of cron jobs, so on Hobby you should trim
`vercel.json` to the few syncs you need (and Hobby only supports daily
schedules). The full cron list assumes a Vercel Pro plan.

---

## Security

- **Never commit `.env.local` or any real secret.** It is gitignored. Set
  production secrets in Vercel, not in the repo.
- The included `.env.example` contains variable names and descriptions only,
  with no values.
- Public share routes (`/h/<token>`, audit and marketing share links) require
  the corresponding `*_PUBLIC_TOKEN` to be set, so leave them unset if you do
  not want those links to work.

---

## Project layout

```
src/
  app/                Next.js App Router. Pages + /api routes.
    api/sync/*        Cron-driven sync workers (one per source).
    api/data/*        Read endpoints the UI calls.
  components/         Dashboard views, charts, the AI chat panel.
  lib/
    dataSources.ts    The switching layer. All reads go through here.
    mappers/          One mapper per integration (ghl, meta, whop, ...).
    mock-data.ts      Built-in fallback so the app renders with no data.
    types.ts          Canonical TypeScript types (mirror in migrations).
supabase/migrations/  SQL migrations. Run in filename order.
```

Built as a template you can fork, rename, and make your own.
