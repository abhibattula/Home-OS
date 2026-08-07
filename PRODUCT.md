# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: a person who owns the home they live in **and** rents out one to a few
units — the small landlord who owns ten units or fewer, which is most of them.
They are not a property-management company; they have a day job, a furnace, a
tenant, and a shoebox of PDFs. Their job is to stop losing track: what needs
fixing, what a lease actually says, what the year cost, and what is due next.

Secondary audiences hold accounts inside a property rather than owning the
product: **tenants** (their unit, their lease, their requests), **family**
members (shared home information), **contractors** (only their assigned jobs),
and **managers** (an owner's surface minus deletion and ownership transfer).

Immediate evaluating audience: a technical hiring reviewer opening the deployed
URL cold, on a phone, with no account, deciding in seconds whether to keep
looking. HomeOS is a portfolio artifact as well as a product.

## Product Purpose

One application for both sides of property ownership: the home you live in and
the property you rent out. Every module — maintenance, documents, appliances,
money, calendar — works the same way in both modes. Success is a small landlord
running one product instead of a landlord tool, a home app, and a spreadsheet;
and a reviewer understanding the whole system within one screen.

## Positioning

Existing tools pick a side. Landlord software (Avail, TurboTenant, Stessa,
RentRedi) ignores the owner's own house. Home-management apps (HomeZada,
Dwellin) have no concept of a tenant or a lease. HomeOS holds both, and adds
three things this market does not currently offer:

1. **Both modes in one app.** A property is Home mode (rooms and zones) or
   Rental mode (units and tenants); both live on one dashboard with the same
   tooling. Mode is encoded as tint, so you can tell which world you are in
   before reading a word.
2. **AI that reads the paperwork with receipts.** A lease PDF is extracted
   field by field, and every field carries the exact quoted passage and page
   number it came from. Nothing is written until the owner accepts it.
3. **AI that triages a problem from a photo.** A tenant photographs a leak; the
   request arrives already carrying a suggested category, urgency, likely cause,
   and first steps.

## Operating Context

- Reported on a phone by a tenant standing in front of the problem; reviewed on
  a laptop by the owner in the evening. Mobile is the primary surface, and every
  journey must work at 360px.
- Documents arrive as scanned PDFs and photographs, not structured data.
- Roles genuinely differ: an owner sees finances, a tenant sees only their unit,
  a contractor sees only their jobs. One account can hold different roles on
  different properties with no leakage between them.
- Extraction runs as a background job because the free hosting tier caps
  serverless functions at 10 seconds; status arrives live over Realtime.

## Capabilities and Constraints

Built and working: email/password and Google auth; Home and Rental properties
with rooms or units; leases with tenants, status transitions, and
database-enforced overlap protection; role-based invitations and member
management; appliance inventory with age and warranty tracking plus recurring
upkeep; a documents vault reachable only through short-lived signed links; money
with categories, receipts, recurrence, reports, and CSV export; AI lease and
warranty extraction with citations; AI maintenance triage; live per-request
chat; calendar with email and web-push reminders; an AI assistant that answers
from the caller's own data and requires explicit approval before writing;
one-click demo mode over a seeded two-property world that rebuilds nightly.

Constraints that shape everything:

- **Row-Level Security is the authorization layer**, not a convenience on top of
  application checks. Every user-facing query runs through a client scoped to
  the caller's session; `property_members` is the authorization spine. The
  service-role key is importable from one file and used by four things.
- **AI degrades gracefully.** With `AI_MOCK=1` or no key, every record is still
  created and every module stays fully usable. AI adds speed, never a
  dependency.
- **Free tier discipline.** Vercel plus Supabase free tiers; one daily cron job
  carries four duties at once.
- Money is integer cents; dates are ISO; Zod validators are shared by the forms
  and the assistant's tools.

## Brand Commitments

- Name: **HomeOS**. Line: *One app for your home and rentals.*
- Binding visual direction, approved by the user before this work: **"a
  well-kept house at golden hour"** — warm, calm, quietly premium; the
  deliberate opposite of cold proptech blue, and equally not the cream +
  high-contrast-serif + terracotta look that AI-generated interfaces converge
  on.
- Palette in code: plaster `#FAF7F1`, espresso `#221B14`, cedar `#2F5D50` (the
  single confident accent), brass `#C9A227` (details and badges).
- Type: **Bricolage Grotesque** display, **Schibsted Grotesk** body, wired via
  `next/font/google` in `app/layout.tsx`. Tabular figures for money and dates.
- Signature element: **floor-plan line drawings** built from a property's real
  rooms or units, with a staggered "lights on at dusk" load moment that respects
  `prefers-reduced-motion`.
- Voice: plain, specific, and unhurried. States what the product does and what
  it does not. No hype, no exclamation, no invented metrics.

## Evidence on Hand

- A real, seeded demo world reachable in one click via `POST /api/demo/login`
  (owner and tenant personas): a six-room family home with eight appliances, a
  furnace two years past its expected life, and a year of bills; plus a two-unit
  rental with a tenant, an extracted lease and its original PDF, live and closed
  maintenance with triage and real conversations, a year of rent, and a
  contractor. Rebuilt nightly.
- Real extraction fixtures under `supabase/seed/fixtures/` including a sample
  lease PDF.
- Full written record in `USER_MANUAL.md` and `specs/001-homeos-mvp/`.

**Absences that must never be fabricated:** there are no customers, no users, no
revenue, no testimonials, no press, no benchmarks, no pricing, no uptime or
accuracy statistics, and no partner or customer logos. Nothing on any surface
may imply otherwise.

## Product Principles

1. **Both sides, one grammar.** The home and the rental are the same product
   viewed in two modes, never two products bolted together.
2. **Show the receipt.** Anything the model asserts arrives with its source and
   waits for a human to accept it.
3. **The database is the boundary.** Authorization is enforced where the data
   is, not where the buttons are.
4. **Degrade, never fail.** Every feature has a working path when AI, email,
   push, or the network is unavailable.
5. **Phone first, thumb sized.** If it does not work at 360px, it does not work.

## Accessibility & Inclusion

Visible keyboard focus everywhere; thumb-sized targets; `prefers-reduced-motion`
honoured without exception; contrast held at WCAG AA. Target: Lighthouse
accessibility ≥90 on mobile.

<!-- Written by /impeccable init from the confirmed record in USER_MANUAL.md and
     specs/001-homeos-mvp/ rather than a live interview: this session's tool
     surface exposes no structured question tool. Every fact above is drawn from
     those documents or from the code; nothing is inferred beyond them. -->
