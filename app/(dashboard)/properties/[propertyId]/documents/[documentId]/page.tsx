import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CircleAlert, ExternalLink } from "lucide-react";

import { deleteDocument, getDocument, getSignedUrl } from "@/lib/db/documents";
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
import { DocumentShareToggle } from "@/components/features/documents/DocumentShareToggle";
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

  const signed = await getSignedUrl(documentId);
  const mime = document.mime_type ?? "";
  const pdf = isPdfMime(mime);
  const image = isImageMime(mime);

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
