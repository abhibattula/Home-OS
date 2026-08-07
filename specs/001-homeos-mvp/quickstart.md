# Quickstart: HomeOS local development (Phase 1)

**Date**: 2026-08-06. Target state after M0; steps refine as milestones land.

## Prerequisites

- Node 22+, npm 10+
- Docker Desktop (for local Supabase)
- Supabase CLI (`npm i -g supabase` or scoop/brew)
- Optional: `ANTHROPIC_API_KEY` — **not required**; local dev runs with `AI_MOCK=1`

## First run

```powershell
git clone <repo> "Home OS"; cd "Home OS"
npm install

# Local Supabase (Postgres + Auth + Storage + Realtime + Studio at localhost:54323)
supabase start
supabase db reset          # applies migrations + local seed

# Environment
Copy-Item .env.example .env.local
# .env.local minimum:
#   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
#   NEXT_PUBLIC_SUPABASE_ANON_KEY=<from `supabase status`>
#   SUPABASE_SERVICE_ROLE_KEY=<from `supabase status`>
#   AI_MOCK=1
#   CRON_SECRET=dev-secret
#   NEXT_PUBLIC_SITE_URL=http://localhost:3000

npm run dev                # http://localhost:3000
```

## Demo world

```powershell
npm run seed:demo          # seeds demo.owner@homeos.demo / demo.tenant@homeos.demo
```

Then use the "Try the live demo" card on `/login` (or the printed credentials).

Notes:

- Needs **Node 22.18+ or 23.6+** — the script runs `supabase/seed/run-seed.ts`
  through Node's native TypeScript execution (`supabase/seed/register.mjs`
  supplies the `@/*` alias and `.ts` resolution), so the seeder imports the
  same date arithmetic, AI fixtures and admin client the app uses.
- Needs `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`; the script
  loads `.env` then `.env.local` itself.
- It is a **reset**, not an append: it deletes every `is_demo` row and the demo
  storage prefix first, so running it twice leaves one world, not two.
- Passwords come from `DEMO_OWNER_PASSWORD` / `DEMO_TENANT_PASSWORD`, defaulting
  to `homeos-demo-owner` / `homeos-demo-tenant`. They are printed on the login
  page on purpose.
- The same routine runs nightly from `GET /api/cron/daily` (duty 5) and on
  demand from `POST /api/demo/reset` with the `CRON_SECRET` bearer token. The
  cron only *maintains* a world somebody seeded; it never creates one.

## Everyday commands

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server (Turbopack) |
| `npm run typecheck && npm run lint` | Static checks |
| `npm run test` | Vitest (unit) |
| `npm run test:rls` | RLS matrix vs local Supabase (must be green before any migration merges) |
| `npx playwright test` | E2E smoke (`AI_MOCK=1`) |
| `supabase gen types typescript --local > lib/db/database.types.ts` | Regenerate DB types (commit the diff) |
| `supabase db reset` | Reapply migrations + seed from scratch |
| `supabase functions serve process-extraction-job` | Run the extraction Edge Function locally |

## Real AI locally (optional)

Set `AI_MOCK=0` and `ANTHROPIC_API_KEY=<key>` in `.env.local`, and for the Edge Function:
`supabase secrets set ANTHROPIC_API_KEY=<key>` (or pass via `--env-file` to `functions serve`).

## Deploy (portfolio target)

- **Vercel**: import repo → set env vars (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `RESEND_API_KEY`, `VAPID_*`, `CRON_SECRET`, `NEXT_PUBLIC_SITE_URL`) → Vercel Cron: daily `GET /api/cron/daily`.
- **Supabase**: create project → `supabase link` → `supabase db push` → `supabase functions deploy process-extraction-job` → configure Google OAuth redirect URLs (+ Vercel preview wildcard) → install the Resend integration.
- The daily cron keeps the free-tier project from pausing; upgrade Supabase to Pro before circulating the demo link widely.
