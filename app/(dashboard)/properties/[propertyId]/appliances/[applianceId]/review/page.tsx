import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { parseWarrantyReview } from "@/lib/ai/review";
import { getAppliance } from "@/lib/db/appliances";
import { getReviewJob, listJobsForProperty } from "@/lib/db/extraction";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { ExtractionStatus } from "@/components/features/extraction/ExtractionStatus";
import { JobPicker } from "@/components/features/extraction/JobPicker";
import { WarrantyReviewForm } from "@/components/features/extraction/WarrantyReviewForm";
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
 * Warranty extraction review (T046, FR-011) — the appliance-side sibling of
 * the lease review screen, and deliberately the same shape: live status, one
 * editable field per extracted value with the quote it came from, and an
 * Accept that is the only thing which writes.
 *
 * It lives under the appliance because that is where a warranty belongs — a
 * policy has to be filed against the fridge it covers, and the appliance is
 * also where you can see what cover is already recorded.
 */
export default async function ApplianceReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ propertyId: string; applianceId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ propertyId, applianceId }, query] = await Promise.all([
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

  const appliance = await getAppliance(applianceId);
  if (!appliance || appliance.property_id !== propertyId) notFound();

  const basePath = `/properties/${propertyId}/appliances/${applianceId}/review`;
  const applianceHref = `/properties/${propertyId}/appliances/${applianceId}`;
  const job = jobId ? await getReviewJob(jobId) : null;
  if (jobId && (!job || job.document?.property_id !== propertyId)) notFound();

  const fields =
    job?.status === "succeeded" ? parseWarrantyReview(job.result) : null;

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 w-fit text-muted-foreground"
          render={<Link href={applianceHref} />}
        >
          <ArrowLeft data-icon="inline-start" />
          Back to {appliance.name}
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Fill cover from a document
          </h1>
          <Badge variant="secondary">{appliance.name}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          HomeOS reads the warranty and shows you what it found, with the
          sentence behind every term. Nothing is filed until you accept it.
        </p>
      </div>

      {!job ? (
        <Card>
          <CardHeader>
            <CardTitle>Choose a document</CardTitle>
            <CardDescription>
              Every PDF filed under Warranty is read automatically when it is
              uploaded.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <JobPicker
              jobs={await listJobsForProperty(propertyId, "warranty_extraction")}
              basePath={basePath}
              emptyMessage="No warranty has been read yet. Upload the policy PDF to the Documents tab under the Warranty category and it will be read automatically."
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
            <CardContent>
              <ExtractionStatus
                jobId={job.id}
                propertyId={propertyId}
                initialStatus={job.status}
                initialError={job.error}
                canRetry
              />
            </CardContent>
          </Card>

          {job.status === "succeeded" && !fields ? (
            <Alert variant="destructive">
              <AlertTitle>The result could not be read</AlertTitle>
              <AlertDescription>
                The reader finished, but what it returned does not match the
                shape a warranty needs — so none of it is offered for
                acceptance. Retry the read above, or add the policy by hand.
              </AlertDescription>
            </Alert>
          ) : null}

          {fields && job.document ? (
            <Card>
              <CardHeader>
                <CardTitle>What the reader found</CardTitle>
                <CardDescription>
                  Every value is editable, and your edit wins. The quote under
                  each field is the sentence it came from.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <WarrantyReviewForm
                  propertyId={propertyId}
                  applianceId={applianceId}
                  applianceName={appliance.name}
                  documentId={job.document.id}
                  jobId={job.id}
                  fields={fields}
                  warranties={appliance.warranties.map((warranty) => ({
                    id: warranty.id,
                    provider: warranty.provider,
                  }))}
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
                  {["Provider", "Policy number", "Coverage starts", "Coverage ends"].map(
                    (label) => (
                      <div
                        key={label}
                        className="grid gap-2 rounded-lg border border-dashed border-border px-3 py-2.5"
                      >
                        <p className="text-xs text-muted-foreground">{label}</p>
                        <div className="h-8 rounded-lg bg-muted" />
                      </div>
                    ),
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
