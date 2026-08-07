<!-- SPECKIT START -->
Current feature: HomeOS MVP (`specs/001-homeos-mvp/`). Read the implementation plan at
`specs/001-homeos-mvp/plan.md` for technologies, project structure, milestones, and
constraints; `data-model.md` for schema + RLS strategy; `contracts/` for route and AI
contracts; `quickstart.md` for commands.
<!-- SPECKIT END -->

## Durable project guidance (outside Spec Kit markers)

- Constitution: `.specify/memory/constitution.md` — RLS is the security boundary; vertical
  demoable slices; AI degrades gracefully (`AI_MOCK=1`); free-tier discipline; pragmatic
  testing (RLS matrix is must-not-skip).
- The service-role Supabase client may only be imported in `lib/supabase/admin.ts` and used
  by: cron, seeder, Edge Function, invitation acceptance. Everything else — including AI
  assistant tools — uses the caller's RLS-scoped client.
- Money is integer cents. Dates ISO. Zod validators in `lib/validators` are shared by forms
  and assistant tools.
- Commits: manual, `[Spec Kit] <phase>`-style messages, on branch `001-homeos-mvp`.
- UI work follows the approved "well-kept house at golden hour" design direction (see
  `specs/001-homeos-mvp/plan.md` §Milestones) and uses the /impeccable + /frontend-design
  skills for design-heavy tasks.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
