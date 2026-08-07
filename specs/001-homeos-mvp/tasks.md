# Tasks: HomeOS MVP — One App for Your Home and Rentals

**Input**: Design documents from `/specs/001-homeos-mvp/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: Requested in spec FR-037 (Vitest lib logic, mandatory RLS matrix, Playwright smoke with `AI_MOCK=1`). Per Constitution P5, tests land in the same phase as their feature — no test-first mandate, but the RLS matrix must be green before a phase's checkpoint counts.

**Organization**: Phases map to milestones — Setup=M0, Foundational=M1 core, then user stories US1→US8 (M1 UI→M8). Single full-stack Next.js app at repo root.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallelizable (different files, no dependency on incomplete tasks)
- **[Story]**: US1–US8 from spec.md; Setup/Foundational/Polish have no story label

---

## Phase 1: Setup (M0 — Foundation & deploy skeleton)

**Purpose**: Running skeleton, local stack, test wiring, deployed shell

- [x] T001 Initialize Next.js 16 + TypeScript + Tailwind v4 app at repo root (pin exact versions in package.json; strict tsconfig; .gitignore; .env.example per quickstart.md)
- [x] T002 Initialize shadcn/ui with base theme tokens (warm plaster/espresso/cedar/brass palette placeholders) in components/ui/ and app/globals.css
- [x] T003 [P] Initialize local Supabase (supabase/config.toml via `supabase init`) and document `supabase start` in README.md
- [x] T004 [P] Create Supabase client helpers: lib/supabase/client.ts (browser), lib/supabase/server.ts (RLS-scoped server), lib/supabase/admin.ts (service role — the only import site), lib/supabase/middleware.ts (session refresh)
- [x] T005 Create root middleware.ts wiring session refresh + route-group protection stubs
- [x] T006 [P] Wire Vitest (vitest.config.ts, tests/unit/smoke.test.ts) and npm scripts: dev/build/lint/typecheck/test/test:rls
- [x] T007 [P] Wire Playwright (playwright.config.ts, tests/e2e/smoke.spec.ts loading /) with AI_MOCK=1 env default
- [x] T008 [P] Create app shell: app/layout.tsx, app/globals.css, placeholder app/(marketing)/page.tsx, empty (auth)/(dashboard)/(portal) group layouts
- [x] T009 Create GET app/api/cron/daily/route.ts skeleton (CRON_SECRET guard, keep-warm DB ping, JSON summary) per contracts/api-routes.md
- [ ] T010 Create Vercel project config (vercel.json cron entry for /api/cron/daily) and deploy; verify deployed shell renders and cron 200s with secret

**Checkpoint**: Deployed URL renders shell; `npm run lint && npm run typecheck && npm run test` pass; local Supabase boots

---

## Phase 2: Foundational (M1 core — schema spine + RLS harness; BLOCKS all stories)

**Purpose**: The authorization spine every story depends on

- [x] T011 Migration supabase/migrations/0001_core.sql: all enums (data-model.md), profiles table + auth.users insert trigger, properties, property_members (UNIQUE property_id,user_id), invitations
- [x] T012 Migration supabase/migrations/0002_authz.sql: private schema, private.has_property_role(uuid, member_role[]) SECURITY DEFINER STABLE, RLS enable + policies for profiles/properties/property_members/invitations per data-model.md §RLS (membership pattern; property_members policies use auth.uid() = user_id — no self-query)
- [x] T013 Migration supabase/migrations/0003_claims_storage.sql: custom access token hook injecting is_demo + default_property_id (app_metadata), storage buckets property-files (private, 10MB limit) + avatars (public) with foldername-based policies
- [x] T014 Generate lib/db/database.types.ts (`supabase gen types typescript --local`) and commit; add lib/db/index.ts typed client re-exports
- [x] T015 [P] Create shared Zod validator base in lib/validators/common.ts (money cents, ISO dates, uuid, enums mirror) + lib/utils/money.ts, lib/utils/dates.ts
- [x] T016 [P] Build RLS test harness in tests/rls/harness.ts (spin users via local service key, run as-user queries) + tests/rls/core.matrix.test.ts covering profiles/properties/property_members/invitations for {owner, manager, tenant, family, contractor, stranger} × {select, insert, update, delete}
- [x] T017 [P] Create lib/ai/models.ts (EXTRACTION_MODEL/ASSISTANT_MODEL='claude-opus-5', TRIAGE_MODEL='claude-haiku-4-5', AI_MOCK switch) with mock plumbing stub in lib/ai/mock.ts

**Checkpoint**: `npm run test:rls` green on core tables — user story implementation may begin

---

## Phase 3: User Story 1 — Set up properties, people, and access (P1) 🎯 MVP

**Goal**: Sign up → create Home/Rental properties → invite roles → scoped experiences
**Independent Test**: Two accounts; A invites B as tenant of one unit; B sees portal only; stranger sees nothing (spec US1)

- [x] T018 [P] [US1] Auth pages: app/(auth)/login/page.tsx, signup/page.tsx, forgot-password/page.tsx with Supabase email/password + Google OAuth buttons and Zod forms
- [x] T019 [P] [US1] OAuth/email code exchange in app/(auth)/auth/callback/route.ts with role-aware redirect (dashboard vs portal) per contracts/api-routes.md
- [x] T020 [US1] Property CRUD: lib/validators/property.ts, lib/db/properties.ts, app/(dashboard)/properties/page.tsx (list + create dialog with mode picker) and app/(dashboard)/properties/[propertyId]/page.tsx (overview shell + tabs)
- [x] T021 [US1] Dashboard shell: app/(dashboard)/layout.tsx (auth guard + membership loader + redirect users with only portal roles), components/layout/AppSidebar.tsx, BottomTabBar.tsx, PropertySwitcher.tsx
- [x] T022 [US1] Portal shell: app/(portal)/portal/[propertyId]/layout.tsx + page.tsx (scoped overview; membership guard)
- [x] T023 [US1] Invitation flow: lib/validators/invitation.ts, server actions in lib/db/invitations.ts (create+email via lib/email/invite.tsx + Resend), accept route app/(auth)/invite/[token]/page.tsx (atomic accept via admin client), member management UI in app/(dashboard)/properties/[propertyId]/settings/page.tsx (list/remove members)
- [x] T024 [P] [US1] Cross-property dashboard: app/(dashboard)/dashboard/page.tsx (property cards grid — placeholder cards until /impeccable pass)
- [x] T025 [P] [US1] Vitest: invitation/property validators in tests/unit/validators.test.ts
- [x] T026 [US1] Extend tests/rls/core.matrix.test.ts: removed member behaves as stranger immediately; tenant unit-scoping asserted
- [x] T027 [US1] Playwright tests/e2e/onboarding.spec.ts: signup → create Home + Rental → invite tenant (mailpit/local capture) → tenant lands portal-only

**Checkpoint**: US1 fully functional — invite flow demoable on deployed URL

---

## Phase 4: User Story 2 — Run properties manually (P1)

**Goal**: Units/rooms, manual leases, appliances+warranties, documents vault, expenses+reports+CSV, contractors
**Independent Test**: Enter a full rental + furnished home with zero AI; report totals match hand computation; CSV opens (spec US2)

- [x] T028 [US2] Migration supabase/migrations/0004_structure.sql: units, rooms, leases (+ overlapping-active-lease exclusion constraint), lease_tenants, contractors + RLS policies (tenant unit-scoping for leases/lease_tenants) + BEFORE UPDATE trigger guarding lease financial columns
- [x] T029 [US2] Migration supabase/migrations/0005_assets_docs_money.sql: appliances, warranties, maintenance_schedules, documents (shared_with_tenants flag), expenses, tasks + RLS policies (expenses/documents owner|manager; shared docs readable by members)
- [x] T030 [US2] Regenerate lib/db/database.types.ts; extend tests/rls/matrix for all new tables (tenant cannot read expenses; tenant reads own-unit lease only; shared doc visible)
- [x] T031 [P] [US2] Units/rooms UI: lib/validators/structure.ts, lib/db/structure.ts, app/(dashboard)/properties/[propertyId]/units/page.tsx and rooms/page.tsx (mode-aware tab)
- [x] T032 [P] [US2] Leases: lib/validators/lease.ts, lib/db/leases.ts, app/(dashboard)/properties/[propertyId]/leases/page.tsx + [leaseId]/page.tsx (manual create/edit, tenants w/o accounts, status transitions, overlap error surfaced)
- [x] T033 [P] [US2] Appliances & warranties: lib/validators/appliance.ts, lib/db/appliances.ts, appliances/page.tsx + [applianceId]/page.tsx (age badge, warranty status, manual upload link, maintenance_schedules CRUD)
- [x] T034 [P] [US2] Documents vault: lib/validators/document.ts, lib/db/documents.ts, lib/utils/upload.ts (browser-image-compression ≤1600px WebP; PDF ≤10MB), documents/page.tsx + [documentId]/page.tsx (signed-URL viewer, categories, share-with-tenants toggle)
- [x] T035 [P] [US2] Expenses & income: lib/validators/expense.ts, lib/db/expenses.ts, expenses/page.tsx (list + quick add + recurrence), expenses/reports/page.tsx (Recharts category + income-vs-expense per period)
- [x] T036 [US2] CSV export GET app/api/export/expenses/route.ts + lib/utils/csv.ts (totals exactly match report)
- [x] T037 [P] [US2] Contractors phonebook: lib/db/contractors.ts + app/(dashboard)/settings/contractors section (CRUD, trade, notes)
- [x] T038 [P] [US2] Portal lease view: app/(portal)/portal/[propertyId]/lease/page.tsx (tenant's own lease + shared docs only)
- [x] T039 [P] [US2] Vitest: report aggregation + CSV + recurrence date math in tests/unit/reports.test.ts, tests/unit/csv.test.ts, tests/unit/recurrence.test.ts
- [x] T040 [US2] Playwright tests/e2e/manual-manager.spec.ts: lease entry → expense entries → report totals → CSV download; tenant cannot see expenses

**Checkpoint**: Fully usable manual property manager on deployed URL

---

## Phase 5: User Story 3 — AI reads the paperwork (P2)

**Goal**: Async lease/warranty extraction with citations, review/accept; doc summary + Q&A
**Independent Test**: Upload fixture lease → live status → cited fields → edit one → accept → lease populated; AI-off path graceful (spec US3)

- [x] T041 [US3] Migration supabase/migrations/0006_jobs.sql: extraction_jobs + RLS (member-visible via document→property), documents.extracted_text/ai_summary already present — add job FK backrefs on leases/warranties; regen types; extend RLS matrix
- [x] T042 [P] [US3] AI schemas: lib/ai/schemas/lease-extraction.ts, warranty-extraction.ts (Cited wrapper per contracts/ai-schemas.md) + JSON-schema generation helper lib/ai/schemas/to-json-schema.ts
- [x] T043 [P] [US3] Prompts: lib/ai/prompts/extraction.ts (pass-1 structured, pass-2 citation verification, doc summary)
- [x] T044 [US3] Edge Function supabase/functions/process-extraction-job/index.ts (Deno + @anthropic-ai/sdk): download PDF → two-pass extraction → result/status/extracted_text writes → attempt/error handling; AI_MOCK fixture path
- [x] T045 [US3] Job orchestration: server action createDocumentWithExtraction in lib/db/extraction.ts (insert document + queued job + fire-and-forget invoke), cron sweep step in app/api/cron/daily/route.ts (stuck >10min re-invoke, attempts ≤3)
- [x] T046 [US3] Review UI: app/(dashboard)/properties/[propertyId]/leases/[leaseId]/review/page.tsx — live status via postgres_changes, per-field value+confidence+quote, edit-before-accept, Accept server action copying to leases/warranties (+extraction_job_id stamp); Retry button on failed jobs
- [x] T047 [P] [US3] Doc summary + Q&A: POST app/api/documents/[id]/qa/route.ts (grounded in extracted_text/ai_summary; "not in document" contract), summary display + ask box in documents/[documentId]/page.tsx
- [x] T048 [P] [US3] Fixtures: supabase/seed/fixtures/sample-lease.pdf + sample-warranty.pdf + matching mock fixtures in lib/ai/mock.ts
- [x] T049 [P] [US3] Vitest: extraction schema parsing/rejection in tests/unit/ai-schemas.test.ts (golden fixtures; unparseable ⇒ failed, record untouched)
- [x] T050 [US3] Playwright tests/e2e/extraction.spec.ts (AI_MOCK): upload → queued→succeeded live → cited review → accept → lease fields populated

**Checkpoint**: Lease PDF → cited review → accepted lease, demoable end-to-end

---

## Phase 6: User Story 4 — Maintenance together (P2)

**Goal**: Requests + photos, sync triage, assignment workflow, realtime chat, unread badges
**Independent Test**: Tenant submits with photos → triage <10s → owner assigns → two-tab live chat; tenant cannot change status (spec US4)

- [x] T051 [US4] Migration supabase/migrations/0007_maintenance_chat.sql: threads, thread_participants, messages, maintenance_requests + RLS (tenant own-unit scope; participant-scoped messages) + BEFORE UPDATE status/assignment trigger (contractor may advance own assignment) + Realtime Broadcast authorization policies; regen types; extend RLS matrix (incl. tenant status-change denial)
- [x] T052 [P] [US4] Triage: lib/ai/schemas/triage.ts + lib/ai/prompts/triage.ts + POST app/api/ai/triage/route.ts (Haiku, images via signed URLs, persists ai_triage + category/priority defaults, emergency → owner notification; failure leaves request usable)
- [x] T053 [US4] Request creation: lib/validators/maintenance.ts, lib/db/maintenance.ts (create request + thread + participants atomically), submit forms in app/(portal)/portal/[propertyId]/maintenance/new/page.tsx and dashboard equivalent (photos via lib/utils/upload.ts)
- [x] T054 [US4] Request management: app/(dashboard)/properties/[propertyId]/maintenance/page.tsx (list/filters) + [requestId]/page.tsx (triage card accept/override, assign member/contractor, status stepper); portal read view app/(portal)/portal/[propertyId]/maintenance/page.tsx + [requestId]
- [x] T055 [US4] Realtime chat: components/features/messaging/Thread.tsx (Broadcast subscribe + history from messages, optimistic send), unread badges via thread_participants.last_read_at in components/layout/NotificationBell.tsx and list rows; wire into request detail + messages/[threadId] pages (dashboard + portal)
- [x] T056 [P] [US4] Vitest: triage schema + priority mapping in tests/unit/triage.test.ts
- [x] T057 [US4] Playwright tests/e2e/maintenance.spec.ts (two contexts): submit w/ photo → triage card (mock) → assign → live message both directions → unread badge increments/clears; tenant status PATCH denied

**Checkpoint**: The leak-photo → triage → assign → chat story is demoable live

---

## Phase 7: User Story 5 — Never miss a date (P2)

**Goal**: Unified calendar, recurring materialization, notification center, email + push delivery
**Independent Test**: Seeded lease/warranty/schedule → calendar correct; cron invoke materializes task + delivers in-app/email/push (spec US5)

- [ ] T058 [US5] Migration supabase/migrations/0008_calendar_notify.sql: notifications, push_subscriptions, calendar_events SECURITY INVOKER view (rent due projection, lease ends, warranty expiries, schedule/task dues); regen types; extend RLS matrix (user_id scoping)
- [ ] T059 [US5] Cron materializer + reminders in app/api/cron/daily/route.ts: idempotent (source,source_id,date) task upsert with catch-up, recurring expenses, rent-due/lease-90-60-30/warranty-expiry/appliance-age alerts → notify() helper in lib/db/notifications.ts (in-app + email + push fan-out, channels independent)
- [ ] T060 [P] [US5] Calendar UI: app/(dashboard)/calendar/page.tsx (month + agenda views over calendar_events, kind filters, property filter)
- [ ] T061 [P] [US5] Tasks UI: lib/validators/task.ts, lib/db/tasks.ts, app/(dashboard)/tasks/page.tsx (CRUD, recurrence, complete/swipe)
- [ ] T062 [P] [US5] Notification center: app/(dashboard)/notifications/page.tsx + bell dropdown (read state, link_path navigation)
- [ ] T063 [US5] Web push: public/sw.js, lib/push/client.ts (subscribe UI in settings) + lib/push/server.ts (web-push VAPID send), wire into notify()
- [ ] T064 [P] [US5] Email digests: lib/email/reminder.tsx react-email template wired into notify()
- [ ] T065 [P] [US5] Vitest: materializer idempotency + catch-up + rent-due projection in tests/unit/materializer.test.ts
- [ ] T066 [US5] Playwright tests/e2e/calendar.spec.ts: seeded dates render; manual cron invoke → task + notification appear

**Checkpoint**: Calendar alive; reminder email + push actually arrive on a real device

---

## Phase 8: User Story 6 — Ask the assistant (P3)

**Goal**: Streaming chat over the caller's own data with approval-gated writes
**Independent Test**: Expense answer matches report to the cent; deny writes nothing / approve creates; unauthorized property refused (spec US6)

- [ ] T067 [US6] Migration supabase/migrations/0009_assistant.sql: assistant_threads, assistant_messages + user_id-scoped RLS; regen types; extend RLS matrix
- [ ] T068 [P] [US6] Read tools in lib/ai/tools/read.ts (8 tools per contracts/ai-schemas.md, all via caller's RLS client)
- [ ] T069 [P] [US6] Write tools in lib/ai/tools/write.ts (4 needsApproval tools reusing lib/validators)
- [ ] T070 [US6] POST app/api/ai/chat/route.ts: AI SDK 6 ToolLoopAgent (stopWhen stepCountIs(8), maxDuration 60), system prompt in lib/ai/prompts/assistant.ts, persistence onFinish, thread rehydration
- [ ] T071 [US6] Chat UI: app/(dashboard)/assistant/page.tsx with useChat streaming, approval cards (approve/deny round-trip), thread list, mock model script in lib/ai/mock.ts
- [ ] T072 [P] [US6] Vitest: tool input validation reuse in tests/unit/assistant-tools.test.ts
- [ ] T073 [US6] Playwright tests/e2e/assistant.spec.ts (AI_MOCK): read answer renders; approval deny → no row; approve → row exists

**Checkpoint**: Assistant answers from real data and creates a request only on approval

---

## Phase 9: User Story 7 — Try it in one click (P3)

**Goal**: Seeded demo world + one-click login + nightly reset
**Independent Test**: Incognito → demo button → populated dashboard; both personas; double reset no duplicates (spec US7)

- [ ] T074 [US7] Seeder supabase/seed/seed-demo.ts (admin client): demo.owner/demo.tenant users (is_demo app_metadata), Maple Craftsman home world + Birchwood Duplex rental world per plan (rooms, appliances+warranty w/ pre-run extraction on fixture PDF, leases incl. one ending +45d, 2 open + 5 historical requests w/ triage + chat, 12mo income/expenses, schedules, contractor) — all dates relative to now(); npm run seed:demo script
- [ ] T075 [US7] Reset routine lib/db/demo-reset.ts (delete by is_demo cascade + storage prefix purge + reseed, idempotent) wired into POST app/api/demo/reset/route.ts (CRON_SECRET) and the daily cron step
- [ ] T076 [US7] One-click login: POST app/api/demo/login/route.ts (server-side signInWithPassword, persona param, IP rate-limit) + "Try the live demo" card on login page + amber demo banner in both shells + credential-change block for is_demo users in settings actions
- [ ] T077 [US7] Playwright tests/e2e/demo.spec.ts: demo button → populated dashboard, all nav items non-empty for both personas; reset twice → no duplicates

**Checkpoint**: One click lands anyone in a fully-populated 2-property world

---

## Phase 10: User Story 8 — Landing page (P3)

**Goal**: Marketing page that sells "one app for your home and rentals" in 30 seconds
**Independent Test**: Value prop + working demo CTA on phone and laptop; audits ≥90 (spec US8)

- [ ] T078 [US8] Run /impeccable design workflow for the landing page under the approved direction (floor-plan hero motif, cedar/brass/plaster palette, Bricolage Grotesque + Schibsted Grotesk) — produces approved comp
- [ ] T079 [US8] Build app/(marketing)/page.tsx from the approved comp: hero, feature sections (home+rentals split, AI extraction, triage, calendar), demo CTA → /api/demo/login, sign-up CTA, footer
- [ ] T080 [US8] Playwright tests/e2e/landing.spec.ts: CTAs work; mobile viewport renders without horizontal scroll

**Checkpoint**: Landing → demo funnel complete

---

## Phase 11: Polish & Cross-Cutting (M8 remainder)

- [ ] T081 /impeccable polish pass over dashboard + portal: floor-plan property cards signature, staggered lights-on load moment (prefers-reduced-motion), empty states, loading skeletons, swipe actions
- [ ] T082 [P] PWA: app/manifest.ts, icons in public/, install prompt + iOS install guidance in settings; verify installability
- [ ] T083 [P] Mobile pass: every primary journey at 360px; bottom tab bar behavior; tap targets
- [ ] T084 Lighthouse ≥90 perf+a11y (mobile) on landing + dashboard via chrome-devtools audit; fix findings
- [ ] T085 [P] README.md: product story, screenshots, architecture diagram, quickstart, demo link
- [ ] T086 Full Playwright suite green against production URL (one real non-mock extraction included); quickstart.md cold-clone validation
- [ ] T087 [P] Security pass: verify service-role import isolation (lib/supabase/admin.ts only), signed-URL-only file access, rate limits on demo/login + ai routes

---

## Dependencies & Execution Order

- **Setup (Ph1)** → **Foundational (Ph2)** → everything else. Foundational BLOCKS all stories.
- **US1 (Ph3)** blocks all later stories (shells + membership UI).
- **US2 (Ph4)** blocks US3 (leases/documents exist), US4 (units/rooms/contractors), US5 (leases/warranties/schedules feed calendar), US6 (data to query), US7 (seed exercises everything).
- **US3 (Ph5)**, **US4 (Ph6)**, **US5 (Ph7)** are mutually independent after US2 — any order or interleaved.
- **US6 (Ph8)** needs US2 (+ richer with US3–US5). **US7 (Ph9)** needs all modules it seeds (US1–US6). **US8 (Ph10)** independent after Ph1; polish (Ph11) last.
- Within a phase: migrations → regen types → lib/validators+db → UI → tests; RLS matrix extension accompanies every migration task and must be green at the phase checkpoint.

## Parallel Example: Phase 4 (US2)

After T028–T030 (migrations + types), T031/T032/T033/T034/T035/T037/T038 all touch different files and can run in parallel; T036 follows T035; T039 parallel; T040 last.

## Implementation Strategy

Incremental delivery per milestone: complete each phase to its checkpoint, deploy, and verify the demo script from plan.md §Verification before starting the next. MVP = Phases 1–3 (US1). The portfolio artifact = all phases; pre-agreed cut-lines (doc Q&A→summary-only, push→email-only, portal chat reusing dashboard components) degrade polish, never the demo story.
