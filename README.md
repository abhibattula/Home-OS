# HomeOS

**One app for your home and rentals.**

Most property software picks a side: landlord tools ignore the house you live
in, home-management apps have no idea what a lease is. HomeOS does both — with
AI that reads your lease and cites the page it got each number from, and triages
a maintenance photo before you have opened it.

> 📖 **[USER_MANUAL.md](USER_MANUAL.md)** — design, architecture, how it works,
> and how to run it. Start there.

---

## Quick start

**Double-click `launcher.bat`** — choose **3** for first-time setup, then **1**
to start. The browser opens by itself.

<details>
<summary>Or run it by hand</summary>

```powershell
npm install

npx supabase start          # needs Docker; prints your keys
npx supabase db reset       # applies migrations

Copy-Item .env.example .env.local
# paste the printed anon + service_role keys into .env.local

npm run dev                 # http://localhost:3000
```
</details>

Node.js 20+ is required. Docker Desktop is needed for sign-in and saved data —
without it every page still renders, so you can see the whole design.
Run `.\launcher.bat doctor` to check what is installed.

### The demo world

```powershell
npm run seed:demo           # needs Node 22.18+ or 23.6+ (it runs TypeScript directly)
```

That builds a furnished family home and a two-unit rental — tenants, an
extracted lease, maintenance history with chat, a year of finances, live
reminders — with every date computed relative to the moment it runs. Then use
the **Try the live demo** card on `/login`, as the owner or as the tenant. The
credentials are printed on that card, and the nightly cron rebuilds the world
so nothing anyone does to it lasts past the morning.

---

## What it does

| | |
|---|---|
| **Two modes, one app** | Properties are **Home** (rooms, appliances, warranties) or **Rental** (units, tenants, leases) — same dashboard, same tooling |
| **Roles that mean something** | Owner, manager, tenant, family, contractor — each with a genuinely scoped experience, enforced by the database itself |
| **AI lease extraction** | Upload a PDF; every extracted field arrives with a quoted passage and page number to review before it is saved |
| **AI maintenance triage** | Photo plus description in, category / urgency / likely cause / first steps out |
| **Money that adds up** | Expenses and income per property, category reports, CSV export for your accountant |
| **One calendar** | Rent due, lease ends, warranty expiries, upkeep schedules, tasks — with email and push reminders |
| **An assistant with a leash** | Answers from your own data; anything that writes requires your explicit approval |

---

## How it is built

Next.js 16 · React 19 · TypeScript · Tailwind v4 · shadcn/ui · Supabase
(Postgres, Auth, Storage, Realtime) · Claude · Resend · Vercel

**Row-Level Security is the authorization layer.** Every query runs through a
session-scoped client, and Postgres policies decide what comes back — so a bug
in application code cannot leak another tenant's data. The AI assistant's tools
use the same scoped client, which means prompt injection cannot cross the
boundary either. The service-role key is importable from exactly one file.

See [USER_MANUAL.md §3](USER_MANUAL.md#3-architecture) for the full picture,
including why extraction runs as a background job and why it takes two passes.

---

## Status

| Milestone | |
|---|---|
| M0 Foundation, tooling, deploy skeleton | ✅ |
| M1 Auth, properties, membership, RLS core | ✅ |
| M2 Units, leases, appliances, documents, money | ✅ |
| M3 AI extraction pipeline | ✅ |
| M4 Maintenance, triage, realtime chat | ✅ |
| M5 Calendar, tasks, reminders | ✅ |
| M6 AI assistant | ✅ |
| M7 Demo mode and seed | ✅ |
| M8 Landing page, PWA, polish | ✅ |

Every MVP module is built: authentication, properties in both modes, units and
rooms, leases with overlap protection, role-based invitations, appliances with
warranty and age tracking, the documents vault, expenses and income with charts
and CSV export, AI lease extraction with page-anchored citations, maintenance
with photo triage and live chat, the unified calendar with email and push
reminders, the tool-using assistant with approval gates, one-click demo mode,
and the marketing landing page — all over a complete database security layer.

**The authorization model is tested without Docker.** `npm test` applies all
ten migrations to a real PostgreSQL engine (PGlite — Postgres compiled to
WebAssembly) and queries as each role the way PostgREST does: 24 tables, 95
policies, 24 assertions covering unit-scoped tenants, owner-only finances, and
the guarantee that a tenant cannot close their own maintenance request. The
suite is known to fail when a policy is weakened.

**Still unproven:** the full-stack matrix (PostgREST, GoTrue, storage and
Realtime policies), the stateful end-to-end journeys, and deployment. Those
need `supabase start` and a Vercel account — see
[USER_MANUAL.md §8](USER_MANUAL.md#8-current-status).

---

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no emit |
| `npm run test` | Unit tests |
| `npm run check:sql` | Parse every migration with Postgres's own grammar and diff the hand-authored DB types against it — no database needed |
| `npm run test:rls` | Authorization matrix — skips loudly without a database |
| `npm run e2e` | Playwright journeys (AI mocked) |
| `npm run seed:demo` | Build (or rebuild) the demo world — needs Node 22.18+/23.6+ |

Or `.\launcher.bat check` to run lint, types, tests, and build in sequence.

---

## Documentation

| | |
|---|---|
| [USER_MANUAL.md](USER_MANUAL.md) | Design, architecture, how it works, how to run |
| [specs/001-homeos-mvp/spec.md](specs/001-homeos-mvp/spec.md) | What is being built — 8 user stories, 38 requirements |
| [specs/001-homeos-mvp/plan.md](specs/001-homeos-mvp/plan.md) | Stack, structure, milestones |
| [specs/001-homeos-mvp/data-model.md](specs/001-homeos-mvp/data-model.md) | Tables, enums, RLS strategy |
| [specs/001-homeos-mvp/research.md](specs/001-homeos-mvp/research.md) | Why each decision was made |
| [.specify/memory/constitution.md](.specify/memory/constitution.md) | The five rules governing the build |
