# Implementation Plan: HomeOS MVP — One App for Your Home and Rentals

**Branch**: `001-homeos-mvp` | **Date**: 2026-08-06 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `/specs/001-homeos-mvp/spec.md`

**Note**: Derived from the approved product/architecture plan (research + user decisions, 2026-08-06). See `research.md` for decision records.

## Summary

Build the full HomeOS MVP — combined rental-property management and homeowner life management in one mobile-first installable web app — as a single full-stack Next.js application on Supabase, with Row-Level Security as the authorization layer, Claude-powered document extraction/triage/assistant behind graceful-degradation seams, and a seeded one-click demo world. Delivery proceeds in nine vertical milestones (M0–M8), each ending demoable on the deployed URL.

## Technical Context

**Language/Version**: TypeScript 5.x (strict), Node 22 runtime on Vercel; Deno for the Supabase Edge Function
**Primary Dependencies**: Next.js 16 (App Router, Turbopack), React 19, Tailwind CSS v4, shadcn/ui, `@supabase/supabase-js` + `@supabase/ssr`, Vercel AI SDK 6 (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/react`) for the assistant, `@anthropic-ai/sdk` (Edge Function extraction), Zod, Resend + React Email, `web-push`, Recharts, `browser-image-compression`; exact versions pinned in M0
**Storage**: Supabase Postgres (RLS everywhere; money in integer cents; UUID PKs) + Supabase Storage (private `property-files` bucket, public `avatars`) + Supabase Realtime (Broadcast for chat, `postgres_changes` for job status)
**Testing**: Vitest (lib logic: validators, recurrence/date math, report aggregation, CSV, AI schema parsing) • RLS matrix suite vs local Supabase (role × table × verb — mandatory, per Constitution P5) • Playwright smoke flows with `AI_MOCK=1`
**Target Platform**: Responsive web, mobile-first, installable PWA; deployed on Vercel Hobby + Supabase Free
**Project Type**: Web application — single full-stack Next.js project at repo root
**Performance Goals**: Dashboard interactive < 2s on 4G; chat delivery < 2s; triage suggestion < 10s; Lighthouse ≥ 90 (perf + a11y, mobile) on landing and dashboard
**Constraints**: Vercel Hobby 10s function cap (→ async extraction via Edge Function; streaming chat), daily-only cron (one cron carries keep-warm/materializer/reminders/demo-reset); Supabase Free 7-day pause (keep-warm), 500 MB DB, 1 GB storage (client-side image resize ~1600px WebP, 10 MB PDF cap); AI must be mockable (`AI_MOCK=1`) and optional-on-failure
**Scale/Scope**: Portfolio scale — tens of users, 2 seeded demo properties, ~25 tables, ~40 screens/routes across dashboard + portal

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| # | Principle | Evaluation | Status |
|---|---|---|---|
| I | RLS is the security boundary | All user-facing reads/writes and every assistant tool use the caller's RLS-scoped client; `private.has_property_role` is the single authorization function; service role confined to cron, seeder, Edge Function, invitation acceptance (`lib/supabase/admin.ts` is the only import site). JWT claims (`is_demo`, `default_property_id`) are UI hints only. | ✅ PASS |
| II | Vertical demoable slices | M0–M8 each end demoable on the deployed URL (table in Milestones section); cut-lines pre-agreed (doc Q&A→summary-only, push→email-only) degrade polish, never the demo story. | ✅ PASS |
| III | AI degrades gracefully | Extraction is review-and-accept (never auto-writes); triage failure leaves the request usable with retry; assistant write-tools gated by `needsApproval`; `AI_MOCK=1` mocks all models for dev/e2e. | ✅ PASS |
| IV | Free-tier discipline | Extraction (multi-pass, >8s) runs in the Supabase Edge Function via `extraction_jobs`; images client-resized before upload; PDF ≤ 10 MB in validators + bucket limit; single daily cron. | ✅ PASS |
| V | Pragmatic testing | Vitest for lib logic; RLS matrix suite starts in M1 and grows with every table (must-not-skip); Playwright smoke with AI mocked; tests land with their feature. | ✅ PASS |

**Post-design re-check (after Phase 1)**: data-model.md places every table behind the membership-function policy pattern with trigger-based column protection; contracts route all AI through `lib/ai` seams with mock switches; no violations introduced. ✅ PASS — Complexity Tracking not required.

## Project Structure

### Documentation (this feature)

```text
specs/001-homeos-mvp/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output (/speckit.plan command)
├── data-model.md        # Phase 1 output (/speckit.plan command)
├── quickstart.md        # Phase 1 output (/speckit.plan command)
├── contracts/           # Phase 1 output (/speckit.plan command)
│   ├── api-routes.md    # Pages + API route surface, auth expectations
│   └── ai-schemas.md    # Extraction/triage/assistant tool contracts
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
app/
├── (marketing)/page.tsx            # Landing (M8)
├── (auth)/login/ signup/ forgot-password/  + auth/callback/route.ts
├── (dashboard)/                    # Owner/manager shell: sidebar + property switcher
│   ├── dashboard/page.tsx          # Cross-property overview
│   ├── properties/[propertyId]/    # overview, units/, rooms/, leases/[leaseId](+review/),
│   │                               # maintenance/[requestId], appliances/[applianceId],
│   │                               # documents/[documentId], expenses/(+reports/),
│   │                               # messages/[threadId], settings/
│   ├── calendar/ tasks/ notifications/ assistant/ settings/
├── (portal)/portal/[propertyId]/   # Tenant/family/contractor shell:
│                                   # overview, maintenance/, lease/, messages/[threadId]
├── api/
│   ├── ai/chat/route.ts            # ToolLoopAgent streaming (maxDuration 60)
│   ├── ai/triage/route.ts          # Haiku triage (sync)
│   ├── documents/[id]/qa/route.ts  # Doc Q&A
│   ├── cron/daily/route.ts         # keep-warm + materializer + reminders + demo reset
│   ├── demo/login/route.ts         # One-click demo sign-in
│   ├── demo/reset/route.ts         # CRON_SECRET-guarded manual reset
│   └── export/expenses/route.ts    # CSV export
├── manifest.ts                     # PWA manifest
└── layout.tsx / globals.css
components/
├── ui/                             # shadcn/ui (generated, themed)
├── layout/                         # AppSidebar, BottomTabBar, PropertySwitcher, NotificationBell
└── features/                       # properties/ leases/ maintenance/ appliances/ documents/
                                    # expenses/ calendar/ messaging/ assistant/ demo/
lib/
├── supabase/                       # client.ts, server.ts (RLS-scoped), middleware.ts,
│                                   # admin.ts (service role: cron/seed/EdgeFn/invites ONLY)
├── db/                             # typed query helpers per module + database.types.ts (generated)
├── ai/                             # models.ts (ids + AI_MOCK), schemas/, prompts/, tools/
├── validators/                     # Zod — shared by forms AND assistant tools
├── email/ push/ utils/             # react-email templates; web-push; dates/money/recurrence/csv
supabase/
├── config.toml
├── migrations/                     # 0001_core.sql … numbered per milestone
├── functions/process-extraction-job/index.ts   # Deno Edge Function (async AI)
└── seed/seed-demo.ts + fixtures/   # sample lease.pdf, photos
middleware.ts                       # Session refresh + route protection
public/                             # icons, sw.js, demo assets
tests/
├── unit/                           # Vitest
├── rls/                            # RLS matrix vs local Supabase
└── e2e/                            # Playwright smoke
```

**Structure Decision**: Single full-stack Next.js project at repo root (Option 1). Next.js App Router serves pages, server actions, and API routes from one codebase; Supabase is a managed backend, not a second project. The only out-of-tree runtime is the Deno Edge Function under `supabase/functions/`, colocated with migrations.

## Milestones (delivery order)

| # | Milestone | Size | Demoable at end |
|---|---|---|---|
| M0 | Foundation & deploy skeleton | S | Deployed URL renders shell; lint/typecheck/test pass |
| M1 | Auth, properties, membership, RLS core | L | Invite tenant → portal only; RLS matrix green |
| M2 | Core CRUD (units/rooms, leases, appliances, documents, expenses) | L | Fully usable manual property manager |
| M3 | Async AI pipeline (extraction, summary, Q&A) | L | Lease PDF → live job → cited review → Accept |
| M4 | Maintenance + triage + realtime messaging | L | Photo submit → triage card → assign → live chat |
| M5 | Calendar, tasks, notifications | M | Calendar alive; email + push actually arrive |
| M6 | AI assistant (ToolLoopAgent + approvals) | M | Data Q&A + approved request creation |
| M7 | Demo mode + seed | M | One click → populated 2-property world |
| M8 | Landing page, PWA, polish | M | Portfolio artifact end-to-end on a phone |

UI-heavy milestones begin with the `/impeccable` design workflow under the approved "well-kept house at golden hour" direction (warm plaster / espresso ink / cedar-green accent / brass details; Bricolage Grotesque + Schibsted Grotesk; floor-plan property-card signature; staggered "lights-on" load moment respecting `prefers-reduced-motion`).

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

No violations — table intentionally empty.
