import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Check, Minus, Sparkles } from "lucide-react";

import { getLease } from "@/lib/db/leases";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { listUnits } from "@/lib/db/structure";
import { createClient } from "@/lib/supabase/server";
import { addDays, daysBetween, todayIso } from "@/lib/utils/dates";
import { formatIsoDate, ordinalDay } from "@/lib/utils/format";
import { formatCents } from "@/lib/utils/money";
import { parseLeasePolicies } from "@/lib/validators/lease";
import { DeleteLeaseDialog } from "@/components/features/leases/DeleteLeaseDialog";
import { LeaseDialog } from "@/components/features/leases/LeaseDialog";
import { LeaseStatusActions } from "@/components/features/leases/LeaseStatusActions";
import { LeaseStatusBadge } from "@/components/features/leases/LeaseStatusBadge";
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
 * Lease detail (T032): the full terms grid, occupants, policies, and the
 * status transitions. Owner|manager only — RLS would return nothing for
 * anyone else, and portal roles are redirected before they get here.
 */
export default async function LeaseDetailPage({
  params,
}: {
  params: Promise<{ propertyId: string; leaseId: string }>;
}) {
  const { propertyId, leaseId } = await params;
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

  const units = await listUnits(propertyId);
  const policies = parseLeasePolicies(lease.policies);
  const today = todayIso();
  const daysToEnd = daysBetween(today, lease.end_date);
  const noticeBy = addDays(lease.end_date, -lease.notice_period_days);

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="w-fit -ml-2 text-muted-foreground"
          render={<Link href={`/properties/${propertyId}/leases`} />}
        >
          <ArrowLeft data-icon="inline-start" />
          All leases
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {lease.unit?.name ?? "Lease"}
          </h1>
          <LeaseStatusBadge status={lease.status} />
        </div>
        <p className="text-sm text-muted-foreground">
          {formatIsoDate(lease.start_date)} – {formatIsoDate(lease.end_date)}
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <CardTitle>Terms</CardTitle>
              <CardDescription>
                As written on the lease. Rent, deposit, fees and dates are
                owner-and-manager territory.
                {lease.extraction_job_id
                  ? " These terms were accepted from a document you reviewed."
                  : ""}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                render={
                  <Link
                    href={`/properties/${propertyId}/leases/${leaseId}/review`}
                  />
                }
              >
                <Sparkles data-icon="inline-start" />
                {lease.extraction_job_id ? "Read again" : "Fill from document"}
              </Button>
              <LeaseDialog
                propertyId={propertyId}
                units={units}
                lease={lease}
                trigger={
                  <Button variant="outline" size="sm">
                    Edit
                  </Button>
                }
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
            <Term label="Rent" value={`${formatCents(lease.rent_amount_cents)}/mo`} />
            <Term
              label="Due"
              value={`${ordinalDay(lease.rent_due_day)}`}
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
            <Term
              label="Notice"
              value={`${lease.notice_period_days} days`}
              hint={`By ${formatIsoDate(noticeBy)}`}
            />
            <Term
              label="Term ends"
              value={formatIsoDate(lease.end_date)}
              hint={
                daysToEnd < 0
                  ? `${Math.abs(daysToEnd)} days ago`
                  : `In ${daysToEnd} days`
              }
            />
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
          <CardTitle>Occupants</CardTitle>
          <CardDescription>
            Everyone on the lease. An occupant needs no account — invite them
            from the property Settings tab to give them the portal.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {lease.lease_tenants.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No occupants recorded yet.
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
                {tenant.profile_id ? (
                  <Badge variant="outline">Has account</Badge>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Status</CardTitle>
          <CardDescription>
            A lease starts as a draft, becomes active when it is in force, and
            ends when the term is over.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <LeaseStatusActions
            leaseId={lease.id}
            propertyId={propertyId}
            status={lease.status}
          />
        </CardContent>
      </Card>

      <Card className="border-destructive/30">
        <CardHeader>
          <CardTitle>Danger zone</CardTitle>
          <CardDescription>
            Ending a lease keeps the record. Deleting removes it entirely.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <DeleteLeaseDialog leaseId={lease.id} propertyId={propertyId} />
        </CardFooter>
      </Card>
    </div>
  );
}
