import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";

/**
 * The empty state (T081).
 *
 * Before this the application had three shapes of "nothing here" — a Card, a
 * dashed box, and a bare grey line — and which one a list got depended on when
 * it was written. Seven surfaces invited the first action properly and the rest
 * reported a fact and stopped. This is the one shape, so the answer to "what do
 * I do now" is in the same place every time.
 *
 * Two variants, and the difference is structural rather than decorative:
 *
 *   * **plate** — the list *is* the page. It gets a sheet of its own.
 *   * **inset** — the list is a section inside a card that is already there
 *     (an appliance's warranties, a unit's leases). A card inside a card is
 *     always wrong, so this is a dashed rule and nothing else.
 *
 * `action` is a slot rather than a label-and-href, because most of these open a
 * dialog that is already built and carries its own trigger.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  variant = "plate",
  className,
}: {
  /** Optional: the inset variant often reads better without one. */
  icon?: LucideIcon;
  title: string;
  description: React.ReactNode;
  /** The first thing to do — a dialog trigger, a button, a link. */
  action?: React.ReactNode;
  variant?: "plate" | "inset";
  className?: string;
}) {
  const body = (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 text-center">
      {Icon ? (
        // Annotation weight, not accent: cedar belongs to the thing you press,
        // which on this surface is the button underneath.
        <Icon className="size-7 text-foreground/40" aria-hidden />
      ) : null}
      <p className={cn("font-heading text-base font-medium", Icon && "mt-3")}>
        {title}
      </p>
      <p className="mt-1.5 text-sm text-balance text-muted-foreground">
        {description}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );

  if (variant === "inset") {
    return (
      <div
        className={cn(
          "rounded-lg border border-dashed border-border py-7",
          className,
        )}
      >
        {body}
      </div>
    );
  }

  return <Card className={cn("py-12", className)}>{body}</Card>;
}
