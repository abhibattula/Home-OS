# Contract: Route Surface (Phase 1)

**Date**: 2026-08-06. Two kinds of surface: **pages** (App Router, session-authenticated via middleware; data through RLS-scoped server clients and server actions) and **API route handlers** (below). Server actions are the default mutation path for forms; route handlers exist only where streaming, cron, webhooks, or non-form clients require them.

## Auth expectations

| Guard | Meaning |
|---|---|
| `session` | Valid Supabase session cookie; RLS scopes all data access |
| `cron` | `Authorization: Bearer ${CRON_SECRET}` header; service-role internals |
| `public` | No auth |

## Page groups (App Router)

| Group | Guard | Purpose |
|---|---|---|
| `(marketing)` `/` | public | Landing page |
| `(auth)` `/login`, `/signup`, `/forgot-password`, `/auth/callback` | public | Auth flows; callback exchanges OAuth/email codes |
| `(dashboard)` `/dashboard`, `/properties/…`, `/calendar`, `/tasks`, `/notifications`, `/assistant`, `/settings` | session (owner/manager memberships) | Full management experience; users with only portal roles are redirected to `/portal/…` |
| `(portal)` `/portal/[propertyId]/…` | session (tenant/family/contractor membership in that property) | Simplified scoped experience |

## API route handlers

### `POST /api/ai/triage` — session
Called immediately after maintenance-request creation.
Request: `{ requestId: uuid }` (photos + description are read server-side from the request row via the caller's RLS client).
Response 200: `{ triage: TriageResult }` (see ai-schemas.md) — also persisted to `maintenance_requests.ai_triage`.
Failure: 502 `{ error }` — the request row is untouched and remains usable; UI offers retry. Emergency urgency additionally creates owner notifications.

### `POST /api/ai/chat` — session; streaming
Vercel AI SDK 6 chat endpoint (`maxDuration = 60`).
Request: AI SDK UIMessage payload `{ threadId?, messages }`.
Response: UIMessage stream. Tool calls execute through the caller's RLS-scoped client; write tools require an approval part round-trip (`needsApproval`). On finish, messages persist to `assistant_threads`/`assistant_messages`.

### `POST /api/documents/[id]/qa` — session
Request: `{ question: string }`. Answers strictly from the document's `extracted_text`/`ai_summary` (RLS-checked read).
Response 200: `{ answer: string }`; 404 if the caller cannot see the document.

### `GET /api/export/expenses` — session
Query: `propertyId`, `from`, `to`. Response: `text/csv` attachment of the caller-visible expense/income rows; totals match the reports screen exactly.

### `POST /api/demo/login` — public
Signs in the shared demo owner (or `{ persona: "tenant" }` for the tenant view) server-side and redirects to the app.
Response: 303 redirect with session cookies set. Rate-limited per IP.

### `POST /api/demo/reset` — cron guard
Rebuilds the demo world (delete by `is_demo` cascade + storage prefix purge + reseed with dates relative to now). Idempotent — double invocation yields no duplicates.

### `GET /api/cron/daily` — cron guard (Vercel Cron, daily)
One job, four duties, in order: (1) keep-warm ping (trivial DB read defeats Supabase free-tier pause); (2) recurrence materializer — schedules/recurring expenses whose due date ≤ today materialize exactly once (idempotent upsert on source+source_id+date) with catch-up; (3) reminder generation — rent due, lease ending (90/60/30), warranty expiring, appliance-age alerts → `notifications` + Resend email + web-push fan-out (channel failures independent); (4) extraction-job sweep — `queued/processing` older than 10 min re-invoked, `attempt_count` capped at 3; (5) demo reset (calls the same routine as `/api/demo/reset`).
Response 200: `{ warmed, materialized, reminders, sweptJobs, demoReset }` summary.

### `POST /auth/callback` (route.ts under `(auth)`) — public
Supabase code exchange for OAuth and email confirmation; sets session cookies; redirects by role (dashboard vs portal).

## Supabase Edge Function (out-of-tree runtime)

### `process-extraction-job` — invoked with service key (fire-and-forget from server action; re-invoked by cron sweep)
Request: `{ jobId: uuid }`.
Behavior: download PDF from Storage → two-pass Claude extraction (structured pass, then citation verification pass) → write `extraction_jobs.result` + `status='succeeded'` (or `failed` + `error`), stamp `documents.extracted_text` (and `ai_summary` for `doc_summary` jobs). Client observes progress via Realtime `postgres_changes` on the job row. Never writes to `leases`/`warranties` — acceptance is a human action in the review UI.

## Realtime channels

| Channel | Mechanism | Payload |
|---|---|---|
| `thread:{threadId}` | Broadcast (RLS-authorized topic) | new message events; history from `messages` table |
| `extraction_jobs` (filtered by id) | `postgres_changes` UPDATE | job status transitions for live UI |

## Notification fan-out contract

Insert into `notifications` is the single entry point (`notify(user_id, type, payload)` helper). Email (Resend) and web-push deliveries are best-effort mirrors recorded on the row; a channel failure never blocks the others (FR-027).
