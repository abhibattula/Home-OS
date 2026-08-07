import { Plate, PlateHeader, Pip } from "./Plate";

/**
 * A maintenance request as the owner first sees it (T079).
 *
 * The request, the tenant's own description, and every line of the triage
 * below are the demo world's open request on Unit A, copied from
 * `supabase/seed/demo-world.ts`. The photograph is drawn rather than
 * photographed: a stock image of somebody else's sink would be the one
 * dishonest pixel on the page, and the drawing is in the same line language as
 * the floor plans anyway.
 */

const STEPS = [
  "Turn off the isolating valves under the sink",
  "Keep the cupboard empty and dry until it is looked at",
  "Book a plumber within a day or two — swelling board means it has been wet a while",
];

const QUESTIONS = [
  "Does it drip constantly, or only when the tap runs?",
  "Is the water clean or discoloured?",
];

function UnderSinkDrawing() {
  return (
    <svg
      viewBox="0 0 120 120"
      role="img"
      aria-label="Line drawing of the pipework under a kitchen sink, dripping into a bowl"
      className="aspect-square w-full"
    >
      <g
        fill="none"
        stroke="var(--color-espresso)"
        strokeOpacity="0.55"
        strokeWidth="1.6"
        strokeLinecap="round"
      >
        <rect x="10" y="10" width="100" height="100" rx="3" strokeWidth="2.2" />
        {/* Basin underside and drain */}
        <path d="M 34 28 H 86 L 78 40 H 42 Z" />
        <path d="M 60 40 V 70" />
        {/* P-trap */}
        <path d="M 60 70 A 13 13 0 0 0 86 70 V 50 H 104" />
        {/* Supply lines and isolating valves */}
        <path d="M 16 52 H 40" />
        <path d="M 46 52 H 52 V 40" />
        <path d="M 68 40 V 52 H 74" />
        <path d="M 80 52 H 96" />
        <circle cx="43" cy="52" r="3.2" />
        <circle cx="77" cy="52" r="3.2" />
      </g>
      <g fill="none" stroke="var(--color-cedar)" strokeWidth="1.6">
        <path d="M 73 84 a 2.6 3.4 0 1 0 0.1 0" />
        <path d="M 73 95 a 1.8 2.4 0 1 0 0.1 0" />
        <path d="M 56 106 a 18 7 0 0 0 36 0" />
      </g>
    </svg>
  );
}

export function TriageExample() {
  return (
    <Plate className="mt-9 overflow-hidden">
      <PlateHeader
        title="Kitchen sink drips under the cabinet"
        detail="Birchwood Duplex · Unit A · reported by the tenant"
        status={<Pip tone="brass">Open · high</Pip>}
      />

      <div className="grid items-start gap-5 px-4 py-5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-6 sm:px-5">
        <div className="w-24 shrink-0 self-start border border-espresso/20 bg-brass/[0.07] p-2 sm:w-full">
          <UnderSinkDrawing />
          <p className="mt-1 text-center text-[0.7rem] text-espresso/65">
            2 photos
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-[0.95rem] leading-relaxed text-espresso/80">
            “There is a slow drip from the pipework under the kitchen sink. I
            have put a bowl under it — it fills about half way overnight. The
            cupboard floor is starting to swell.”
          </p>

          <div className="mt-5 border-t border-espresso/10 pt-4">
            <p className="text-[0.72rem] tracking-[0.1em] text-espresso/65 uppercase">
              Suggested by triage
            </p>

            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
              {[
                ["Category", "Plumbing"],
                ["Urgency", "High"],
                ["A job for you?", "No — get a plumber"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[0.72rem] text-espresso/65">{k}</dt>
                  <dd className="text-[0.92rem] font-medium text-espresso">
                    {v}
                  </dd>
                </div>
              ))}
            </dl>

            <p className="mt-4 text-[0.92rem] leading-relaxed text-espresso/80">
              <span className="text-espresso/68">Likely cause — </span>a failed
              compression seal on the trap or the supply line, dripping steadily
              rather than under pressure.
            </p>

            <ol className="mt-4 space-y-1.5">
              {STEPS.map((step, i) => (
                <li
                  key={step}
                  className="grid grid-cols-[1.25rem_minmax(0,1fr)] text-[0.9rem] leading-relaxed text-espresso/80"
                >
                  <span className="text-cedar tabular-nums">{i + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>

            <p className="mt-4 text-[0.8rem] leading-relaxed text-espresso/68">
              It also has two questions for the tenant:{" "}
              {QUESTIONS.map((q) => `“${q}”`).join(" and ")}
            </p>
          </div>
        </div>
      </div>
    </Plate>
  );
}
