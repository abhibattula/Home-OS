import Link from "next/link";

import { SiteFooter } from "@/components/features/marketing/SiteFooter";

const DIRECTION_CONTRACT = `<!--
  IMPECCABLE DIRECTION CONTRACT — HomeOS landing (M8, seed 053c3f50)

  THESIS: the floor plan is the page, not a picture inside it. HomeOS is shown
  by walking one house room by room. Refuses the stacked hero plus three-icon
  feature grid this category ships.
  OWN-WORLD: plaster ground, espresso hairlines at drafting weights, cedar as
  the one accent, brass for home mode and lamplight. Bricolage Grotesque
  display, Schibsted Grotesk text, tabular figures. Plates, rules and rails
  instead of card shells.
  STORY: a plan draws itself and lights up; each room names what HomeOS does
  there; a real cited lease field and a real triage prove it; the visitor opens
  the demo.
  FIRST VIEWPORT: headline and two actions left, the demo home's plan drawing
  itself right; the primary action stays above the fold at 360px.
  FORM: spatial index — the plan as the page's spine. Candidate 5 of 7.
  FINISH: unreviewed and undocumented is unfinished; this build ends with the
  finish review, the verdict, and DESIGN.md
-->`;

/**
 * Public marketing shell (T079). Renders with no Supabase environment at all —
 * nothing in this group touches the database, which is what lets the landing
 * page be the one surface that always works.
 */
export default function MarketingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="landing min-h-screen bg-plaster text-espresso">
      <div hidden dangerouslySetInnerHTML={{ __html: DIRECTION_CONTRACT }} />

      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6 lg:px-10">
        <Link
          href="/"
          className="font-heading text-lg font-semibold tracking-[-0.02em]"
        >
          Home<span className="text-cedar">OS</span>
        </Link>
        <Link
          href="/login"
          className="text-[0.9rem] text-espresso/70 underline decoration-espresso/25 underline-offset-4 transition-colors hover:text-cedar hover:decoration-cedar"
        >
          Sign in
        </Link>
      </header>

      <main>{children}</main>

      <SiteFooter />
    </div>
  );
}
