/**
 * The two chips every appliance surface repeats (T033, FR-011): what still
 * covers it, and how it is doing against its expected life. Server components
 * — pure render over facts computed in lib/validators/appliance.
 */
import { CircleAlert, ShieldCheck, ShieldOff, ShieldX } from "lucide-react";

import {
  WARRANTY_STATUS_LABELS,
  type ApplianceAge,
  type WarrantyStatus,
} from "@/lib/validators/appliance";
import { Badge } from "@/components/ui/badge";

export function WarrantyBadge({
  status,
  className,
}: {
  status: WarrantyStatus;
  className?: string;
}) {
  const label = WARRANTY_STATUS_LABELS[status];

  if (status === "active") {
    return (
      <Badge
        variant="outline"
        className={`border-cedar/30 bg-cedar/10 text-cedar ${className ?? ""}`}
      >
        <ShieldCheck data-icon="inline-start" />
        {label}
      </Badge>
    );
  }
  if (status === "expiring") {
    return (
      <Badge
        variant="outline"
        className={`border-brass/60 bg-brass/10 text-foreground ${className ?? ""}`}
      >
        <ShieldX data-icon="inline-start" />
        {label}
      </Badge>
    );
  }
  if (status === "expired") {
    return (
      <Badge variant="destructive" className={className}>
        <ShieldX data-icon="inline-start" />
        {label}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className={`text-muted-foreground ${className ?? ""}`}
    >
      <ShieldOff data-icon="inline-start" />
      {label}
    </Badge>
  );
}

/** "9 years old" — or, loudly, that it has outlived what was expected. */
export function LifespanBadge({
  age,
  className,
}: {
  age: ApplianceAge | null;
  className?: string;
}) {
  if (!age) {
    return (
      <Badge
        variant="outline"
        className={`text-muted-foreground ${className ?? ""}`}
      >
        Age unknown
      </Badge>
    );
  }

  const years = `${age.wholeYears} ${age.wholeYears === 1 ? "year" : "years"} old`;

  if (age.pastExpected) {
    return (
      <Badge variant="destructive" className={className}>
        <CircleAlert data-icon="inline-start" />
        Past expected life · {years}
      </Badge>
    );
  }

  if (age.yearsRemaining !== null && age.yearsRemaining <= 2) {
    return (
      <Badge
        variant="outline"
        className={`border-brass/60 bg-brass/10 text-foreground ${className ?? ""}`}
      >
        {years} · {Math.max(0, Math.round(age.yearsRemaining))} to go
      </Badge>
    );
  }

  return (
    <Badge variant="secondary" className={className}>
      {years}
      {age.expectedYears === null ? "" : ` of ${age.expectedYears}`}
    </Badge>
  );
}
