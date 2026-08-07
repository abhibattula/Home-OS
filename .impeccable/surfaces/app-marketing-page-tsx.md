---
version: 1
slug: "app-marketing-page-tsx"
primary_target: "app/(marketing)/page.tsx"
related_targets: ["app/(marketing)/layout.tsx","components/features/marketing/FloorPlan.tsx"]
---

Scope: the public marketing landing page at `/` — `app/(marketing)/page.tsx`, its
layout, and `components/features/marketing/*`. Visitor mode: **Persuade**.

Audience: the small landlord who owns the home they live in *and* rents out one to
a few units, plus a technical reviewer opening the deployed URL cold on a phone
with no account. Job: understand in seconds that this is one product for both
sides of property ownership, and act.

Action: two, and only two — **Try the live demo** (an HTML form posting to
`POST /api/demo/login`, persona `owner`, with a quiet `tenant` variant) and
**Create an account** (`/signup`). Both repeat in the closing cedar plate and the
footer.

Proof, all of it real: the lease fields and their quoted passages come verbatim
from `lib/ai/mock.ts` (a reading of `supabase/seed/fixtures/sample-lease.pdf`);
the maintenance request and its triage from `supabase/seed/demo-world.ts`; the
roles from the RLS policies. The ledger and calendar figures are authored
demonstration data and say so on the page. There are no customers, users,
revenue, testimonials, benchmarks or pricing, and none may ever be implied.

Constraints: renders with no Supabase environment at all (this is the one surface
that must survive a cold clone); zero client JavaScript; `prefers-reduced-motion`
honoured without exception; works at 360px; Lighthouse ≥90 target (T084).

Chosen direction (seed `053c3f50`, surface scope, structure 5 of 7): **the plan is
the page's spine.** One hairline runs the full height of the document like a wall
in section, and each stop down it is a room the hero plan actually contains —
Site plan, then Living room, Basement, Hall, Kitchen — each carrying a numeral
that is drawn as a keyed circle inside that room on the plan, so descending the
page is descending the drawing. The rail annotation is set vertically, the way a
drawing is annotated, never as an eyebrow above the heading. The refused default
was the stacked hero plus three-icon feature grid.

Memorable moment: the floor plan draws itself in espresso hairlines — envelope,
partitions, door swings, window symbols, stair treads — then the rooms warm up in
a stagger and light throws out of each window onto the sheet. The throw is keyed
to the page's own top-right rake, divided into panes by mullion shadows that fan
as they travel; openings facing the light throw far, openings facing away barely
throw at all. The page closes on the same house after dark: plaster lines on a
cedar field, rooms lit. This treatment is spent exactly twice — hero and close.
Every other plan on the page is a key plan: drawn and tinted, but neither drawing
itself nor lighting up. Light always lifts toward plaster with a brass cast; the
floor tint carries the mode (brass for Home, warmed cedar for Rental).

Open decisions: the footer's repository links need `NEXT_PUBLIC_REPO_URL` to
become links rather than labelled paths — no git remote is configured yet. The
`FloorPlan` component is built to be reused by the dashboard property cards in
T081; the plan spec there will come from real rooms/units rather than the two
literals here.
