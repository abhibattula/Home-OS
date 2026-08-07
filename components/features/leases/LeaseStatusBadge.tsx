import type { Enums } from "@/lib/db";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

const STATUS_STYLES: Record<Enums<"lease_status">, string> = {
  draft: "border-border bg-muted text-muted-foreground",
  active: "border-cedar/40 bg-cedar/10 text-cedar dark:text-plaster",
  ended: "border-border bg-transparent text-muted-foreground",
  renewed: "border-brass/50 bg-brass/15 text-espresso dark:text-brass",
};

const STATUS_LABELS: Record<Enums<"lease_status">, string> = {
  draft: "Draft",
  active: "Active",
  ended: "Ended",
  renewed: "Renewed",
};

/** Lease status chip — cedar for the live one, brass for a renewal. */
export function LeaseStatusBadge({
  status,
  className,
}: {
  status: Enums<"lease_status">;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn(STATUS_STYLES[status], className)}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}
