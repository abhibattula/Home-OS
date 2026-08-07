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
