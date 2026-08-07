# Contract: AI Schemas & Tools (Phase 1)

**Date**: 2026-08-06. All schemas live as Zod in `lib/ai/schemas/` and are the single source of truth — the JSON Schema sent to the model is generated from them, and results are parsed with them before anything persists. Unparseable output ⇒ job/call fails; records untouched (Constitution P3). `AI_MOCK=1` swaps every model call for fixtures.

Models (constants in `lib/ai/models.ts`): `EXTRACTION_MODEL = 'claude-opus-5'`, `ASSISTANT_MODEL = 'claude-opus-5'`, `TRIAGE_MODEL = 'claude-haiku-4-5'`.

## Shared wrapper

```ts
const Cited = <T extends z.ZodType>(v: T) => z.object({
  value: v.nullable(),
  confidence: z.enum(['high', 'medium', 'low']),
  citation: z.object({ page: z.number().int().min(1), quote: z.string() }).nullable(),
});
```

Every extracted field carries value + confidence + page-anchored quote (FR-011). Pass 1 produces this structure via structured output; Pass 2 re-presents the document + Pass 1 results with citations enabled and may correct values or downgrade confidence where the quote does not support the value. (Structured output and citations are mutually exclusive per API request — hence two passes.)

## `LeaseExtraction` (job_type `lease_extraction`)

```ts
export const LeaseExtraction = z.object({
  rent_amount_cents: Cited(z.number().int().positive()),
  rent_due_day:      Cited(z.number().int().min(1).max(31)),
  start_date:        Cited(z.string().date()),
  end_date:          Cited(z.string().date()),
  deposit_cents:     Cited(z.number().int().nonnegative()),
  late_fee: Cited(z.object({
    kind: z.enum(['flat', 'percent']),
    amount: z.number().positive(),
    grace_days: z.number().int().nonnegative(),
  })),
  notice_period_days: Cited(z.number().int().nonnegative()),
  parties: z.object({
    landlord: z.string().nullable(),
    tenants: z.array(z.string()),
  }),
  policies: z.object({
    pets: Cited(z.string()),
    smoking: Cited(z.string()),
    utilities_included: Cited(z.array(z.string())),
  }),
});
```

Landing: `extraction_jobs.result` → review UI → on **Accept**, reviewed values copy into `leases` columns and `extraction_job_id` is stamped. Per-field edits before acceptance override extracted values.

## `WarrantyExtraction` (job_type `warranty_extraction`)

```ts
export const WarrantyExtraction = z.object({
  provider:        Cited(z.string()),
  policy_number:   Cited(z.string()),
  coverage_start:  Cited(z.string().date()),
  coverage_end:    Cited(z.string().date()),
  coverage_items:  Cited(z.array(z.string())),
  exclusions:      Cited(z.array(z.string())),
  claim_phone:     Cited(z.string()),
  claim_url:       Cited(z.string()),
});
```

Landing: on Accept, creates/updates a `warranties` row for the appliance.

## `TriageResult` (synchronous, `/api/ai/triage`)

```ts
export const TriageResult = z.object({
  category: z.enum(['plumbing','electrical','hvac','appliance','structural',
                    'pest','landscaping','safety','other']),
  urgency: z.enum(['emergency', 'high', 'medium', 'low']),
  likely_cause: z.string(),
  diy_feasible: z.boolean(),
  suggested_next_steps: z.array(z.string()).max(4),
  questions_for_reporter: z.array(z.string()).max(3),
});
```

Landing: full object → `maintenance_requests.ai_triage`; `category` + mapped `priority` (emergency→urgent, high→high, medium→medium, low→low) written as owner-overridable defaults; `urgency='emergency'` triggers immediate owner notification.

## Assistant tools (`/api/ai/chat`, AI SDK 6 ToolLoopAgent)

Rule: every tool executes through the **caller's RLS-scoped Supabase client** — never the service role. Tool inputs validate with the same Zod validators the forms use (`lib/validators`). `stopWhen: stepCountIs(8)`.

### Read tools (no approval)

| Tool | Input | Returns |
|---|---|---|
| `list_properties` | — | caller's properties with mode + role |
| `get_property_summary` | `{propertyId}` | counts, open requests, upcoming dates |
| `list_maintenance_requests` | `{propertyId?, status?}` | requests visible to caller |
| `get_lease_details` | `{leaseId}` | lease terms visible to caller |
| `get_expense_report` | `{propertyId, from, to}` | totals by category + income vs expense (must equal reports screen) |
| `list_upcoming_events` | `{days}` | calendar_events window |
| `search_documents` | `{query}` | ILIKE over title/extracted_text/ai_summary |
| `summarize_thread` | `{threadId}` | summary of a thread the caller participates in |

### Write tools (`needsApproval: true` — approve/deny card renders in chat; deny writes nothing)

| Tool | Input (Zod = form validators) | Effect on approve |
|---|---|---|
| `create_maintenance_request` | title, description, propertyId, unit/room?, category?, priority? | inserts request (+thread), triage optionally follows |
| `create_task` | title, notes?, propertyId?, due_on, recurrence? | inserts task |
| `add_expense` | propertyId, kind, category, amount_cents, incurred_on, vendor? | inserts entry |
| `send_message` | threadId, body | inserts message (drafting text needs no approval; only sending does) |

## Doc Q&A (`/api/documents/[id]/qa`)

Grounding: the answer is generated only from the RLS-visible document's `extracted_text` + `ai_summary`; if the answer is not present, the contract is to say so rather than speculate.

## Mock contract (`AI_MOCK=1`)

Deterministic fixtures per schema: `LeaseExtraction`/`WarrantyExtraction` fixtures match `supabase/seed/fixtures/` sample PDFs; `TriageResult` fixture keyed off description keywords ("leak" → plumbing/high); assistant mock model scripts one read-tool call and one approval round-trip. Playwright e2e and local dev run entirely on mocks — no keys required.
