import type { Enums } from "@/lib/db";
import { cn } from "@/lib/utils";
import {
  PRIORITY_LABELS,
  REQUEST_CATEGORY_LABELS,
  REQUEST_STATUS_LABELS,
} from "@/lib/validators/maintenance";
import { Badge } from "@/components/ui/badge";

/**
 * The three chips a maintenance request wears everywhere (T054) — status,
 * priority, category — so a row in the list and the header on the detail page
 * cannot drift apart.
 *
 * Colour carries meaning here, so it is never the only carrier: every chip
 * reads as a word first. Brass = waiting on a person, cedar = moving or done,
 * muted = closed, destructive = urgent.
 */

const STATUS_STYLES: Record<Enums<"request_status">, string> = {
  open: "border-brass/50 bg-brass/15 text-espresso dark:text-brass",
  assigned: "border-border bg-muted text-foreground",
  in_progress: "border-cedar/40 bg-cedar/10 text-cedar dark:text-plaster",
  completed: "border-cedar/30 bg-transparent text-cedar dark:text-plaster",
  cancelled: "border-border bg-transparent text-muted-foreground",
};

const PRIORITY_STYLES: Record<Enums<"priority">, string> = {
  urgent: "border-destructive/40 bg-destructive/10 text-destructive",
  high: "border-brass/50 bg-brass/15 text-espresso dark:text-brass",
  medium: "border-border bg-transparent text-muted-foreground",
  low: "border-border bg-transparent text-muted-foreground",
};

export function RequestStatusBadge({
  status,
  className,
}: {
  status: Enums<"request_status">;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn(STATUS_STYLES[status], className)}>
      {REQUEST_STATUS_LABELS[status]}
    </Badge>
  );
}

export function PriorityBadge({
  priority,
  className,
}: {
  priority: Enums<"priority">;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn(PRIORITY_STYLES[priority], className)}>
      {PRIORITY_LABELS[priority]}
      {priority === "urgent" || priority === "high" ? " priority" : ""}
    </Badge>
  );
}

export function CategoryBadge({
  category,
  className,
}: {
  category: Enums<"request_category">;
  className?: string;
}) {
  return (
    <Badge variant="secondary" className={className}>
      {REQUEST_CATEGORY_LABELS[category]}
    </Badge>
  );
}
