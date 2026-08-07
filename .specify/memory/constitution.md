<!--
Sync Impact Report
- Version change: (template, unversioned) → 1.0.0
- Modified principles: n/a (initial adoption — all five principles newly defined)
- Added sections: Core Principles (I–V), Platform Constraints, Development Workflow, Governance
- Removed sections: none (template placeholders replaced)
- Templates checked:
  - ✅ .specify/templates/plan-template.md — Constitution Check gate is generic ("determined
    based on constitution file"); derives gates from this document, no edit required
  - ✅ .specify/templates/spec-template.md — no principle-specific sections required
  - ✅ .specify/templates/tasks-template.md — tests remain opt-in; Principle V makes the RLS
    matrix suite mandatory, which the spec must request explicitly (noted in workflow below)
- Follow-up TODOs: none
-->

# HomeOS Constitution

## Core Principles

### I. RLS Is the Security Boundary

Supabase Row-Level Security policies are the authorization layer for every table and storage
bucket. All user-facing reads and writes — including every AI assistant tool — MUST execute
through the caller's RLS-scoped client. The service-role client MUST appear only in: the daily
cron route, the demo seeder, Supabase Edge Functions, and invitation acceptance. Authorization
decisions MUST come from the `private.has_property_role` membership function, never from JWT
claims (claims are UI hints only — they lag until token refresh).

Rationale: with RLS as the single enforcement point, application bugs and even prompt-injected
AI tool calls cannot cross tenant boundaries.

### II. Vertical Demoable Slices

Every milestone MUST end demoable on the deployed URL. Features ship as end-to-end slices
(migration → query → UI → test), never as horizontal layers awaiting a future integration.
Pre-agreed cut-lines may degrade polish (e.g., doc Q&A → summary-only, push → email-only) but
MUST NOT break the demo story.

Rationale: this is a portfolio project — an undeployable half-build has zero value; a smaller
working slice always beats a larger broken one.

### III. AI Degrades Gracefully

Every AI call is optional-on-failure: the underlying record MUST remain created and usable when
the AI step errors (e.g., a maintenance request without triage, a document without extraction).
AI output that writes to business tables MUST pass human review first (extraction review/accept,
assistant `needsApproval` tools). All AI calls MUST be mockable via `AI_MOCK=1` so local dev and
e2e never require API keys.

Rationale: AI is the differentiator, not a dependency — flakiness or cost spikes must never
block core workflows or tests.

### IV. Free-Tier Discipline

Any operation that can exceed ~8 seconds MUST run as an async job (job row + Edge Function +
Realtime status), never inline in a Vercel function. Images MUST be client-side resized
(~1600px WebP) before upload; PDFs are capped at 10 MB in validators and bucket limits. The
single daily cron carries keep-warm, materializer, reminders, and demo reset.

Rationale: Vercel Hobby caps functions at 10s and Supabase Free pauses after 7 idle days with
1 GB storage — the architecture must respect these limits by design, not by luck.

### V. Pragmatic Testing

Vitest covers lib logic (validators, recurrence/date math, reports, CSV, AI schema parsing).
The RLS matrix suite (role × table × verb) is the only MUST-NOT-SKIP test set — written in M1
and extended in the same task group as every new table. Playwright smoke flows run with
`AI_MOCK=1`. TDD is not mandated; tests land with their feature, not before it.

Rationale: test effort concentrates where failure is silent and catastrophic (data leaks) and
where regressions are cheap to catch (pure logic), not on ceremony.

## Platform Constraints

Stack is fixed for the MVP: Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4 +
shadcn/ui; Supabase (Postgres, Auth, Storage, Realtime); Anthropic Claude (`claude-opus-5` for
extraction and assistant, `claude-haiku-4-5` for triage — constants in `lib/ai/models.ts`);
Vercel AI SDK 6 for the assistant; Resend for email; `web-push` for notifications. Exact
versions pinned in M0. Money is stored in integer cents; IDs are UUIDs. Single full-stack
Next.js app at repo root — no backend/frontend split.

## Development Workflow

Work proceeds through the Spec Kit cycle on feature branch `001-homeos-mvp`: constitution →
specify → plan → tasks → implement, milestone by milestone (M0–M8), each ending demoable per
Principle II. The spec MUST explicitly request tests so the tasks template includes them
(tests are opt-in in this template; Principle V defines the required set). UI-heavy milestones
begin with the `/impeccable` design workflow under the approved "well-kept house at golden
hour" direction. Commits are manual with `[Spec Kit] <phase>`-style messages.

## Governance

This constitution supersedes ad-hoc practice for the HomeOS repository. Amendments are made by
editing this file with a Sync Impact Report, bumping the version semantically (MAJOR: principle
removal/redefinition; MINOR: new principle or material expansion; PATCH: clarification), and
propagating changes to the `.specify/templates/*` files that depend on it. The `/speckit.plan`
Constitution Check gate MUST verify each principle against the plan; violations require an
entry in the plan's Complexity Tracking table. Compliance review happens at every milestone
boundary: RLS matrix green, deployed URL demoable, AI failure paths exercised.

**Version**: 1.0.0 | **Ratified**: 2026-08-06 | **Last Amended**: 2026-08-06
