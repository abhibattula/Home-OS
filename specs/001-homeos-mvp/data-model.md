# Data Model: HomeOS MVP (Phase 1)

**Date**: 2026-08-06 • Postgres (Supabase). Conventions: UUID PKs (`gen_random_uuid()`), `created_at timestamptz default now()` on every table, money in **integer cents**, soft rules enforced in Zod validators + hard rules in constraints/triggers/RLS.

## Enums

| Enum | Values |
|---|---|
| `property_mode` | `home`, `rental` |
| `member_role` | `owner`, `manager`, `tenant`, `family`, `contractor` |
| `member_status` | `invited`, `active`, `removed` |
| `lease_status` | `draft`, `active`, `ended`, `renewed` |
| `request_status` | `open`, `assigned`, `in_progress`, `completed`, `cancelled` |
| `priority` | `low`, `medium`, `high`, `urgent` |
| `request_category` | `plumbing`, `electrical`, `hvac`, `appliance`, `structural`, `pest`, `landscaping`, `safety`, `other` |
| `doc_category` | `lease`, `warranty`, `manual`, `insurance`, `receipt`, `tax`, `photo`, `other` |
| `job_status` | `queued`, `processing`, `succeeded`, `failed` |
| `job_type` | `lease_extraction`, `warranty_extraction`, `doc_summary` |
| `txn_kind` | `expense`, `income` |
| `thread_kind` | `property`, `maintenance`, `direct` |
| `recurrence` | `none`, `weekly`, `monthly`, `quarterly`, `yearly` |

## Tables

### Identity & membership

**`profiles`** — one row per auth user, created by trigger on `auth.users` insert.
`id uuid PK = auth.users.id`, `full_name`, `email`, `phone`, `avatar_url`, `is_demo bool default false`.

**`properties`**
`id`, `created_by → profiles`, `name`, `mode property_mode`, `address_line1/2`, `city`, `state`, `postal_code`, `cover_photo_path`, `is_demo bool`.

**`property_members`** — the authorization spine.
`id`, `property_id → properties`, `user_id → profiles`, `role member_role`, `unit_id → units NULL` (tenant scoping), `status member_status`, `invited_by → profiles`. `UNIQUE(property_id, user_id)`.

**`invitations`**
`id`, `property_id`, `email`, `role member_role`, `unit_id NULL`, `token text UNIQUE`, `expires_at`, `accepted_by NULL`, `accepted_at NULL`. Single-use: acceptance stamps `accepted_*` and creates the membership atomically (service role — the invitee has no membership yet).

### Structure & leases

**`units`** (rental mode) — `id`, `property_id`, `name`, `bedrooms`, `bathrooms`, `sqft`, `market_rent_cents`.
**`rooms`** (home mode) — `id`, `property_id`, `name`, `room_type`.

**`leases`**
`id`, `property_id`, `unit_id → units`, `status lease_status default 'draft'`, `start_date`, `end_date`, `rent_amount_cents`, `rent_due_day int CHECK 1..31`, `deposit_cents`, `late_fee_cents`, `late_fee_grace_days`, `notice_period_days`, `policies jsonb` (pets/smoking/utilities…), `document_id → documents NULL`, `extraction_job_id → extraction_jobs NULL`.
Constraint: **no overlapping `active` leases per unit** — exclusion constraint on `(unit_id, daterange(start_date, end_date))` where `status='active'` (FR-009).

**`lease_tenants`** — occupants may lack accounts.
`id`, `lease_id`, `profile_id NULL`, `display_name`, `email NULL`, `is_primary bool`.

### Maintenance & communication

**`maintenance_requests`**
`id`, `property_id`, `unit_id NULL`, `room_id NULL`, `created_by → profiles`, `assigned_member_id → property_members NULL`, `assigned_contractor_id → contractors NULL`, `thread_id → threads`, `title`, `description`, `status request_status default 'open'`, `priority priority`, `category request_category`, `ai_triage jsonb NULL`, `completed_at NULL`.
State machine: `open → assigned → in_progress → completed`, `cancelled` from any pre-completed state. Transitions guarded by trigger (below).

**`contractors`** — owner's phonebook; assignable without an account.
`id`, `owner_id → profiles`, `name`, `trade`, `phone`, `email`, `notes`, `linked_user_id → profiles NULL`.

**`threads`** — `id`, `property_id`, `kind thread_kind`, `title`. Maintenance threads created with the request.
**`thread_participants`** — `PK(thread_id, user_id)`, `last_read_at` (drives unread badges).
**`messages`** — `id`, `thread_id`, `sender_id`, `body`, `created_at`. Realtime Broadcast on insert; rows persist history.

### Assets & schedules

**`appliances`**
`id`, `property_id`, `room_id NULL`, `unit_id NULL`, `name`, `brand`, `model_number`, `serial_number`, `purchase_date`, `purchase_price_cents`, `expected_lifespan_years`, `manual_document_id NULL`, `photo_path NULL`. Age alerts computed from `purchase_date + expected_lifespan_years`.

**`warranties`** — one appliance can hold several (manufacturer + extended).
`id`, `appliance_id`, `provider`, `policy_number`, `starts_on`, `expires_on`, `coverage jsonb`, `document_id NULL`, `extraction_job_id NULL`.

**`maintenance_schedules`**
`id`, `property_id`, `appliance_id NULL`, `title`, `recurrence recurrence`, `next_due_on date`, `last_completed_on NULL`. Daily cron materializes tasks when `next_due_on <= today`, advances `next_due_on` — exactly-once via idempotent (source, source_id, due date) upsert.

### Documents & AI jobs

**`documents`**
`id`, `property_id`, `uploaded_by`, `title`, `category doc_category`, `storage_path`, `mime_type`, `size_bytes`, `ai_summary text NULL`, `extracted_text text NULL` (feeds ILIKE Q&A; no pgvector in MVP), `shared_with_tenants bool default false`.

**`extraction_jobs`**
`id`, `document_id`, `job_type job_type`, `status job_status default 'queued'`, `model text`, `attempt_count int default 0` (max 3 — cron sweep re-queues `queued/processing` older than 10 min), `error text NULL`, `result jsonb NULL`, `started_at`, `finished_at`.
State machine: `queued → processing → succeeded | failed`; `failed → queued` on manual retry.

### Money, tasks, notifications

**`expenses`** — both directions of money.
`id`, `property_id`, `unit_id NULL`, `kind txn_kind`, `category text`, `amount_cents int > 0`, `incurred_on date`, `vendor`, `description`, `receipt_document_id NULL`, `recurrence recurrence default 'none'`, `next_occurs_on NULL`.

**`tasks`**
`id`, `property_id NULL`, `created_by`, `assigned_to → profiles NULL`, `title`, `notes`, `due_on date`, `completed_at NULL`, `recurrence recurrence`, `source text` (`manual|schedule|lease|warranty|system`), `source_id uuid NULL`.

**`notifications`**
`id`, `user_id`, `property_id NULL`, `type text`, `title`, `body`, `link_path`, `read_at NULL`, `email_sent_at NULL`.

**`push_subscriptions`** — `id`, `user_id`, `endpoint text UNIQUE`, `p256dh`, `auth`, `user_agent`.

### Assistant

**`assistant_threads`** — `id`, `user_id`, `title`.
**`assistant_messages`** — `id`, `thread_id`, `role`, `parts jsonb` (AI SDK UIMessage parts, incl. approval outcomes).

### Views

**`calendar_events`** (SECURITY INVOKER — underlying RLS applies): union of
rent due (active leases × `rent_due_day`, projected per month), lease `end_date`, warranty `expires_on`, schedule `next_due_on`, task `due_on` → `(source, source_id, property_id, title, date, kind)`.

## RLS strategy

1. **Membership function** — `private.has_property_role(p_property_id uuid, p_roles member_role[]) returns boolean`, `SECURITY DEFINER, STABLE`, reads `property_members WHERE user_id = auth.uid() AND status = 'active'`. Lives in `private` schema (not exposed via PostgREST; usable from policies without recursion). Policies on `property_members` itself use `auth.uid() = user_id` or the definer function — never a self-query under RLS (recursion trap).
2. **Standard policy pattern** — SELECT: any active member of the row's `property_id`; tenants additionally restricted to their `unit_id` for `leases`/`lease_tenants`/`maintenance_requests`; `expenses` and non-shared `documents` restricted to `owner|manager`. INSERT/UPDATE/DELETE: `has_property_role(property_id, {owner,manager})`, plus narrow tenant policies — insert `maintenance_requests` for own unit, insert `messages` into threads where they are a participant. `contractors` scoped to `owner_id = auth.uid()`. `notifications`/`push_subscriptions`/`assistant_*` scoped to `user_id = auth.uid()`.
3. **Column protection via triggers** (column GRANTs are per-DB-role and cannot distinguish app roles): `BEFORE UPDATE` on `maintenance_requests` raises if `status`, `priority`, `assigned_member_id`, or `assigned_contractor_id` changes without `owner|manager` role — except a linked contractor advancing `assigned → in_progress → completed` on their own assignment. Same pattern guards `leases` financial columns against non-owner edits.
4. **Storage** — bucket `property-files` (private): policies parse `(storage.foldername(name))[1]::uuid` as the property id and call the membership function (SELECT any member — tenant-visible kinds only via signed URLs issued server-side; INSERT member; DELETE owner/manager or object owner). Bucket `avatars` public-read, owner-write. All file reads via short-lived signed URLs (FR-023).
5. **Service role** — used only by: `api/cron/daily`, the demo seeder, the Edge Function, invitation acceptance. Only import site: `lib/supabase/admin.ts`.
6. **JWT claims** — access-token hook injects `is_demo` and `default_property_id` for UI routing only; never consulted by policies (staleness).

## Validation rules (Zod, shared client/server/assistant-tools)

- Money: positive integer cents; dates ISO; `rent_due_day` 1–31; recurrence-consistent `next_*` fields required when recurrence ≠ none.
- Uploads: images client-resized to ≤1600px WebP before upload; PDFs ≤ 10 MB (validator + bucket limit); MIME allow-list per context.
- Invitations: email format; role ∈ enum; tenant invitations require `unit_id`; expiry ≤ 14 days.
- AI results: `LeaseExtraction`, `WarrantyExtraction`, `TriageResult` schemas (see `contracts/ai-schemas.md`) — parsed before persistence; unparseable output ⇒ job `failed`, record untouched.

## RLS matrix (test contract)

The mandatory suite asserts, for every table above: {owner, manager, tenant(unit A), family, contractor, non-member} × {select, insert, update, delete} — expected allow/deny per the pattern in §RLS strategy, including: tenant of unit A cannot read unit B's lease or requests; tenant cannot update `maintenance_requests.status`; non-member sees zero rows everywhere; removed member (status='removed') behaves as non-member immediately.
