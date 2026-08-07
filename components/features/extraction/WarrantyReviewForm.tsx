"use client";
/**
 * Accept a warranty extraction onto an appliance (T046, FR-011).
 *
 * Same contract as the lease review: nothing is written until Accept, every
 * value is editable, and the quote that produced it stays on screen. The one
 * difference is where it lands — an appliance can carry several policies (a
 * manufacturer warranty and an extended plan), so acceptance either files a
 * new one or replaces a specific existing policy.
 */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";

import type { ReviewField } from "@/lib/ai/review";
import { acceptWarrantyExtraction } from "@/lib/db/extraction";
import type { Tables } from "@/lib/db";
import { useDialogAction } from "@/components/features/shared/use-dialog-action";
import { CitedField } from "@/components/features/extraction/CitedField";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30";

export function WarrantyReviewForm({
  propertyId,
  applianceId,
  applianceName,
  documentId,
  jobId,
  fields,
  warranties,
}: {
  propertyId: string;
  applianceId: string;
  applianceName: string;
  documentId: string;
  jobId: string;
  fields: ReviewField[];
  /** Existing policies on this appliance — one of them may be replaced. */
  warranties: Pick<Tables<"warranties">, "id" | "provider">[];
}) {
  const router = useRouter();
  const applianceHref = `/properties/${propertyId}/appliances/${applianceId}`;
  const { onSubmit, pending, error } = useDialogAction(
    acceptWarrantyExtraction,
    () => {
      router.push(applianceHref);
      router.refresh();
    },
  );

  const attention = fields.filter((field) => field.needsAttention).length;

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="applianceId" value={applianceId} />
      <input type="hidden" name="documentId" value={documentId} />
      <input type="hidden" name="jobId" value={jobId} />

      <p className="text-sm text-muted-foreground">
        {attention === 0
          ? `Every field came back with a quote behind it. Check them, then file the cover against ${applianceName}.`
          : `${attention} field${attention === 1 ? "" : "s"} need${attention === 1 ? "s" : ""} you: they came back blank or the reader was unsure.`}
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((field) => (
          <CitedField key={field.name} field={field} />
        ))}
      </div>

      {warranties.length > 0 ? (
        <div className="grid gap-2">
          <Label htmlFor="warranty-target">File this as</Label>
          <select id="warranty-target" name="warrantyId" defaultValue="" className={selectClass}>
            <option value="">A new policy on {applianceName}</option>
            {warranties.map((warranty) => (
              <option key={warranty.id} value={warranty.id}>
                Replace the {warranty.provider} policy
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          <Check data-icon="inline-start" />
          {pending ? "Saving…" : "Accept this cover"}
        </Button>
        <Button variant="ghost" render={<Link href={applianceHref} />}>
          Cancel
        </Button>
        <span className="text-xs text-muted-foreground">
          Nothing is written to the appliance until you accept.
        </span>
      </div>
    </form>
  );
}
