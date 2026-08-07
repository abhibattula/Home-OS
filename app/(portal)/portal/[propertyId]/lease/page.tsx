import { redirect } from "next/navigation";
import { Check, ExternalLink, FileText, Minus } from "lucide-react";

import { listSharedDocuments, type DocumentWithUrl } from "@/lib/db/documents";
import { listLeasesForUnit, type LeaseDetail } from "@/lib/db/leases";
import { getMembershipForProperty } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { addDays, daysBetween, todayIso } from "@/lib/utils/dates";
import { formatIsoDate, ordinalDay } from "@/lib/utils/format";
import { formatCents } from "@/lib/utils/money";
import { DOC_CATEGORY_LABELS, formatBytes } from "@/lib/validators/document";
import { parseLeasePolicies } from "@/lib/validators/lease";
import { LeaseStatusBadge } from "@/components/features/leases/LeaseStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/** Friendly stand-in for every role that has no lease to look at. */
function NoLease({ description }: { description: string }) {
  return (
    <Card className="items-center py-12 text-center">
      <CardHeader className="items-center">
        <FileText className="mx-auto size-8 text-muted-foreground" />
        <CardTitle>No lease to show</CardTitle>
        <CardDescription className="max-w-sm">{description}</CardDescription>
      </CardHeader>
    </Card>
  );
}

function Term({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium tabular-nums">{value}</dd>
      {hint ? <dd className="text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

function PolicyRow({ label, allowed }: { label: string; allowed: boolean }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {allowed ? (
        <Check className="size-4 text-cedar" />
      ) : (
        <Minus className="size-4 text-muted-foreground" />
      )}
      <span>
        {label} {allowed ? "allowed" : "not allowed"}
      </span>
    </div>
  );
}

/**
 * Everything the landlord ticked "share with members" (T034, FR-012).
 * Each link is a signed URL minted for this request and dead within minutes —
 * the bucket is private and there is no other route to the file.
 */
function SharedDocuments({ documents }: { documents: DocumentWithUrl[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Shared documents</CardTitle>
        <CardDescription>
          What your property manager has shared with you. Links open the file
          directly and expire after a few minutes.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {documents.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            Nothing has been shared with you yet.
          </p>
        ) : (
          <ul className="grid gap-2">
            {documents.map((document) => (
              <li
                key={document.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-3 py-2.5"
              >
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {document.title}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {DOC_CATEGORY_LABELS[document.category]}
                    {document.size_bytes
                      ? ` · ${formatBytes(document.size_bytes)}`
                      : ""}
                  </p>
                </div>
                {document.url ? (
                  <Button
                    variant="outline"
                    size="sm"
                    render={
                      <a
                        href={document.url}
                        target="_blank"
                        rel="noreferrer noopener"
                      />
                    }
                  >
                    <ExternalLink data-icon="inline-start" />
                    Open
                  </Button>
                ) : (
                  <Badge variant="outline" className="text-muted-foreground">
                    Unavailable
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Portal lease view (T038/T034, FR-010/FR-012) — read-only, and only ever the
 * caller's own unit.
 *
 * Leases carry rent, deposit and fee amounts, so 0004_structure.sql grants
 * read access to owner|manager and to the tenant of that unit alone: family
 * and contractor members get nothing, by design. This page mirrors that rule
 * in the UI so the empty state explains itself instead of looking broken.
 *
 * Shared documents follow a different rule and so appear for every portal
 * role: `shared_with_tenants` is the landlord's explicit decision, and the
 * SELECT policy on `documents` enforces it independently of the lease.
 */
export default async function PortalLeasePage({
  params,
}: {
  params: Promise<{ propertyId: string }>;
}) {
  const { propertyId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const membership = await getMembershipForProperty(supabase, user.id, propertyId);
  if (!membership) redirect("/login");

  const sharedDocuments = await listSharedDocuments(propertyId);

  if (membership.role !== "tenant") {
    return (
      <div className="grid gap-6">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Lease &amp; documents
        </h1>
        <NoLease
          description={
            membership.role === "contractor"
              ? "Lease terms stay between the owner and the tenant. Your work assignments live on the Maintenance tab."
              : "Lease terms are shared with the tenant of a unit only. You can still see maintenance and anything shared with you."
          }
        />
        <SharedDocuments documents={sharedDocuments} />
      </div>
    );
  }

  if (!membership.unit_id) {
    return (
      <div className="grid gap-6">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Lease &amp; documents
        </h1>
        <NoLease description="Your account isn't linked to a unit yet. Ask the property manager to set that up and your lease will appear here." />
        <SharedDocuments documents={sharedDocuments} />
      </div>
    );
  }

  const leases = await listLeasesForUnit(propertyId, membership.unit_id);
  const lease = pickLease(leases);

  if (!lease) {
    return (
      <div className="grid gap-6">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Lease &amp; documents
        </h1>
        <NoLease description="No lease has been recorded for your unit yet. Once the manager files it, the full terms show up here." />
        <SharedDocuments documents={sharedDocuments} />
      </div>
    );
  }

  const policies = parseLeasePolicies(lease.policies);
  const today = todayIso();
  const daysToEnd = daysBetween(today, lease.end_date);
  const noticeBy = addDays(lease.end_date, -lease.notice_period_days);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Your lease
          </h1>
          <LeaseStatusBadge status={lease.status} />
        </div>
        <p className="text-sm text-muted-foreground">
          {lease.unit?.name ? `${lease.unit.name} · ` : ""}
          {formatIsoDate(lease.start_date)} – {formatIsoDate(lease.end_date)}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Terms</CardTitle>
          <CardDescription>
            Exactly as filed by your property manager.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
            <Term
              label="Rent"
              value={`${formatCents(lease.rent_amount_cents)}/mo`}
            />
            <Term
              label="Due"
              value={ordinalDay(lease.rent_due_day)}
              hint="of each month"
            />
            <Term label="Deposit" value={formatCents(lease.deposit_cents)} />
            <Term
              label="Late fee"
              value={formatCents(lease.late_fee_cents)}
              hint={
                lease.late_fee_grace_days === 0
                  ? "No grace period"
                  : `After ${lease.late_fee_grace_days} day${lease.late_fee_grace_days === 1 ? "" : "s"}`
              }
            />
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Key dates</CardTitle>
          <CardDescription>
            What to have in the diary — notice is the one that creeps up.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
            <Term label="Starts" value={formatIsoDate(lease.start_date)} />
            <Term
              label="Ends"
              value={formatIsoDate(lease.end_date)}
              hint={
                daysToEnd < 0
                  ? `${Math.abs(daysToEnd)} days ago`
                  : `In ${daysToEnd} days`
              }
            />
            <Term
              label="Notice period"
              value={`${lease.notice_period_days} days`}
            />
            <Term label="Give notice by" value={formatIsoDate(noticeBy)} />
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Policies</CardTitle>
          <CardDescription>Pets, smoking, and what rent covers.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <PolicyRow label="Pets" allowed={policies.pets_allowed} />
            <PolicyRow label="Smoking" allowed={policies.smoking_allowed} />
          </div>
          <div className="grid gap-0.5">
            <p className="text-xs text-muted-foreground">Utilities included</p>
            <p className="text-sm">
              {policies.utilities_included ?? "None recorded"}
            </p>
          </div>
          {policies.notes ? (
            <div className="grid gap-0.5">
              <p className="text-xs text-muted-foreground">Other terms</p>
              <p className="text-sm whitespace-pre-line">{policies.notes}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>On the lease</CardTitle>
          <CardDescription>Everyone named as an occupant.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {lease.lease_tenants.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No occupants recorded.
            </p>
          ) : (
            lease.lease_tenants.map((tenant) => (
              <div key={tenant.id} className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {tenant.display_name}
                  </p>
                  {tenant.email ? (
                    <p className="truncate text-xs text-muted-foreground">
                      {tenant.email}
                    </p>
                  ) : null}
                </div>
                {tenant.is_primary ? (
                  <Badge variant="secondary">Primary</Badge>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <SharedDocuments documents={sharedDocuments} />

      {leases.length > 1 ? (
        <p className="text-center text-xs text-muted-foreground">
          Showing your current term. {leases.length - 1} earlier{" "}
          {leases.length - 1 === 1 ? "term is" : "terms are"} on file with your
          manager.
        </p>
      ) : null}
    </div>
  );
}

/** Active first, otherwise the most recent term. */
function pickLease(leases: LeaseDetail[]): LeaseDetail | null {
  return leases.find((lease) => lease.status === "active") ?? leases[0] ?? null;
}
