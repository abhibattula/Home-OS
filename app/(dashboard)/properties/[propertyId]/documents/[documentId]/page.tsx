import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CircleAlert, ExternalLink, Sparkles } from "lucide-react";

import { listAppliances } from "@/lib/db/appliances";
import { deleteDocument, getDocument, getSignedUrl } from "@/lib/db/documents";
import { listJobsForDocument } from "@/lib/db/extraction";
import { listLeasesByUnit } from "@/lib/db/leases";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { formatIsoDate } from "@/lib/utils/format";
import {
  DOC_CATEGORY_LABELS,
  formatBytes,
  isImageMime,
  isPdfMime,
} from "@/lib/validators/document";
import { DocumentDialog } from "@/components/features/documents/DocumentDialog";
import { DocumentQa } from "@/components/features/documents/DocumentQa";
import { DocumentShareToggle } from "@/components/features/documents/DocumentShareToggle";
import { ExtractionStatus } from "@/components/features/extraction/ExtractionStatus";
import { ConfirmRedirectDeleteDialog } from "@/components/features/shared/ConfirmRedirectDeleteDialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Document detail (T034, FR-012/FR-023): the file itself, its metadata, and
 * the share switch.
 *
 * The preview URL is minted per request and expires in minutes — the bucket is
 * private and there is no other way in. That is why this is a server component
 * rather than a client viewer: the link never exists in a bundle, only in the
 * HTML of one authenticated response.
 */
export default async function DocumentDetailPage({
  params,
}: {
  params: Promise<{ propertyId: string; documentId: string }>;
}) {
  const { propertyId, documentId } = await params;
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

  const document = await getDocument(documentId);
  if (!document || document.property_id !== propertyId) notFound();

  const [signed, jobs] = await Promise.all([
    getSignedUrl(documentId),
    listJobsForDocument(documentId),
  ]);
  const mime = document.mime_type ?? "";
  const pdf = isPdfMime(mime);
  const image = isImageMime(mime);

  // The newest read is the one worth showing; older attempts are provenance.
  const job = jobs[0] ?? null;
  const acceptable =
    job?.status === "succeeded" &&
    (job.job_type === "lease_extraction" || job.job_type === "warranty_extraction");

  // Where an accepted extraction could land. Fetched only when there is
  // something to accept, so a receipt costs no extra queries.
  const leases =
    acceptable && job.job_type === "lease_extraction"
      ? (await listLeasesByUnit(propertyId)).flatMap((group) =>
          group.leases.map((lease) => ({
            id: lease.id,
            label: `${group.unit.name} · ${formatIsoDate(lease.start_date)} – ${formatIsoDate(lease.end_date)}`,
          })),
        )
      : [];
  const appliances =
    acceptable && job.job_type === "warranty_extraction"
      ? (await listAppliances(propertyId)).map((appliance) => ({
          id: appliance.id,
          label: appliance.name,
        }))
      : [];
  const targets = leases.length > 0 ? leases : appliances;
  const targetPath = leases.length > 0 ? "leases" : "appliances";

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 w-fit text-muted-foreground"
          render={<Link href={`/properties/${propertyId}/documents`} />}
        >
          <ArrowLeft data-icon="inline-start" />
          All documents
        </Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          {document.title}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">
            {DOC_CATEGORY_LABELS[document.category]}
          </Badge>
          {document.shared_with_tenants ? (
            <Badge
              variant="outline"
              className="border-cedar/30 bg-cedar/10 text-cedar"
            >
              Shared with members
            </Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              Owner and manager only
            </Badge>
          )}
        </div>
      </div>

      {signed.error ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{signed.error}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <CardTitle>Preview</CardTitle>
              <CardDescription>
                Opened through a link that expires in five minutes — the file
                store itself is never public.
              </CardDescription>
            </div>
            {signed.url ? (
              <Button
                variant="outline"
                size="sm"
                render={
                  <a href={signed.url} target="_blank" rel="noreferrer noopener" />
                }
              >
                <ExternalLink data-icon="inline-start" />
                Open
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {!signed.url ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-10 text-center text-sm text-muted-foreground">
              The file could not be opened right now.
            </p>
          ) : pdf ? (
            <iframe
              src={signed.url}
              title={document.title}
              className="h-[70dvh] w-full rounded-lg border border-border bg-muted"
            />
          ) : image ? (
            // A signed URL points at a per-request host, which next/image
            // cannot be configured for; a plain img is the honest choice.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={signed.url}
              alt={document.title}
              className="max-h-[70dvh] w-full rounded-lg border border-border object-contain"
            />
          ) : (
            <p className="rounded-lg border border-dashed border-border px-3 py-10 text-center text-sm text-muted-foreground">
              No inline preview for this file type — use Open to download it.
            </p>
          )}
        </CardContent>
      </Card>

      {job ? (
        <Card>
          <CardHeader>
            <CardTitle>What HomeOS read</CardTitle>
            <CardDescription>
              PDFs are read once when they are filed. Nothing a reader finds is
              copied anywhere until a person accepts it.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <ExtractionStatus
              jobId={job.id}
              propertyId={propertyId}
              initialStatus={job.status}
              initialError={job.error}
              canRetry
            />

            {document.ai_summary ? (
              <p className="text-sm whitespace-pre-line">
                {document.ai_summary}
              </p>
            ) : null}

            {acceptable ? (
              targets.length > 0 ? (
                <div className="grid gap-2">
                  <p className="text-sm font-medium">
                    {targetPath === "leases"
                      ? "Review these terms against a lease"
                      : "Review this cover against an appliance"}
                  </p>
                  <ul className="grid gap-2">
                    {targets.map((target) => (
                      <li key={target.id}>
                        <Link
                          href={`/properties/${propertyId}/${targetPath}/${target.id}/review?job=${job.id}`}
                          className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm transition-colors hover:border-cedar/40 hover:text-cedar"
                        >
                          <Sparkles className="size-4 shrink-0" />
                          {target.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="rounded-lg border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
                  {job.job_type === "lease_extraction"
                    ? "Add a lease to this property and you can fill its terms from this document."
                    : "Add the appliance this policy covers and you can file the cover against it."}
                </p>
              )
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Ask this document</CardTitle>
          <CardDescription>
            Answers come from this file&apos;s own text — the passages the
            reader kept, and the summary above.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DocumentQa
            documentId={document.id}
            hasText={Boolean(
              document.extracted_text?.trim() || document.ai_summary?.trim(),
            )}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <CardTitle>Details</CardTitle>
              <CardDescription>
                Filed {formatIsoDate(document.created_at.slice(0, 10))}
                {document.size_bytes
                  ? ` · ${formatBytes(document.size_bytes)}`
                  : ""}
                {document.mime_type ? ` · ${document.mime_type}` : ""}
              </CardDescription>
            </div>
            <DocumentDialog propertyId={propertyId} document={document} />
          </div>
        </CardHeader>
        <CardContent>
          <DocumentShareToggle
            propertyId={propertyId}
            documentId={document.id}
            shared={document.shared_with_tenants}
          />
        </CardContent>
      </Card>

      <Card className="border-destructive/30">
        <CardHeader>
          <CardTitle>Danger zone</CardTitle>
          <CardDescription>
            Deleting removes the record and the file behind it. Anything
            pointing at it — a lease, a warranty, an appliance manual — simply
            loses the link.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <ConfirmRedirectDeleteDialog
            action={deleteDocument}
            fields={{ id: document.id, propertyId }}
            title={`Delete ${document.title}?`}
            description="The file is removed from storage permanently. There is no undo."
            triggerLabel="Delete document"
            confirmLabel="Delete forever"
          />
        </CardFooter>
      </Card>
    </div>
  );
}
