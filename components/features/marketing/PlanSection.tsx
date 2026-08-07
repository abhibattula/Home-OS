/**
 * A room in the page (T079).
 *
 * The landing page is structured as a building you walk down rather than a
 * stack of feature cards: one hairline runs the full height of the document
 * like a wall in section, and each section hangs off it as a room, annotated
 * down the rail the way a drawing is annotated. The rail label is set
 * vertically on purpose — it belongs to the drawing, not to the prose, and a
 * horizontal one directly above a heading would just be an eyebrow.
 */
export function PlanSection({
  room,
  mark,
  heading,
  id,
  children,
}: {
  room: string;
  /** The numeral this stop carries in the hero plan, when it is a room in it. */
  mark?: string;
  heading: React.ReactNode;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id}>
      <div className="mx-auto grid max-w-6xl grid-cols-[1.75rem_minmax(0,1fr)] px-4 sm:grid-cols-[3.5rem_minmax(0,1fr)] sm:px-6 lg:grid-cols-[9rem_minmax(0,1fr)] lg:px-10">
        <div className="relative flex justify-end border-r border-espresso/20 pr-1.5 lg:pr-4">
          {/* `py-*` is logical in Tailwind v4, so on a vertical-writing-mode
              element it becomes horizontal padding and the label swells to
              overlap the prose. The offset lives on `top` instead. */}
          <span className="sticky top-16 flex h-fit flex-col items-center gap-2 lg:top-24">
            {mark ? (
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-espresso/45 text-[0.7rem] font-semibold text-espresso tabular-nums lg:size-6">
                {mark}
              </span>
            ) : null}
            <span className="rail-label text-[0.7rem] font-medium text-espresso/70">
              {room}
            </span>
          </span>
          {/* Dimension tick, level with the heading. */}
          <span
            aria-hidden
            className="absolute top-[3.9rem] -right-2 h-px w-4 bg-espresso/25 lg:top-[5.4rem]"
          />
        </div>

        <div className="py-14 pl-4 sm:pl-6 lg:py-20 lg:pl-12">
          <h2 className="max-w-[22ch] font-heading text-[clamp(1.6rem,4.6vw,2.6rem)] leading-[1.12] font-semibold tracking-[-0.028em] text-balance text-espresso">
            {heading}
          </h2>
          {children}
        </div>
      </div>
    </section>
  );
}

/** Body copy at a readable measure, in the page's one prose style. */
export function Lead({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-6 max-w-[62ch] text-[1.02rem] leading-[1.65] text-espresso/75">
      {children}
    </p>
  );
}

/**
 * The line under an authored artifact that says what it is. Every plate on
 * this page shows the demo world's real data; this is where that is said out
 * loud rather than implied.
 */
export function Provenance({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-4 max-w-[62ch] text-[0.8rem] leading-relaxed text-espresso/68">
      {children}
    </p>
  );
}
