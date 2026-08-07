import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { parseLeaseReview } from "@/lib/ai/review";
import { getReviewJob, listJobsForProperty } from "@/lib/db/extraction";
import { getLease } from "@/lib/db/leases";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { ExtractionStatus } from "@/components/features/extraction/ExtractionStatus";
import { JobPicker } from "@/components/features/extraction/JobPicker";
import { LeaseReviewForm } from "@/components/features/extraction/LeaseReviewForm";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Lease extraction review (T046, FR-011).
 *
 * The contract this screen exists to keep: **the reader never writes a lease.**
 * The Edge Function fills in `extraction_jobs.result` and stops; a person reads
 * every field against the quote it came from, corrects what is wrong, and
 * presses Accept. Only then does anything reach the `leases` row, stamped with
 * the job it came from (Constitution P3, contracts/api-routes.md).
 *
 * Arriving without `?job=` is normal — "Fill from document" on the lease knows
 * the lease but not the paperwork — so the screen offers the reads it has.
 */
export default async function LeaseReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ propertyId: string; leaseId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ propertyId, leaseId }, query] = await Promise.all([
    params,
    searchParams,
  ]);
  const jobId = typeof query.job === "string" ? query.job : null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const membership = await getMembershipForProperty(supabase, user.id, propertyId);
  if (!membership) notFound();
  if (!MANAGEMENT_ROLES.includes(membership.role)) {
    redirect(`/portal/${propertyId}`);
  }

  const lease = await getLease(leaseId);
  if (!lease || lease.property_id !== propertyId) notFound();

  const basePath = `/properties/${propertyId}/leases/${leaseId}/review`;
  const leaseHref = `/properties/${propertyId}/leases/${leaseId}`;
  const job = jobId ? await getReviewJob(jobId) : null;
  const documentBelongs = job?.document?.property_id === propertyId;
  if (jobId && (!job || !documentBelongs)) notFound();

  const review =
    job?.status === "succeeded" ? parseLeaseReview(job.result) : null;

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 w-fit text-muted-foreground"
          render={<Link href={leaseHref} />}
        >
          <ArrowLeft data-icon="inline-start" />
          Back to the lease
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Fill from a document
          </h1>
          <Badge variant="secondary">{lease.unit?.name ?? "Lease"}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          HomeOS reads the lease and shows you what it found, with the sentence
          behind every number. Nothing reaches the lease until you accept it.
        </p>
      </div>

      {!job ? (
        <Card>
          <CardHeader>
            <CardTitle>Choose a document</CardTitle>
            <CardDescription>
              Every lease PDF filed against this property is read automatically
              when it is uploaded.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <JobPicker
              jobs={await listJobsForProperty(propertyId, "lease_extraction")}
              basePath={basePath}
              emptyMessage="No lease has been read yet. Upload the lease PDF to the Documents tab and it will be read automatically."
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="grid gap-1.5">
                  <CardTitle>{job.document?.title ?? "Document"}</CardTitle>
                  <CardDescription>
                    {job.model === "mock"
                      ? "Read with the offline fixtures (AI_MOCK)."
                      : job.model
                        ? `Read by ${job.model}.`
                        : "Waiting for the reader."}
                  </CardDescription>
                </div>
                {job.document ? (
                  <Button
                    variant="outline"
                    size="sm"
                    render={
                      <Link
                        href={`/properties/${propertyId}/documents/${job.document.id}`}
                      />
                    }
                  >
                    <ExternalLink data-icon="inline-start" />
                    Open the file
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="grid gap-3">
              <ExtractionStatus
                jobId={job.id}
                propertyId={propertyId}
                initialStatus={job.status}
                initialError={job.error}
                canRetry
              />
              {lease.extraction_job_id === job.id ? (
                <p className="text-xs text-muted-foreground">
                  These terms have already been accepted onto this lease.
                </p>
              ) : null}
            </CardContent>
          </Card>

          {job.status === "succeeded" && !review ? (
            <Alert variant="destructive">
              <AlertTitle>The result could not be read</AlertTitle>
              <AlertDescription>
                The reader finished, but what it returned does not match the
                shape a lease needs — so none of it is offered for acceptance.
                Retry the read above, or enter the terms by hand on the lease.
              </AlertDescription>
            </Alert>
          ) : null}

          {review ? (
            <Card>
              <CardHeader>
                <CardTitle>What the reader found</CardTitle>
                <CardDescription>
                  Every value is editable, and your edit wins. The quote under
                  each field is the sentence it came from.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <LeaseReviewForm
                  propertyId={propertyId}
                  leaseId={leaseId}
                  jobId={job.id}
                  review={review}
                  alreadyAccepted={lease.extraction_job_id === job.id}
                />
              </CardContent>
            </Card>
          ) : job.status === "succeeded" ? null : (
            <Card>
              <CardHeader>
                <CardTitle>Nothing to review yet</CardTitle>
                <CardDescription>
                  The fields appear here as soon as the read finishes — this
                  page updates itself.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-2">
                  {["Rent", "Due day", "Start date", "End date"].map((label) => (
                    <div
                      key={label}
                      className="grid gap-2 rounded-lg border border-dashed border-border px-3 py-2.5"
                    >
                      <p className="text-xs text-muted-foreground">{label}</p>
                      <div className="h-8 rounded-lg bg-muted" />
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
