# HomeOS

One app for your home and rentals. Built with Next.js 16 + Supabase; see
`specs/001-homeos-mvp/` for the spec, plan, and task list.

## Local development

Full instructions: `specs/001-homeos-mvp/quickstart.md`.

```powershell
npm install

# Local Supabase stack (Postgres + Auth + Storage + Realtime; Studio at
# http://localhost:54323). Requires Docker Desktop and the Supabase CLI
# (`npm i -g supabase`, or use `npx supabase`).
supabase start
supabase db reset          # applies migrations + local seed

Copy-Item .env.example .env.local
# fill NEXT_PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY from `supabase status`

npm run dev                # http://localhost:3000
```

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | Vitest unit suite |
| `npm run test:rls` | RLS matrix vs local Supabase |
| `npm run e2e` | Playwright smoke (`AI_MOCK=1`) |
