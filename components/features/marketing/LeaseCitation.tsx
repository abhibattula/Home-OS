import { Plate, PlateHeader, Pip } from "./Plate";

/**
 * The extraction review, as it actually comes back (T079).
 *
 * Every value and every quote below is copied verbatim from
 * `lib/ai/mock.ts` — the fixture that reads
 * `supabase/seed/fixtures/sample-lease.pdf`, which is the lease the demo world
 * ships with. Nothing here is written for the landing page, which is the whole
 * argument the section is making: the citation is the product, not the pitch.
 *
 * The accept controls are rendered as marks rather than buttons. A control on
 * a marketing page that cannot do the thing it names is a lie told in CSS.
 */

const FIELDS: Array<{
  label: string;
  value: string;
  page: number;
  quote: string;
}> = [
  {
    label: "Monthly rent",
    value: "$1,850.00",
    page: 1,
    quote: "Monthly rent of $1,850.00",
  },
  {
    label: "Due day",
    value: "1st of the month",
    page: 1,
    quote: "due on the first (1st) day of each month",
  },
  {
    label: "Term",
    value: "1 Sep 2026 – 31 Aug 2027",
    page: 1,
    quote: "commencing September 1, 2026",
  },
  {
    label: "Deposit",
    value: "$1,850.00",
    page: 2,
    quote: "security deposit of $1,850.00",
  },
  {
    label: "Late fee",
    value: "$75.00 after 5 days",
    page: 2,
    quote: "$75 late fee after a five (5) day grace period",
  },
  {
    label: "Notice period",
    value: "60 days",
    page: 3,
    quote: "sixty (60) days written notice",
  },
];

export function LeaseCitation() {
  return (
    <Plate className="mt-9 overflow-hidden">
      <PlateHeader
        title="sample-lease.pdf"
        detail="Unit A · 3 pages · two passes, 8 fields"
        status={<Pip tone="brass">Waiting for you</Pip>}
      />

      {/* One `div` per pair, holding `dt` and `dd` as its direct children —
          the only wrapper a description list is allowed. */}
      <dl className="divide-y divide-espresso/10">
        {FIELDS.map((field) => (
          <div
            key={field.label}
            className="grid gap-1.5 px-4 py-4 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:gap-6 sm:px-5"
          >
            <dt className="pt-0.5 text-[0.78rem] tracking-[0.06em] text-espresso/68 uppercase">
              {field.label}
            </dt>
            <dd>
              <p className="text-[1.05rem] font-medium text-espresso">
                {field.value}
              </p>
              <div className="mt-2 border-l border-cedar/40 pl-3 sm:pl-4">
                <p className="text-[0.9rem] leading-relaxed text-espresso/80 italic">
                  “{field.quote}”
                </p>
                <p className="mt-1 text-[0.75rem] text-espresso/65">
                  sample-lease.pdf · page {field.page}
                </p>
              </div>
            </dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-espresso/10 bg-espresso/[0.025] px-4 py-3.5 sm:px-5">
        <span className="rounded-lg bg-cedar px-3.5 py-2 text-[0.82rem] font-medium text-plaster">
          Accept all
        </span>
        <span className="text-[0.82rem] text-espresso/68">
          or accept them one at a time
        </span>
      </div>
    </Plate>
  );
}
