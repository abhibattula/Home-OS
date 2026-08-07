/**
 * The paper an artifact is drawn on (T079).
 *
 * Every authored example on the landing page — the extraction review, the
 * triage card, the ledger — sits on the same surface: a shade lighter than the
 * plaster ground, bounded by an espresso hairline at the drafting weight the
 * plans use, square-cornered, sitting flat. Not a card: a drawing sheet does
 * not have rounded corners and does not float, and the rounded-and-shadowed
 * panel is exactly the shape this page set out not to be.
 */
export function Plate({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`border border-espresso/20 bg-[#FFFCF5] ${className}`}
    >
      {children}
    </div>
  );
}

/** The strip across the top of a plate: what this thing is, and its state. */
export function PlateHeader({
  title,
  detail,
  status,
}: {
  title: string;
  detail?: string;
  status?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-espresso/10 px-4 py-3 sm:px-5">
      <div className="min-w-0">
        <p className="truncate text-[0.92rem] font-medium text-espresso">
          {title}
        </p>
        {detail ? (
          <p className="mt-0.5 text-[0.78rem] text-espresso/68">
            {detail}
          </p>
        ) : null}
      </div>
      {status}
    </div>
  );
}

/**
 * A state marker, set as a ruled box rather than a pill — the same reason the
 * plate is square. Brass for "waiting on you", cedar for settled.
 */
export function Pip({
  tone,
  children,
}: {
  tone: "cedar" | "brass";
  children: React.ReactNode;
}) {
  const styles =
    tone === "cedar"
      ? "border-cedar/45 bg-cedar/10 text-cedar"
      : "border-brass/60 bg-brass/15 text-[#6B5410]";
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 border px-2 py-0.5 text-[0.7rem] font-medium tracking-[0.08em] uppercase ${styles}`}
    >
      {children}
    </span>
  );
}
