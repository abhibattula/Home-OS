# HomeOS — User Manual

**One app for your home and rentals.**

This manual explains what HomeOS is, how it is designed, how it is built, how it
works, and how to run it. If you only want to start the app, jump to
[Running the app](#5-running-the-app) — or just double-click `launcher.bat`.

---

## Contents

1. [What HomeOS is](#1-what-homeos-is)
2. [Design](#2-design)
3. [Architecture](#3-architecture)
4. [How the app works](#4-how-the-app-works)
5. [Running the app](#5-running-the-app)
6. [Project structure](#6-project-structure)
7. [Development workflow](#7-development-workflow)
8. [Current status](#8-current-status)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. What HomeOS is

HomeOS manages **both sides of property ownership in one place**: the home you
live in, and the property you rent out.

Every existing tool picks a side. Landlord software (Avail, TurboTenant, Stessa,
RentRedi) ignores your own house entirely. Home-management apps (HomeZada,
Dwellin) have no concept of a tenant or a lease. The person who owns a home *and*
rents out a duplex — increasingly common, and the majority of landlords own ten
units or fewer — ends up running two products and a spreadsheet.

HomeOS is one product for that person, with three things the small-landlord
market does not currently offer:

| | |
|---|---|
| **Both modes, one app** | A property is either **Home mode** (rooms and zones) or **Rental mode** (units and tenants). Both live on the same dashboard with the same maintenance, documents, and money tooling. |
| **AI that reads your paperwork** | Upload a lease PDF and the key terms are extracted with a **quoted citation and page number for every field**, which you review and accept. Warranty documents work the same way. No small-landlord tool does this today. |
| **AI that triages problems** | A tenant photographs a leak; the app suggests category, urgency, likely cause, and first steps before you have even opened it. |

Everything works without AI. If the model is unavailable, the record is still
created and every module remains fully usable — AI adds speed, never a
dependency.

---

## 2. Design

### 2.1 The direction

**"A well-kept house at golden hour."**

The brief was warmth and quiet competence — the opposite of the cold blue
dashboards this category defaults to. The design deliberately avoids two
well-worn looks: proptech corporate blue, and the cream-plus-serif-plus-terracotta
aesthetic that most AI-generated interfaces converge on.

### 2.2 Colour

| Token | Value | Role |
|---|---|---|
| Plaster | `#FAF7F1` | Page background — warm, soft, not white |
| Espresso | `#221B14` | Text and structure |
| **Cedar** | `#2F5D50` | The single confident accent: actions, focus, Rental mode |
| Brass | `#C9A227` | Reserved for keys, badges, Home mode |
| Clay | warm red-brown | Warnings and destructive actions |

**Colour carries meaning, not decoration.** Mode is encoded as tint: Home-mode
surfaces take a faint brass cast, Rental-mode a faint cedar one. You can tell
which world you are in before reading a word.

### 2.3 Typography

- **Bricolage Grotesque** — display and headings. Characterful and slightly
  quirky; specifically not Inter, Roboto, or Geist.
- **Schibsted Grotesk** — body text. Clean, high legibility at small sizes.
- Money and dates use **tabular figures** so columns align.

### 2.4 Signature element

**Floor-plan property cards.** Each property card carries a minimal
architectural line drawing generated from its actual rooms or units, so the
dashboard reads like a drafting table of the places you own. On load, the cards
light up in a brief stagger — like windows at dusk. This is the entire "boldness
budget"; everything around it stays quiet and disciplined. The animation
respects `prefers-reduced-motion`.

### 2.5 Interaction rules

- **Mobile first.** Bottom tab bar on phones (Home / Properties / Tasks /
  Messages / More), sidebar on desktop. Everything works at 360px.
- Swipe actions on list rows; pull-to-refresh on lists.
- Empty states are invitations to act, never dead ends.
- Visible keyboard focus everywhere; targets sized for thumbs.

---

## 3. Architecture

### 3.1 Stack

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js 16** (App Router) + React 19 + TypeScript | One codebase for UI, server actions, and API routes |
| Styling | **Tailwind CSS v4** + shadcn/ui | Highest polish-per-hour; components are owned source, not a dependency |
| Database | **Supabase Postgres** | Genuinely relational domain, and Row-Level Security fits the multi-role problem exactly |
| Auth | Supabase Auth (email/password + Google) | Sessions, OAuth, and password reset without hand-rolling |
| Files | Supabase Storage (private buckets) | Access-controlled documents and photos |
| Live updates | Supabase Realtime | Chat delivery and background-job status |
| AI | **Claude** (`claude-opus-5`, `claude-haiku-4-5`) | Native PDF reading with citations; strong tool use |
| Email | Resend | Invitations and reminders |
| Hosting | Vercel + Supabase (free tiers) | Zero-cost portfolio deployment |

### 3.2 The security model — read this one

**Row-Level Security is the authorization layer**, not a convenience on top of
application checks. This is the single most important design decision in the
project.

Every table has Postgres policies. Every user-facing query runs through a client
scoped to the caller's session. A missed check in application code cannot leak
data, because the database itself refuses to return rows the caller has no claim
to.

It works like this:

```
property_members  (property_id, user_id, role, unit_id, status)
        │
        └── private.has_property_role(property_id, roles[])
                     │
                     └── every RLS policy on every table calls this
```

- `property_members` is the **authorization spine**. One row per person per
  property, carrying their role and — for tenants — the specific unit they are
  scoped to.
- `private.has_property_role(...)` is a `SECURITY DEFINER` function living in a
  `private` schema, so it is callable from policies but never exposed through the
  API. It is the *only* place membership is interpreted.
- Policies compose from one pattern: members read, owners and managers write,
  tenants are additionally narrowed to their own unit, and money is
  owner/manager-only.

Two subtleties that were handled deliberately:

1. **Role claims are never trusted for authorization.** The access token carries
   `is_demo` and a default property for UI routing only. JWT claims go stale
   until the token refreshes — so if you remove someone's access, a
   claims-based check would keep letting them in for up to an hour. Membership
   is therefore read from the database on every query.
2. **Column protection uses triggers, not grants.** Postgres column privileges
   are per *database* role, so they cannot distinguish an owner from a tenant —
   both are `authenticated`. Instead, `BEFORE UPDATE` triggers reject changes to
   protected columns (a maintenance request's status, a lease's financial terms)
   unless the caller holds the right property role. A tenant can edit their
   request's description but cannot mark it complete.

The service-role key — which bypasses RLS entirely — is importable from exactly
one file (`lib/supabase/admin.ts`) and used by exactly four things: the cron job,
the demo seeder, the background AI worker, and invitation acceptance (where the
invitee has no membership yet, by definition).

**The AI assistant obeys the same boundary.** Its tools query through the
caller's own session client. Even if a malicious lease PDF tried to hijack the
model, the database would still refuse to hand over another user's data.

### 3.3 Working around the platform limits

The free hosting tier shapes two design decisions:

**Serverless functions time out at 10 seconds.** Multi-pass PDF extraction takes
far longer, so it cannot run inline. Instead:

```
upload → insert extraction_jobs row (queued) → fire-and-forget →
   Supabase Edge Function (minutes of budget) → Claude, two passes →
      write result + status → Realtime pushes status to the browser →
         user reviews cited fields → accepts → lease is populated
```

The interface stays responsive, progress is visible live, and a daily sweep
re-runs anything that got stuck. Maintenance triage stays synchronous because it
is fast enough; chat streams so it never hits the ceiling.

**The database sleeps after seven idle days.** A single daily cron job carries
four duties at once: ping the database awake, materialize recurring tasks,
generate reminders, and reset the demo world.

### 3.4 Why AI extraction takes two passes

Claude can return either a strict JSON structure *or* citations grounding its
answer in the source document — but the API rejects both in one request. Since
"trust me" extraction is useless for a legal document, HomeOS runs:

1. **Pass one** — structured extraction: every field with a value and a
   confidence level.
2. **Pass two** — citation-grounded verification: re-read the document, confirm
   or correct each field, and attach the exact quoted passage and page number.

The result is a review screen where every extracted number can be traced to the
sentence it came from. Nothing is written to your lease until you accept it.

---

## 4. How the app works

### 4.1 Roles

| Role | Sees |
|---|---|
| **Owner** | Everything for their properties, including finances |
| **Manager** | Same as owner, minus ownership transfer and deletion |
| **Tenant** | A portal scoped to *their unit*: their lease, their maintenance requests, their messages. Never finances, never other units |
| **Family** | Shared home information: tasks, appliances, shared documents |
| **Contractor** | Only the jobs assigned to them, and the conversation about those jobs |

One account can hold different roles on different properties — owner of your
home, tenant of somewhere else — with no leakage between them.

### 4.2 The two experiences

- **Dashboard** (`/dashboard`) — owners and managers. Sidebar on desktop,
  bottom tabs on mobile, property switcher, full module access.
- **Portal** (`/portal/[propertyId]`) — tenants, family, contractors. A
  deliberately smaller surface: what is mine, what do I owe, what did I report,
  what was said.

The router sends people to the right one automatically after sign-in.

### 4.3 The modules

| Module | What it does |
|---|---|
| **Properties** | Home or Rental mode; rooms/zones or units; address and cover photo |
| **Leases** | Terms, tenants (who need not have accounts), rent and due day, deposit, late fees, policies. Overlapping active leases on one unit are rejected by the database |
| **Maintenance** | Report with photos → AI triage → assign to a member or a contractor → status through to completion, with a live chat thread per request |
| **Appliances** | Inventory with model and serial, purchase date, expected lifespan → age alerts; warranties with coverage windows; recurring upkeep schedules |
| **Documents** | Private vault with categories, AI summaries, and question-answering grounded in the document. Files are reachable only via short-lived signed links |
| **Money** | Expenses and income per property, categorized, with receipts and recurrence; reports by category and income-vs-expense; CSV export for your accountant |
| **Calendar** | One view of rent due, lease ends, warranty expiries, upkeep schedules, and tasks — with reminders by in-app notification, email, and device push |
| **Assistant** | Chat that answers from *your* data ("how much did I spend on plumbing this year?") and can draft messages or create records — but only after you explicitly approve the action |

### 4.4 A typical flow

1. A tenant opens the portal, photographs a leaking pipe, and submits it.
2. Within seconds the request carries a suggestion: *plumbing, high urgency,
   likely a failed supply-line washer, shut the valve under the sink first.*
3. The owner is notified, accepts the category, and assigns their plumber.
4. Everyone talks in the request thread; messages appear live on both sides.
5. Marking it complete records the cost as an expense, which lands in the
   report, which the assistant can then answer questions about.

---

## 5. Running the app

### 5.1 The easy way

**Double-click `launcher.bat`.**

```
  ==========================================================
     HomeOS  -  One app for your home and rentals
  ==========================================================

    [1]  Start the app                 (dev server)
    [2]  Start the local database      (Supabase + Docker)
    [3]  First-time setup              (install + .env.local)
    [4]  Run all checks                (lint, types, tests, build)
    [5]  Production build and serve
    [6]  Doctor                        (what is installed?)
    [7]  Stop the local database
    [0]  Exit
```

**First time:** choose **3** (installs dependencies, creates `.env.local`), then
**1** to start. The browser opens by itself.

The launcher also runs non-interactively for scripts:

```powershell
.\launcher.bat start     # install if needed, then run
.\launcher.bat db        # start the local database
.\launcher.bat check     # lint + typecheck + tests + build
.\launcher.bat doctor    # report what is and is not installed
.\launcher.bat stop      # stop the local database
```

### 5.2 What you need

| | Required for | Get it |
|---|---|---|
| **Node.js 20+** | Everything | <https://nodejs.org/> |
| **Docker Desktop** | Sign-in and saved data | <https://www.docker.com/products/docker-desktop/> |
| Anthropic API key | Real AI (mocked otherwise) | <https://console.anthropic.com/> |
| Resend API key | Real invitation emails | <https://resend.com/> |

**Without Docker the app still runs** — every page renders and the design is
fully visible — but there is no database, so you cannot sign in or save
anything. Option **6** (Doctor) tells you exactly what is missing.

### 5.3 Running it by hand

```powershell
npm install

# Local database — needs Docker running
npx supabase start          # first run downloads images; prints your keys
npx supabase db reset       # applies the migrations

Copy-Item .env.example .env.local
# paste the anon key and service_role key printed by `supabase start`

npm run dev                 # http://localhost:3000
```

Supabase Studio — a browser UI for the database — runs at
<http://localhost:54323>.

### 5.4 The demo world

```powershell
npm run seed:demo
```

Builds a complete, furnished world so you can look at every screen without
typing anything in: a family home (six rooms, eight appliances, a furnace two
years past its expected life, a warranty about to lapse, a year of household
bills) and a two-unit rental (a tenant, an extracted lease with its original
PDF, a lease ending in six weeks, live and closed maintenance with AI triage
and real conversations, a year of rent and expenses, a contractor).

Every date is computed from the moment the seeder runs, so the calendar is
never stale. Sign in from the **Try the live demo** card on `/login` — as the
owner, or as the tenant to see the portal. The credentials are printed on that
card; the accounts are shared, so they cannot change their own name or
password.

It is a *reset*, not an append: it removes everything marked as demo data
first, so running it twice leaves one world. The same routine runs nightly
from the scheduled job, and on demand from `POST /api/demo/reset` with the
`CRON_SECRET` bearer token.

Requires Node 22.18+ or 23.6+ — the script runs TypeScript directly so it can
share the app's own date arithmetic and AI fixtures.

### 5.5 Configuration

`.env.local` controls everything:

| Variable | Meaning |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Database URL (`http://127.0.0.1:54321` locally) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public key — safe in the browser, constrained by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **Bypasses all security.** Server-only, never exposed to the browser |
| `AI_MOCK` | `1` uses fixtures — no API key or spending needed. `0` calls Claude |
| `ANTHROPIC_API_KEY` | Required only when `AI_MOCK=0` |
| `CRON_SECRET` | Guards the scheduled-job endpoint and `POST /api/demo/reset` |
| `DEMO_OWNER_PASSWORD` / `DEMO_TENANT_PASSWORD` | Optional. Override the demo passwords the seeder writes and the login card prints (defaults: `homeos-demo-owner` / `homeos-demo-tenant`) |
| `RESEND_API_KEY` | Optional. Without it, invitations show a copyable link instead of emailing, and reminder emails are skipped |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Optional. Web-push key pair (`npx web-push generate-vapid-keys`). Without them the Settings toggle says push is not configured and only in-app notifications are delivered |
| `VAPID_SUBJECT` | Optional. The `mailto:`/`https:` contact a push service can use to reach you |
| `NEXT_PUBLIC_SITE_URL` | Used to build links in emails |
| `NEXT_PUBLIC_REPO_URL` | Optional. Where the source lives. Set it and the landing page footer links its document list; unset, the same documents are listed with their repository paths |

### 5.6 Deploying

1. **Supabase** — create a project, then `npx supabase link` and
   `npx supabase db push` to apply migrations.
2. **Vercel** — import the repository, set the same environment variables, and
   deploy. `vercel.json` already registers the daily cron job.
3. Add your deployed URL to Supabase's OAuth redirect allow-list.

---

## 6. Project structure

```
app/
  (marketing)/        Public landing page
  (auth)/             Sign-in, sign-up, password reset, invitation acceptance
  (dashboard)/        Owner and manager experience
  (portal)/           Tenant, family, and contractor experience
  api/                Chat streaming, triage, CSV export, cron, demo login

components/
  ui/                 shadcn/ui primitives, themed to the palette
  layout/             Sidebar, bottom tabs, property switcher, user menu
  features/           One folder per module

lib/
  supabase/           client (browser) · server (RLS-scoped) · admin (service role)
  db/                 Typed queries and server actions, one file per module
  ai/                 Model constants, schemas, prompts, assistant tools
  validators/         Zod schemas shared by forms AND assistant tools
  email/  utils/      Templates; money, dates, CSV, uploads

supabase/
  migrations/         Numbered SQL — the schema and every RLS policy
  functions/          Edge Function for background AI extraction
  seed/               Demo world generator

tests/
  unit/               Logic: validators, money, dates, reports
  rls/                Authorization matrix — the must-not-skip suite
  e2e/                Playwright journeys with AI mocked

specs/001-homeos-mvp/ Specification, plan, data model, contracts, task list
```

**One detail worth noting:** `lib/validators/` is shared by the forms *and* the
AI assistant's tools. When the assistant creates a maintenance request, its
input passes through the exact same validation as a human filling in the form —
so there is no second, weaker path into the database.

---

## 7. Development workflow

The project is built with [Spec Kit](https://github.com/github/spec-kit): a
specification, then a plan, then a task list, then implementation — each stage
committed before the next begins. Everything lives in
`specs/001-homeos-mvp/`:

| File | Contents |
|---|---|
| `spec.md` | What is being built, in user terms: 8 user stories, 38 requirements |
| `plan.md` | How it is being built: stack, structure, milestones |
| `research.md` | Why each choice was made, and what was rejected |
| `data-model.md` | Every table, enum, and RLS policy |
| `contracts/` | Route surface and AI schemas |
| `tasks.md` | 87 ordered, executable tasks |

`.specify/memory/constitution.md` holds five rules that govern the whole build:
RLS is the security boundary; every milestone ends demoable; AI degrades
gracefully; respect the free tier; test the authorization matrix without
exception.

### Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no emit |
| `npm run test` | Unit tests |
| `npm run test:rls` | Authorization matrix (needs a running database) |
| `npm run e2e` | Playwright journeys |

The RLS suite **skips loudly with a warning** when no database is reachable
rather than passing silently. A green run with no database is not a green run.

---

## 8. Current status

| Milestone | State |
|---|---|
| **M0** Foundation, tooling, deploy skeleton | ✅ Complete |
| **M1** Auth, properties, membership, RLS core | ✅ Complete |
| **M2** Units, leases, appliances, documents, money | ✅ Complete |
| **M3** AI extraction pipeline | ✅ Complete |
| **M4** Maintenance, triage, live chat | ✅ Complete |
| **M5** Calendar, tasks, reminders | ✅ Complete |
| **M6** AI assistant | ✅ Complete |
| **M7** Demo mode and seed data | ✅ Complete |
| **M8** Landing page, PWA, polish | ✅ Complete |

**Built:** sign-up and sign-in (password and Google); Home and Rental properties
with units or rooms; leases with tenants, status transitions, and
database-enforced overlap protection; role-based invitations and member
management; appliance inventory with age and warranty-status tracking, plus
warranties and recurring upkeep schedules; a documents vault with client-side
image compression and signed-URL-only access; expenses and income with category
charts and CSV export; the contractors phonebook; two-pass AI lease and warranty
extraction with page-anchored citations and human review; maintenance requests
with photo triage, assignment workflow, and live chat; the unified calendar with
a daily engine generating recurring tasks and rent, renewal, warranty, and
appliance-age reminders across in-app, email, and push; the tool-using assistant
with approval gates on every write; one-click demo mode with a seeded
two-property world; and the marketing landing page.

### What has been proven, and how

No Docker has been available in the build environment, so for most of this
project the database layer was unverified. That has been closed as far as it
can be without the full stack, using **PostgreSQL compiled to WebAssembly**
(PGlite) — a real Postgres engine running in-process:

| | |
|---|---|
| **The migrations apply.** | All ten, in order, against a real engine: 24 tables, 95 policies, 16 triggers. Not parsed — *executed*. |
| **The policies do what the data model claims.** | `tests/rls/policies.test.ts` seeds a property with a member in every role, then queries as each one the way PostgREST does (`set role authenticated` plus the JWT claim GUC `auth.uid()` reads). 24 assertions, all passing, in `npm test`. |
| **The hand-authored types match the schema.** | `npm run check:sql` rebuilds the real schema from the migrations' parse trees and diffs it against `database.types.ts`. Zero drift across 24 tables. |

Those tests are known to fail when they should: weakening the expenses policy
to `using (true)` was tried, and four assertions failed immediately, including
for a user with no membership at all. A check that has never failed is not a
check.

### What is still unproven

1. **The full-stack matrix has not run.** `tests/rls/*.matrix.test.ts` drives
   supabase-js over HTTP and covers what the in-process harness cannot: PostgREST
   request handling, GoTrue tokens, storage-object policies, and Realtime
   authorization. Those files skip loudly without a stack.
2. **The stateful end-to-end journeys have not run.** Only landing and smoke,
   which need no database.
3. **Nothing has been deployed.**

To close all three: install Docker Desktop, then

```powershell
.\launcher.bat db          # supabase start + migrations
npm run seed:demo          # build the demo world
npm run test:rls           # the full-stack matrix
npm run e2e                # the full journey set
```

Deploying to Vercel (task T010) is also outstanding and needs your account.

---

## 9. Troubleshooting

**The launcher says Node.js was not found.**
Install the LTS build from <https://nodejs.org/> and open a new terminal —
`PATH` changes do not reach already-open windows.

**"Docker is installed but not running."**
Start Docker Desktop and wait until it reports *Engine running*, then retry.

**I can see pages but cannot sign in.**
The database is not connected. Run option **2** to start it, paste the printed
keys into `.env.local`, and restart the app.

**`supabase start` is very slow the first time.**
It is downloading container images — several hundred megabytes. Subsequent
starts take seconds.

**Invitation emails never arrive.**
Expected without `RESEND_API_KEY`. The invite dialog shows a copyable link
instead — paste it into a browser to accept.

**AI features return the same canned answers.**
`AI_MOCK=1` is set, which is the default. Set `AI_MOCK=0` and provide
`ANTHROPIC_API_KEY` for real model calls.

**The port is already in use.**
Something else holds port 3000. Close it, or run `npx next dev -p 3001`.

**Tests pass but the RLS suite says "NOT VERIFIED".**
Correct behaviour — the suite refuses to report success without a database.
Start one and rerun.
