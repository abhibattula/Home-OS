/**
 * The landing page (T078–T080).
 *
 * Direction contract (seed 053c3f50) is emitted into the markup by
 * app/(marketing)/layout.tsx and repeated here in short: the floor plan is the
 * page, not a picture inside it. One hairline runs the height of the document
 * like a wall in section, and each stop on the way down is a room that names
 * what HomeOS does there. Everything on the page is real: the lease fields and
 * their quotes come from lib/ai/mock.ts, the maintenance request and its triage
 * come from supabase/seed/demo-world.ts, the roles come from the RLS policies.
 *
 * It is a server component with no client JavaScript. Both calls to action are
 * plain HTML forms posting to POST /api/demo/login — the same route the login
 * card uses — so the demo works before any bundle has loaded and with scripting
 * turned off entirely. The one animated moment, the plan drawing itself and
 * then lighting up, is CSS, and it stops existing under prefers-reduced-motion.
 */
import type { Metadata } from "next";

import { DemoCta } from "@/components/features/marketing/DemoCta";
import { LeaseCitation } from "@/components/features/marketing/LeaseCitation";
import { MoneyCalendar } from "@/components/features/marketing/MoneyCalendar";
import {
  Lead,
  PlanSection,
  Provenance,
} from "@/components/features/marketing/PlanSection";
import { HOME_PLAN, RENTAL_PLAN } from "@/components/features/marketing/plans";
import { RolesTable } from "@/components/features/marketing/RolesTable";
import { TriageExample } from "@/components/features/marketing/TriageExample";
import { FloorPlan } from "@/components/features/shared/FloorPlan";

export const metadata: Metadata = {
  title: "HomeOS — One app for your home and rentals",
  description:
    "The house you live in and the units you rent out, in one app. Leases read for you with the page number every number came from, maintenance triaged from a photo, and roles the database enforces.",
  openGraph: {
    title: "HomeOS — One app for your home and rentals",
    description:
      "The house you live in and the units you rent out, in one app. Try the live demo — nothing to fill in.",
    type: "website",
  },
};

/** Golden hour: light raking in from the top right, never a decorative wash. */
const GOLDEN_HOUR =
  "radial-gradient(115% 85% at 92% -12%, color-mix(in oklab, var(--color-brass) 20%, transparent) 0%, color-mix(in oklab, var(--color-brass) 6%, transparent) 38%, transparent 66%)";

/** The title block a drawing carries: what it is, which mode, which sheet. */
function TitleBlock({
  name,
  mode,
  detail,
  sheet,
  tone,
}: {
  name: string;
  mode: string;
  detail: string;
  sheet: string;
  tone: "brass" | "cedar";
}) {
  return (
    <div className="mt-4 border-t border-espresso/25 pt-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-[0.8rem] font-medium tracking-[0.14em] text-espresso uppercase">
          {name}
        </p>
        <p
          className={`text-[0.72rem] font-medium tracking-[0.14em] uppercase ${
            tone === "cedar" ? "text-cedar" : "text-[#6B5410]"
          }`}
        >
          {mode}
        </p>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4">
        <p className="text-[0.8rem] text-espresso/68 tabular-nums">{detail}</p>
        <p className="text-[0.72rem] tracking-[0.14em] text-espresso/68 uppercase tabular-nums">
          {sheet}
        </p>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <>
      {/* ---------------------------------------------------------------- */}
      {/* Hero — the cover sheet                                            */}
      {/* ---------------------------------------------------------------- */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ backgroundImage: GOLDEN_HOUR }}
        />

        <div className="relative mx-auto grid max-w-6xl items-center gap-7 px-4 pt-4 pb-12 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.06fr)] lg:gap-14 lg:px-10 lg:pt-14 lg:pb-24">
          <div>
            <h1 className="font-heading text-[clamp(2.3rem,7.4vw,4.2rem)] leading-[1.03] font-semibold tracking-[-0.038em] text-balance text-espresso">
              One app for your home and rentals.
            </h1>

            <p className="mt-5 max-w-[54ch] text-[1.02rem] leading-[1.6] text-espresso/75">
              The house you live in and the units you rent out, with the same
              maintenance threads, documents, money and calendar for both.
              Upload a lease and every term comes back carrying the sentence and
              the page number it came from.
            </p>

            <DemoCta className="mt-7" />

            <p className="mt-5 max-w-[46ch] text-[0.8rem] leading-relaxed text-espresso/68">
              No card and no sales call. The demo is a real account in a real
              database, furnished with two properties and rebuilt every night.
            </p>
          </div>

          <div className="-mx-4 sm:mx-0">
            <FloorPlan
              id="hero-plan"
              plan={HOME_PLAN}
              tone="brass"
              delay={180}
              label="Floor plan of the demo home: living room, kitchen, hall, primary bedroom, guest bedroom, bathroom and basement stair, with light spilling from the windows"
              className="w-full"
            />
            <div className="px-4 sm:px-0">
              <TitleBlock
                name="Maple Craftsman"
                mode="Home mode"
                detail="6 rooms · 8 appliances · one furnace two years past its life"
                sheet="Sheet A-1"
                tone="brass"
              />
              <p className="mt-2 text-[0.78rem] leading-relaxed text-espresso/68">
                The numbered rooms are the stops on the way down this page.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Site plan — both modes                                            */}
      {/* ---------------------------------------------------------------- */}
      <PlanSection
        room="Site plan"
        heading="A house and a duplex, in the same app"
      >
        <Lead>
          A property is either a home or a rental. Home mode gives you rooms and
          zones. Rental mode gives you units, tenants and leases. The mode tints
          the surface, so you know which world you are in before you read a
          word. Underneath, the two are the same product:
        </Lead>

        <ul className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 text-[0.95rem] text-espresso/80">
          {[
            "Maintenance",
            "Documents",
            "Appliances",
            "Money",
            "Calendar",
            "Messages",
            "Tasks",
            "Assistant",
          ].map((module, i) => (
            <li key={module} className="flex items-center gap-3">
              {i > 0 ? (
                <span aria-hidden className="h-3.5 w-px bg-espresso/25" />
              ) : null}
              {module}
            </li>
          ))}
        </ul>

        <div className="mt-9 grid gap-8 sm:grid-cols-2 sm:gap-6 lg:gap-10">
          <div>
            <FloorPlan
              id="mode-home"
              plan={HOME_PLAN}
              tone="brass"
              quiet
              label="Home mode: a plan divided into named rooms"
              className="w-full"
            />
            <TitleBlock
              name="Maple Craftsman"
              mode="Home mode"
              detail="Rooms and zones · 6 rooms"
              sheet="Sheet A-2"
              tone="brass"
            />
          </div>
          <div>
            <FloorPlan
              id="mode-rental"
              plan={RENTAL_PLAN}
              tone="cedar"
              quiet
              label="Rental mode: a duplex divided into two units either side of a party wall, with a shared entry and laundry"
              className="w-full"
            />
            <TitleBlock
              name="Birchwood Duplex"
              mode="Rental mode"
              detail="Units and tenants · 2 units"
              sheet="Sheet A-3"
              tone="cedar"
            />
          </div>
        </div>

        <Provenance>
          Landlord software ignores the house you live in. Home-management apps
          have never heard of a lease. If you own one and rent out the other,
          you have been running two products and a spreadsheet.
        </Provenance>
      </PlanSection>

      {/* ---------------------------------------------------------------- */}
      {/* The study — extraction with citations                             */}
      {/* ---------------------------------------------------------------- */}
      <PlanSection
        room="Living room"
        mark="1"
        heading="Every number it reads carries the sentence it read it from"
      >
        <Lead>
          Upload a lease and HomeOS makes two passes at it. The first pulls the
          fields. The second re-reads the document with citations turned on and
          attaches the exact quoted passage and page to each one — because
          &ldquo;trust me&rdquo; extraction is useless for a legal document.
          Nothing is written to your lease until you accept it.
        </Lead>

        <LeaseCitation />

        <Provenance>
          Every value and quote above is the real extraction of the sample lease
          the demo world ships with. Warranty documents work the same way, and
          the vault will answer questions about any document you put in it.
        </Provenance>
      </PlanSection>

      {/* ---------------------------------------------------------------- */}
      {/* The utility room — triage                                         */}
      {/* ---------------------------------------------------------------- */}
      <PlanSection
        room="Basement"
        mark="2"
        heading="A photograph arrives already knowing what it probably is"
      >
        <Lead>
          A tenant photographs the leak and submits it. Within seconds the
          request carries a category, an urgency, whether it is a job for a
          Saturday or for a plumber, the likely cause, and what to do first. You
          confirm or override it, assign it to a member or a contractor, and
          talk it through in the thread attached to the request — live, on both
          sides.
        </Lead>

        <TriageExample />

        <Provenance>
          If the model is unavailable the request is still created, still
          assigned, still discussed and still closed. AI adds speed here; it is
          never a dependency.
        </Provenance>
      </PlanSection>

      {/* ---------------------------------------------------------------- */}
      {/* The front door — roles                                            */}
      {/* ---------------------------------------------------------------- */}
      <PlanSection
        room="Hall"
        mark="3"
        heading="Five roles, and the database is what enforces them"
      >
        <Lead>
          One account can own your home and rent somewhere else, with nothing
          leaking between them.
        </Lead>

        <RolesTable />

        <div className="mt-9 border-l border-cedar/40 pl-5">
          <p className="max-w-[58ch] text-[0.95rem] leading-[1.6] text-espresso/80">
            Authorization is not a check in the application code. It is
            Row-Level Security in Postgres: every query runs as the person who
            made it, and the database refuses rows they have no claim to. A
            missed condition in a page cannot hand a tenant their neighbour&apos;s
            lease, because the page never had it.
          </p>
          <p className="mt-3 max-w-[58ch] text-[0.95rem] leading-[1.6] text-espresso/80">
            The AI assistant queries through that same scoped session. Even a
            document written to hijack it cannot talk it into fetching somebody
            else&apos;s data.
          </p>
        </div>
      </PlanSection>

      {/* ---------------------------------------------------------------- */}
      {/* The meter cupboard — money and calendar                           */}
      {/* ---------------------------------------------------------------- */}
      <PlanSection
        room="Kitchen"
        mark="4"
        heading="Money that adds up, and a calendar that is already full"
      >
        <Lead>
          Expenses and income per property, categorised, with receipts and
          recurrence, reports by category and income against expense, and a CSV
          your accountant will accept. Rent due, lease ends, warranty expiries,
          upkeep schedules and tasks all land in one calendar, with reminders as
          an in-app notification, an email, and a push to your phone.
        </Lead>

        <MoneyCalendar />

        <Provenance>
          Figures shown are the demo world&apos;s, not a real landlord&apos;s
          books. Money is stored in integer cents and set in tabular figures, so
          a column of it lines up.
        </Provenance>
      </PlanSection>

      {/* ---------------------------------------------------------------- */}
      {/* Close                                                             */}
      {/* ---------------------------------------------------------------- */}
      <section className="landing-on-cedar bg-cedar text-plaster">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-16 lg:px-10 lg:py-24">
          <div>
            <h2 className="max-w-[18ch] font-heading text-[clamp(1.9rem,5.6vw,3.2rem)] leading-[1.08] font-semibold tracking-[-0.032em] text-balance">
              Open it and look around.
            </h2>

            <p className="mt-6 max-w-[52ch] text-[1.02rem] leading-[1.6] text-plaster/85">
              The demo is furnished: a six-room family home with a year of
              household bills and a furnace two years past its expected life,
              and a two-unit rental with a tenant, an extracted lease with its
              original PDF, live and closed maintenance with real
              conversations, a year of rent, and a contractor. Every date is
              computed the moment it is built, so the calendar is never stale.
            </p>

            <DemoCta surface="cedar" className="mt-9" />

            <p className="mt-7 max-w-[52ch] text-[0.8rem] leading-relaxed text-plaster/80">
              The demo accounts are shared and everything in them is rebuilt
              nightly, so the credentials are printed on the sign-in page.
            </p>
          </div>

          {/* The same house the page opened with, after dark. */}
          <div className="-mx-4 sm:mx-0">
            <FloorPlan
              id="night-plan"
              plan={HOME_PLAN}
              tone="brass"
              night
              label="The same home plan after dark, its rooms lit"
              className="w-full"
            />
          </div>
        </div>
      </section>
    </>
  );
}
