import { Plate, PlateHeader } from "./Plate";

/**
 * The ledger and the calendar, side by side (T079).
 *
 * Figures are the demo world's shape rather than a real landlord's books —
 * said plainly in the caption under the section. The rent and the categories
 * are the ones the seeder writes; the totals are authored so the column adds
 * up, because a ledger that does not add up is worse than no ledger.
 */

const LEDGER: Array<[string, string]> = [
  ["Property tax", "3,960.00"],
  ["Repairs", "2,340.00"],
  ["Utilities", "1,742.00"],
  ["Insurance", "1,428.00"],
  ["Maintenance", "1,180.00"],
  ["Landscaping", "840.00"],
  ["Supplies", "312.00"],
];

const UPCOMING: Array<{
  date: string;
  what: string;
  where: string;
  amount?: string;
  tone: "cedar" | "brass";
}> = [
  {
    date: "1 Sep",
    what: "Rent due",
    where: "Unit A",
    amount: "1,850.00",
    tone: "cedar",
  },
  {
    date: "5 Sep",
    what: "Rent due",
    where: "Unit B",
    amount: "1,650.00",
    tone: "cedar",
  },
  {
    date: "12 Sep",
    what: "Furnace filter",
    where: "Maple Craftsman · every 3 months",
    tone: "brass",
  },
  {
    date: "24 Sep",
    what: "Warranty ends",
    where: "Refrigerator · HomeShield",
    tone: "brass",
  },
  {
    date: "12 Oct",
    what: "Lease ends",
    where: "Unit B · 30 days notice",
    tone: "cedar",
  },
];

export function MoneyCalendar() {
  return (
    <div className="mt-9 grid gap-5 lg:grid-cols-2">
      <Plate className="overflow-hidden">
        <PlateHeader
          title="Birchwood Duplex — expenses"
          detail="Last 12 months, by category · US dollars"
        />
        <dl className="px-4 py-2 sm:px-5">
          {LEDGER.map(([category, amount]) => (
            <div
              key={category}
              className="flex items-baseline gap-3 border-b border-espresso/[0.08] py-2.5 last:border-b-0"
            >
              <dt className="text-[0.9rem] text-espresso/75">{category}</dt>
              <span
                aria-hidden
                className="mb-1 h-px flex-1 bg-espresso/12"
              />
              <dd className="text-[0.92rem] font-medium text-espresso tabular-nums">
                {amount}
              </dd>
            </div>
          ))}
        </dl>
        <div className="flex items-baseline justify-between border-t border-espresso/15 px-4 py-3.5 sm:px-5">
          <span className="text-[0.78rem] tracking-[0.08em] text-espresso/68 uppercase">
            Total
          </span>
          <span className="font-heading text-[1.02rem] font-semibold text-espresso tabular-nums">
            $11,802.00
          </span>
        </div>
      </Plate>

      <Plate className="overflow-hidden">
        <PlateHeader title="What is coming" detail="Both properties, one view" />
        <ol className="px-4 py-2 sm:px-5">
          {UPCOMING.map((item) => (
            <li
              key={`${item.date}-${item.what}`}
              className="flex items-baseline gap-3 border-b border-espresso/[0.08] py-3 last:border-b-0"
            >
              <span
                aria-hidden
                className={`mt-1 size-1.5 shrink-0 rounded-full ${
                  item.tone === "cedar" ? "bg-cedar" : "bg-brass"
                }`}
              />
              <span className="w-[3.6rem] shrink-0 text-[0.82rem] text-espresso/68 tabular-nums">
                {item.date}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[0.92rem] font-medium text-espresso">
                  {item.what}
                </span>
                <span className="block text-[0.8rem] text-espresso/68">
                  {item.where}
                </span>
              </span>
              {item.amount ? (
                <span className="shrink-0 text-[0.9rem] text-espresso tabular-nums">
                  {item.amount}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      </Plate>
    </div>
  );
}
