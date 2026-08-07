import type { Enums } from "@/lib/db";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

/**
 * Mode badge (T020) — brass tint for Home, cedar tint for Rental, per the
 * "well-kept house at golden hour" direction. Placeholder styling until the
 * /impeccable pass.
 */
export function PropertyModeBadge({
  mode,
  className,
}: {
  mode: Enums<"property_mode">;
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        mode === "home"
          ? "border-brass/50 bg-brass/15 text-espresso dark:text-brass"
          : "border-cedar/40 bg-cedar/10 text-cedar dark:border-cedar dark:text-plaster",
        className,
      )}
    >
      {mode === "home" ? "Home" : "Rental"}
    </Badge>
  );
}
