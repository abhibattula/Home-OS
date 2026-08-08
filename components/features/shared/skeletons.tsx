import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The shapes the application's `loading.tsx` files are built from (T081).
 *
 * A loading state is a promise about what is arriving, so these mirror the real
 * pages closely enough that nothing jumps when the content lands: the same
 * heading block, the same grid, the same row rhythm. Anything vaguer than that
 * is a spinner wearing a costume.
 *
 * All of it is `aria-hidden` through `Skeleton` and announced once by the
 * wrapper instead, so a screen reader hears "Loading" rather than a recital of
 * two dozen empty boxes.
 */
export function LoadingRegion({
  label,
  className,
  children,
}: {
  /** What is loading, in words. */
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="status" aria-live="polite" className={cn("grid gap-6", className)}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** Title, one line of support, and the page's primary action. */
export function PageHeaderSkeleton({ action = true }: { action?: boolean }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="grid gap-2">
        <Skeleton className="h-7 w-52" />
        <Skeleton className="h-4 w-64" />
      </div>
      {action ? <Skeleton className="h-8 w-32 rounded-lg" /> : null}
    </div>
  );
}

/**
 * The dashboard's property cards: a plan across the top, a title block under
 * it. The plan block keeps the drawing's aspect so the grid does not reflow
 * when the real cards arrive.
 */
export function PlanCardGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-xl bg-card ring-1 ring-foreground/10">
          <div className="rounded-t-xl border-b border-foreground/10 bg-plaster p-4">
            <Skeleton className="aspect-[600/320] w-full rounded-sm" />
          </div>
          <div className="grid gap-2 px-4 py-3.5">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-52" />
            <Skeleton className="mt-1 h-3 w-36" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A stack of list rows — messages, notifications, tasks, requests. */
export function RowsSkeleton({
  count = 5,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="flex items-start gap-3 rounded-lg border border-border px-3 py-3"
        >
          <Skeleton className="size-7 shrink-0 rounded-lg" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-4" style={{ width: `${72 - i * 7}%` }} />
            <Skeleton className="h-3 w-28" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A card with a heading strip and a few lines of content. */
export function CardsSkeleton({
  count = 2,
  lines = 3,
}: {
  count?: number;
  lines?: number;
}) {
  return (
    <div className="grid gap-4">
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} className="gap-3">
          <div className="grid gap-2 px-4">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3.5 w-32" />
          </div>
          <div className="grid gap-2 px-4">
            {Array.from({ length: lines }, (_, l) => (
              <Skeleton
                key={l}
                className="h-3.5"
                style={{ width: `${88 - l * 12}%` }}
              />
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

/** The property tab strip, so the tabs do not appear to arrive twice. */
export function TabsSkeleton({ count = 7 }: { count?: number }) {
  return (
    <div className="flex flex-wrap gap-2">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton
          key={i}
          className="h-7 rounded-lg"
          style={{ width: `${62 + ((i * 17) % 34)}px` }}
        />
      ))}
    </div>
  );
}
