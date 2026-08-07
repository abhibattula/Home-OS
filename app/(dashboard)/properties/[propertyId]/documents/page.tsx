import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CircleAlert, FileText, ImageIcon, Sparkles, Users } from "lucide-react";

import { listDocuments } from "@/lib/db/documents";
import { listJobsForProperty } from "@/lib/db/extraction";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { formatIsoDate } from "@/lib/utils/format";
import type { Enums } from "@/lib/db";
import {
  DOC_CATEGORY_LABELS,
  formatBytes,
  isPdfMime,
} from "@/lib/validators/document";
import { UploadDocumentDialog } from "@/components/features/documents/UploadDocumentDialog";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * Document vault (T034, FR-012/FR-023) — leases, warranties, manuals,
 * receipts.
 *
 * Files live in a private bucket and are only ever read through short-lived
 * signed URLs, so nothing on this page links at Storage directly: a card
 * points at the detail route, which mints a link when you actually open it.
 */
export default async function PropertyDocumentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ propertyId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ propertyId }, query] = await Promise.all([params, searchParams]);
  const error = typeof query.error === "string" ? query.error : undefined;
  const selected = typeof query.category === "string" ? query.category : null;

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

  const property = membership.property;
  const [documents, jobs] = await Promise.all([
    listDocuments(propertyId),
    listJobsForProperty(propertyId),
  ]);

  // Newest read per document — the list only ever shows the current state.
  const jobByDocument = new Map<string, (typeof jobs)[number]>();
  for (const job of jobs) {
    if (!jobByDocument.has(job.document_id)) jobByDocument.set(job.document_id, job);
  }

  const counts = new Map<Enums<"doc_category">, number>();
  for (const document of documents) {
    counts.set(document.category, (counts.get(document.category) ?? 0) + 1);
  }
  const chips = [...counts.entries()].sort((a, b) =>
    DOC_CATEGORY_LABELS[a[0]].localeCompare(DOC_CATEGORY_LABELS[b[0]]),
  );

  const visible = selected
    ? documents.filter((document) => document.category === selected)
    : documents;
  const sharedCount = documents.filter(
    (document) => document.shared_with_tenants,
  ).length;

  const basePath = `/properties/${propertyId}/documents`;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {property.name}
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        <p className="text-sm text-muted-foreground">Documents</p>
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      {error ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {documents.length === 0
            ? "The vault is empty."
            : `${documents.length} document${documents.length === 1 ? "" : "s"}${
                sharedCount > 0 ? ` · ${sharedCount} shared with members` : ""
              }.`}
        </p>
        <UploadDocumentDialog propertyId={propertyId} />
      </div>

      {chips.length > 0 ? (
        <nav
          aria-label="Filter by category"
          className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4"
        >
          <Link
            href={basePath}
            aria-current={selected ? undefined : "true"}
            className={cn(
              "rounded-4xl border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors",
              selected
                ? "border-border text-muted-foreground hover:text-foreground"
                : "border-cedar/40 bg-cedar/10 text-cedar",
            )}
          >
            All {documents.length}
          </Link>
          {chips.map(([category, count]) => {
            const active = selected === category;
            return (
              <Link
                key={category}
                href={`${basePath}?category=${category}`}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "rounded-4xl border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                  active
                    ? "border-cedar/40 bg-cedar/10 text-cedar"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {DOC_CATEGORY_LABELS[category]} {count}
              </Link>
            );
          })}
        </nav>
      ) : null}

      {documents.length === 0 ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <FileText className="mx-auto size-8 text-muted-foreground" />
            <CardTitle>Put the paperwork somewhere findable</CardTitle>
            <CardDescription className="max-w-sm">
              Leases, insurance policies, appliance manuals, receipts. Upload a
              PDF or snap a photo — HomeOS resizes photos before they leave your
              device, and nothing is ever public.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <UploadDocumentDialog propertyId={propertyId} />
          </CardContent>
        </Card>
      ) : visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          Nothing filed under that category yet.
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((document) => {
            const pdf = isPdfMime(document.mime_type ?? "");
            const job = jobByDocument.get(document.id);
            return (
              <Card key={document.id}>
                <CardHeader>
                  <div className="flex items-start gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-cedar/10 text-cedar">
                      {pdf ? (
                        <FileText className="size-4" />
                      ) : (
                        <ImageIcon className="size-4" />
                      )}
                    </span>
                    <div className="grid min-w-0 flex-1 gap-1.5">
                      <CardTitle className="truncate text-base">
                        <Link
                          href={`${basePath}/${document.id}`}
                          className="transition-colors hover:text-cedar"
                        >
                          {document.title}
                        </Link>
                      </CardTitle>
                      <CardDescription className="truncate">
                        {formatIsoDate(document.created_at.slice(0, 10))}
                        {document.size_bytes
                          ? ` · ${formatBytes(document.size_bytes)}`
                          : ""}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  <Badge variant="secondary">
                    {DOC_CATEGORY_LABELS[document.category]}
                  </Badge>
                  {document.shared_with_tenants ? (
                    <Badge
                      variant="outline"
                      className="border-cedar/30 bg-cedar/10 text-cedar"
                    >
                      <Users data-icon="inline-start" />
                      Shared
                    </Badge>
                  ) : null}
                  {job ? (
                    <Badge
                      variant={job.status === "failed" ? "destructive" : "outline"}
                      render={<Link href={`${basePath}/${document.id}`} />}
                    >
                      <Sparkles data-icon="inline-start" />
                      {job.status === "succeeded"
                        ? "Read"
                        : job.status === "failed"
                          ? "Read failed"
                          : "Reading…"}
                    </Badge>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
