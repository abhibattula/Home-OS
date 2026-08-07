# Research: HomeOS MVP (Phase 0)

**Date**: 2026-08-06 • All Technical Context unknowns resolved — no NEEDS CLARIFICATION remain.
Sources: market sweep (competitor sites, BBB/Capterra/G2/Trustpilot, BiggerPockets) and stack research (framework/platform docs and 2025–2026 practitioner consensus), conducted 2026-08-06.

## Product positioning

**Decision**: Position as "one app for your home and rentals," targeting the hybrid owner / accidental landlord; lead with zero-manual-entry AI onboarding (lease extraction, appliance inventory, receipt→expense) and a camera-first appliance module.
**Rationale**: No incumbent serves both sides — landlord tools (Avail, TurboTenant, Stessa, RentRedi, Baselane) ignore the primary residence; home tools (HomeZada, Dwellin) have no rental features; BiggerPockets' standing advice is literally to run two products. 91% of landlords own ≤10 units and ~80% self-manage. Centriq's Jan-2026 shutdown orphaned the appliance-tracking use case. AI lease extraction exists only at the enterprise tier (AppFolio-class), in no small-landlord tool. TurboTenant's Maintenance AI and Thumbtack's photo/voice diagnosis (87% found valuable) validate the triage UX.
**Alternatives considered**: Pure landlord tool (crowded, racing to free); pure home-management tool (severe engagement problems, HomeZada's 2.9★ mobile); tenant-side app (no portfolio story).

## Frontend platform

**Decision**: Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4 + shadcn/ui, as a mobile-first installable PWA. Native apps deferred.
**Rationale**: Highest visual-polish-per-hour path in 2026 (shadcn/ui + Tailwind v4 ecosystem); one codebase/one deploy; a portfolio reviewer opens a URL, not TestFlight; server components + route handlers colocate AI calls with data. User confirmed web-first.
**Alternatives considered**: Expo React Native + Next.js monorepo (Solito's premise eroded after Expo Router dropped React Navigation; Tamagui trades away the shadcn ecosystem; highest complexity for a solo MVP); Flutter (isolated from the TS/AI ecosystem; weak web artifact).

## Backend platform

**Decision**: Supabase — Postgres with Row-Level Security as the authorization layer, Auth (email/password + Google, custom access-token hook for low-stakes claims), Storage (private buckets + signed URLs), Realtime (Broadcast for chat, `postgres_changes` for job status).
**Rationale**: The domain is textbook-relational (properties→units→leases→requests→expenses) with a five-role authorization story — exactly what RLS was designed for; storage and realtime included; open-source/self-hostable (no lock-in story to defend in a portfolio).
**Alternatives considered**: Convex (excellent reactivity but document model would force re-implementing tenant isolation per function); Firebase (wrong data model; per-read billing trap for list-heavy dashboards); custom Nest+Postgres (burns the build budget on auth/storage/realtime instead of differentiators).

## Authorization pattern

**Decision**: Single `SECURITY DEFINER, STABLE` function `private.has_property_role(property_id, roles[])` over a `property_members` table; per-table policies from one pattern; **trigger-based column protection** for role-dependent columns; JWT claims used only for UI routing.
**Rationale**: One reviewed pattern beats 25 bespoke policies; `private` schema avoids PostgREST exposure and the policy-recursion trap; Postgres column GRANTs are per-DB-role and cannot distinguish app roles, so `BEFORE UPDATE` triggers are the testable way to let tenants edit descriptions but not status; JWT claims lag until refresh so membership changes must bind at query time.
**Alternatives considered**: Claims-carried roles in JWT (staleness = real revocation bug); per-table hand-written policies (drift, unauditable); app-layer authorization only (fails Constitution P1 — a single missed check leaks data; RLS fails closed).

## AI models & integration

**Decision**: `claude-opus-5` for lease/warranty extraction and the assistant; `claude-haiku-4-5` for maintenance triage (constants in `lib/ai/models.ts`). Official Anthropic SDK in the Edge Function for extraction; Vercel AI SDK 6 (`ToolLoopAgent`, `needsApproval`, `useChat`) for the streaming assistant. `AI_MOCK=1` swaps mock models everywhere.
**Rationale**: Opus 5 is the current default Claude at $5/$25 per MTok with native PDF understanding and citations; triage must return inside Vercel's 10s window with images, which Haiku's latency comfortably meets (model choice is a swappable constant if quality demands escalation); AI SDK 6 provides the approval round-trip UI and streaming chat plumbing that would otherwise be weeks of frontend work; the official SDK is the straightest path to document blocks + citations in Deno.
**Alternatives considered**: Opus-everywhere including triage (risks the 10s cap with image payloads; escalation path kept open); raw Anthropic SDK for chat too (re-implements streaming UI, approvals, message persistence).

## Extraction pipeline shape

**Decision**: Async job pattern — `extraction_jobs` row → fire-and-forget invoke of Supabase Edge Function `process-extraction-job` → two-pass Claude call → Realtime status → human review/accept. Two passes: (1) structured extraction with per-field `{value, confidence, citation{page, quote}}`; (2) citation-grounded verification pass.
**Rationale**: Vercel Hobby caps functions at 10s — multi-pass PDF extraction cannot run inline; Edge Functions allow ~150s+ CPU on free tier. The API rejects structured outputs combined with citations in one request (400), so provenance requires a second pass. Native PDF document blocks handle scanned leases without local parsing. Human review satisfies Constitution P3.
**Alternatives considered**: Inline extraction in a route handler (times out); background via Vercel queues (not on Hobby); local pdf-parse + text-only prompt (loses scanned-lease support and page-anchored citations); single-pass without citations (loses the review-trust UX that is the feature's point).

## Email, push, and scheduling

**Decision**: Resend (+ React Email) for transactional email with the Supabase↔Resend integration for auth mails; `web-push` + VAPID + service worker for device notifications; **one** daily Vercel cron endpoint carrying keep-warm ping, recurrence materializer, reminder generation, and demo reset.
**Rationale**: Resend integration auto-configures Supabase SMTP; web push is the only push channel a PWA gets (iOS requires home-screen install — acceptable and documented); Vercel Hobby crons are daily-only and limited in number, and Supabase Free pauses after 7 idle days — a single daily job satisfies all schedules and the keep-warm requirement at once.
**Alternatives considered**: Supabase `pg_cron` (free tier reliability + still need an HTTP egress for push/email); per-concern crons (Hobby limit); minute-level scheduling (unnecessary — spec accepts same-day reminder precision).

## Demo strategy

**Decision**: TypeScript seeder (`supabase/seed/seed-demo.ts`) using the admin client; two demo accounts (owner, tenant) flagged `is_demo`; two properties ("Maple Craftsman" home, "Birchwood Duplex" rental) with full relational history; dates computed relative to seed time; nightly reset from the daily cron; one-click login card on the login page.
**Rationale**: The user must be able to evaluate every module without setup; SQL seeds handle Auth users, Storage uploads, and date-relative data badly; nightly reset keeps the shared demo world clean and doubles as keep-warm activity.
**Alternatives considered**: Static screenshots/video (not a live product proof); per-visitor ephemeral sandboxes (storage and auth cost; complexity unjustified at portfolio scale).

## Testing approach

**Decision**: Vitest for lib logic; a mandatory RLS matrix suite (role × table × verb) against local Supabase, started in M1 and grown with every table; Playwright smoke flows (~6 journeys) with `AI_MOCK=1`; no TDD mandate.
**Rationale**: Constitution P5 — effort concentrates where failure is silent and catastrophic (cross-tenant leaks) and where regressions are cheap to catch (pure logic); AI mocking keeps e2e deterministic and keyless.
**Alternatives considered**: Full TDD (ceremony cost on a solo portfolio build); no RLS tests (unacceptable — the entire security model is in policies); live-AI e2e (flaky, costly, keys in CI).

## Design direction

**Decision**: "A well-kept house at golden hour" — warm plaster `#FAF7F1`, espresso ink `#221B14`, single cedar-green accent `#2F5D50`, brass `#C9A227` details; Bricolage Grotesque display + Schibsted Grotesk body, tabular figures for money; signature element: floor-plan property cards with a staggered "lights-on" load moment; mode encoded as tint (Home=brass, Rental=cedar). Executed via the `/impeccable` workflow; exact values refined in-browser.
**Rationale**: User chose "warm home-tech"; direction deliberately avoids both the AI-default cream/serif/terracotta look and cold proptech blue; the signature ties the visual identity to the product's actual domain (floor plans, rooms, homes).
**Alternatives considered**: Fintech-crisp blue/teal (reads like every proptech SaaS); dark dramatic (wrong emotional register for home/trust; kept as a possible later dark mode).
