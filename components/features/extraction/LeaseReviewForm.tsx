"use client";
/**
 * Accept a lease extraction (T046, FR-011) — the human-in-the-loop step.
 *
 * Nothing the reader produced has touched the lease at this point. The form
 * below is the whole of the write: every value is editable, an edit beats the
 * extraction, and only pressing Accept copies anything into `leases`
 * (Constitution P3). Cancelling simply walks away — the job keeps its result
 * and the lease keeps its terms.
 */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";

import type { LeaseReview } from "@/lib/ai/review";
import { acceptLeaseExtraction } from "@/lib/db/extraction";
import { useDialogAction } from "@/components/features/shared/use-dialog-action";
import { CitedField } from "@/components/features/extraction/CitedField";
import { Button } from "@/components/ui/button";

export function LeaseReviewForm({
  propertyId,
  leaseId,
  jobId,
  review,
  alreadyAccepted,
}: {
  propertyId: string;
  leaseId: string;
  jobId: string;
  review: LeaseReview;
  /** True when this lease already carries this job — Accept then re-applies. */
  alreadyAccepted: boolean;
}) {
  const router = useRouter();
  const leaseHref = `/properties/${propertyId}/leases/${leaseId}`;
  const { onSubmit, pending, error } = useDialogAction(
    acceptLeaseExtraction,
    () => {
      router.push(leaseHref);
      router.refresh();
    },
  );

  const attention = review.fields.filter((field) => field.needsAttention).length;

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="leaseId" value={leaseId} />
      <input type="hidden" name="jobId" value={jobId} />

      <p className="text-sm text-muted-foreground">
        {attention === 0
          ? "Every field came back with a quote behind it. Check them anyway — you are the one signing off."
          : `${attention} field${attention === 1 ? "" : "s"} need${attention === 1 ? "s" : ""} you: they came back blank or the reader was unsure.`}
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        {review.fields.map((field) => (
          <div
            key={field.name}
            className={
              field.kind === "textarea" ? "sm:col-span-2" : undefined
            }
          >
            <CitedField field={field} />
          </div>
        ))}
      </div>

      {review.landlord || review.tenants.length > 0 ? (
        <div className="grid gap-1 rounded-lg border border-dashed border-border px-3 py-2.5">
          <p className="text-xs text-muted-foreground">
            Also read from the document — occupants stay yours to manage on the
            lease itself.
          </p>
          <p className="text-sm">
            {review.landlord ? <>Landlord: {review.landlord}. </> : null}
            {review.tenants.length > 0
              ? `Tenants: ${review.tenants.join(", ")}.`
              : null}
          </p>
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
          {pending
            ? "Saving…"
            : alreadyAccepted
              ? "Accept again"
              : "Accept these terms"}
        </Button>
        <Button variant="ghost" render={<Link href={leaseHref} />}>
          Cancel
        </Button>
        <span className="text-xs text-muted-foreground">
          Nothing is written to the lease until you accept.
        </span>
      </div>
    </form>
  );
}
