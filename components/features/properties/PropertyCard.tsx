import Link from "next/link";

import type { ManagedProperty } from "@/lib/db/properties";
import { formatAddress } from "@/lib/utils/format";
import {
  planForProperty,
  planLabel,
  planTone,
} from "@/components/features/properties/property-plan";
import { FloorPlan } from "@/components/features/shared/FloorPlan";

/**
 * A property, drawn (T081).
 *
 * The card that used to be a name, a badge and two counts is now a sheet: the
 * property's own plan across the top, generated from the rooms or units it
 * actually has, with a title block underneath in the same form the landing page
 * uses under its drawings — name and mode on one baseline, detail and address on
 * the next.
 *
 * The plan is `quiet`: drawn and tinted, but neither drawing itself nor
 * throwing light. The lit treatment is a moment and a moment happens once. What
 * moves on this page is the grid coming on, which is the card's own
 * `.lights-on` rule, staggered by `--d`.
 *
 * A property with nothing in it yet draws an empty envelope and says so in
 * words. That is not a failure state; it is what the drawing knows.
 */
export function PropertyCard({
  property,
  /** Place in the grid, so the lights come on in order. */
  index,
}: {
  property: ManagedProperty;
  index: number;
}) {
  const address = formatAddress(property);
  const rental = property.mode === "rental";
  const parts = property.part_names;
  const noun = rental ? "unit" : "room";

  const plan = planForProperty({ mode: property.mode, parts });

  const detail =
    parts.length === 0
      ? `No ${noun}s yet`
      : `${parts.length} ${noun}${parts.length === 1 ? "" : "s"}`;

  const people = `${property.member_count} ${
    property.member_count === 1 ? "member" : "members"
  }`;

  const open =
    property.open_request_count === 0
      ? "Nothing open"
      : `${property.open_request_count} open`;

  return (
    <Link
      href={`/properties/${property.id}`}
      style={{ "--d": index * 85 } as React.CSSProperties}
      className="lights-on group block rounded-xl bg-card ring-1 ring-foreground/10 transition-[box-shadow,--tw-ring-color] outline-none hover:ring-cedar/35 focus-visible:ring-2 focus-visible:ring-cedar"
    >
      {/* The drawing sits flush to the card's top corners, the way a plan is
          taped to the top of a sheet rather than floated in a frame. */}
      <div className="overflow-hidden rounded-t-xl border-b border-foreground/10 bg-plaster px-4 pt-4">
        <FloorPlan
          id={`plan-${property.id}`}
          plan={plan}
          tone={planTone(property.mode)}
          quiet
          label={planLabel(property.name, property.mode, parts.length)}
          className="w-full"
        />
      </div>

      <div className="px-4 py-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="font-heading text-base leading-snug font-medium tracking-tight">
            {property.name}
          </h2>
          <p
            className={`text-[0.72rem] font-medium tracking-[0.14em] uppercase ${
              rental ? "text-cedar" : "text-brass-ink"
            }`}
          >
            {rental ? "Rental mode" : "Home mode"}
          </p>
        </div>

        <p className="mt-1 text-sm text-muted-foreground">
          {address ?? "No address yet"}
        </p>

        <p className="mt-2.5 border-t border-foreground/10 pt-2.5 text-xs text-muted-foreground tabular-nums">
          {detail} <span className="text-foreground/25">·</span> {people}{" "}
          <span className="text-foreground/25">·</span> {open}
        </p>
      </div>
    </Link>
  );
}
