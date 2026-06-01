# Command Center Dashboard — project context

**Stack:** Next.js 15 (App Router, Turbopack), React 19, TypeScript, Tailwind v4
**Local dev:** `npm run dev` (port 3000)
**Storage:** Supabase Postgres (pgvector + storage buckets + realtime)

## What this is

A self-hostable business performance dashboard. It unifies marketing and sales
data from many source systems into one Supabase database and renders operator
views (Today / Week / Month, CRM, Sales Calls, Commissions, Back End, Expenses,
Content, and more). It ships as a template: every screen renders from mock data
out of the box, and each integration goes live when its env vars are set.

## Hard rules

1. **All reads go through `src/lib/dataSources.ts`.** Components never import
   from `mock-data.ts` directly and never call third-party APIs directly.
2. **Live source -> Supabase -> mock fallback.** The switching layer degrades
   gracefully when a credential is missing or a call fails, so the UI never
   breaks.
3. **All user edits go through the `overrides` table.** Sync workers upsert raw
   source data; edits left-join on read. Never mutate a source row from the UI.
4. **Don't delete `mock-data.ts`.** It is the fallback when Supabase tables are
   empty.
5. **One mapper per integration** in `src/lib/mappers/<source>.ts`. Sync workers
   in `src/app/api/sync/<source>.ts` write to Supabase on a Vercel Cron.
6. **Keep secrets out of git.** Real credentials live in `.env.local`
   (gitignored) locally and in Vercel project settings in production.

## Architecture

```
[ Source systems ]
        |
        v
Sync workers (Vercel Cron)  ->  src/lib/sync/* + src/app/api/sync/*
        |
        v
Supabase Postgres  (numbered tables: t01_leads, t02_ads,
        |           t06_deals_closed, t08_expenses, ... + overrides)
        v
src/lib/dataSources.ts  (left-joins overrides on every read)
        |
        v
Dashboard views / charts / AI chat panel
```

## Key files

- `src/lib/dataSources.ts` — the switching layer. Start here.
- `src/lib/types.ts` — canonical TypeScript types. Mirror in migrations.
- `src/lib/mock-data.ts` — fallback for an empty database.
- `src/lib/mappers/*.ts` — one typed client per integration.
- `src/components/Dashboard.tsx` — top-level component with tab routing.
- `src/app/api/integrations/status/route.ts` — connection state for all sources.
- `supabase/migrations/` — SQL migrations. Run in filename order.

## Where to plug in your business

Search the repo for `YOUR_` and `TEMPLATE:` to find every placeholder.

- Team + commissions: `src/lib/commission-config.ts`, `src/lib/mock-data.ts`
- GHL custom field IDs: `src/lib/mappers/ghl.ts` (`CF` object)
- Monday board/column IDs: `src/lib/mappers/monday.ts`
- Whop product mapping: `src/lib/mappers/whop.ts`
- Expense keywords: `src/lib/mappers/mercury.ts`
- Ad knowledge base: `src/lib/ad-factory/kb-seed.json`
- Branding: `src/app/layout.tsx`, `src/components/Sidebar.tsx`

## Conventions

- `export const dynamic = 'force-dynamic'` on routes that read live data.
- Add new env vars to `.env.example` (name + description, never a value).
- Add new sync routes to `vercel.json` crons (mind the Vercel plan cron limits).
- Prefer commas, periods, and hyphens over em dashes in code comments and copy.
