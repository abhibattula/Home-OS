import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, FileText, Pencil, Sparkles, Trash2 } from "lucide-react";

import {
  deleteAppliance,
  deleteMaintenanceSchedule,
  deleteWarranty,
  getAppliance,
} from "@/lib/db/appliances";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { listRooms, listUnits } from "@/lib/db/structure";
import { createClient } from "@/lib/supabase/server";
import { daysBetween, todayIso } from "@/lib/utils/dates";
import { formatIsoDate } from "@/lib/utils/format";
import { formatCents } from "@/lib/utils/money";
import {
  applianceAge,
  parseWarrantyCoverage,
  RECURRENCE_LABELS,
  warrantyStatus,
  warrantyStatusOf,
  WARRANTY_STATUS_LABELS,
} from "@/lib/validators/appliance";
import {
  LifespanBadge,
  WarrantyBadge,
} from "@/components/features/appliances/ApplianceBadges";
import { ApplianceDialog } from "@/components/features/appliances/ApplianceDialog";
import { ScheduleDialog } from "@/components/features/appliances/ScheduleDialog";
import { WarrantyDialog } from "@/components/features/appliances/WarrantyDialog";
import { ConfirmDeleteDialog } from "@/components/features/shared/ConfirmDeleteDialog";
import { ConfirmRedirectDeleteDialog } from "@/components/features/shared/ConfirmRedirectDeleteDialog";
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

function Spec({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * Appliance detail (T033, FR-011): the specifics, every warranty on it, and
 * the upkeep it is owed. Owner|manager only — the write policies are theirs,
 * and portal roles are redirected before they get here.
 */
export default async function ApplianceDetailPage({
  params,
}: {
  params: Promise<{ propertyId: string; applianceId: string }>;
}) {
  const { propertyId, applianceId } = await params;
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

  const property = membership.property;
  const rental = property.mode === "rental";
  const [rooms, units] = await Promise.all([
    rental ? Promise.resolve([]) : listRooms(propertyId),
    rental ? listUnits(propertyId) : Promise.resolve([]),
  ]);

  const today = todayIso();
  const age = applianceAge(appliance, today);
  const status = warrantyStatus(appliance.warranties, today);
  const place = appliance.unit?.name ?? appliance.room?.name ?? null;

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 w-fit text-muted-foreground"
          render={<Link href={`/properties/${propertyId}/appliances`} />}
        >
          <ArrowLeft data-icon="inline-start" />
          All appliances
        </Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          {appliance.name}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <LifespanBadge age={age} />
          <WarrantyBadge status={status} />
          {place ? <Badge variant="secondary">{place}</Badge> : null}
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <CardTitle>Details</CardTitle>
              <CardDescription>
                Model and serial are what a parts supplier will ask for.
              </CardDescription>
            </div>
            <ApplianceDialog
              propertyId={propertyId}
              mode={property.mode}
              rooms={rooms}
              units={units}
              appliance={appliance}
              trigger={
                <Button variant="outline" size="sm">
                  Edit
                </Button>
              }
            />
          </div>
        </CardHeader>
        <CardContent className="grid gap-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
            <Spec label="Brand" value={appliance.brand ?? "—"} />
            <Spec label="Model" value={appliance.model_number ?? "—"} />
            <Spec label="Serial" value={appliance.serial_number ?? "—"} />
            <Spec
              label="Purchased"
              value={
                appliance.purchase_date
                  ? formatIsoDate(appliance.purchase_date)
                  : "—"
              }
            />
            <Spec
              label="Price paid"
              value={
                appliance.purchase_price_cents === null
                  ? "—"
                  : formatCents(appliance.purchase_price_cents)
              }
            />
            <Spec
              label="Expected life"
              value={
                appliance.expected_lifespan_years === null
                  ? "—"
                  : `${appliance.expected_lifespan_years} years`
              }
            />
          </dl>

          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2.5">
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            {appliance.manual ? (
              <Link
                href={`/properties/${propertyId}/documents/${appliance.manual.id}`}
                className="text-sm underline underline-offset-3 hover:text-cedar"
              >
                {appliance.manual.title}
              </Link>
            ) : (
              <p className="text-sm text-muted-foreground">
                No manual linked yet — upload one to the Documents tab and link
                it from there.
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <CardTitle>Warranties</CardTitle>
              <CardDescription>
                Manufacturer cover, extended plans — whichever runs longest is
                the one the chip above reports.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                render={
                  <Link
                    href={`/properties/${propertyId}/appliances/${appliance.id}/review`}
                  />
                }
              >
                <Sparkles data-icon="inline-start" />
                Fill from document
              </Button>
              <WarrantyDialog propertyId={propertyId} applianceId={appliance.id} />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {appliance.warranties.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
              No warranty recorded. Add one and HomeOS will warn you before it
              lapses.
            </p>
          ) : (
            <ul className="grid gap-2">
              {appliance.warranties.map((warranty) => {
                const own = warrantyStatusOf(warranty, today);
                const coverage = parseWarrantyCoverage(warranty.coverage);
                const daysLeft = warranty.expires_on
                  ? daysBetween(today, warranty.expires_on)
                  : null;
                return (
                  <li
                    key={warranty.id}
                    className="grid gap-2 rounded-lg border border-border px-3 py-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {warranty.provider}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {warranty.policy_number
                            ? `Policy ${warranty.policy_number} · `
                            : ""}
                          {warranty.expires_on
                            ? `${WARRANTY_STATUS_LABELS[own]} · ${
                                daysLeft !== null && daysLeft < 0
                                  ? `expired ${formatIsoDate(warranty.expires_on)}`
                                  : `until ${formatIsoDate(warranty.expires_on)}`
                              }`
                            : "Lifetime cover"}
                        </p>
                      </div>
                      <WarrantyBadge status={own} />
                      <div className="flex items-center gap-1">
                        <WarrantyDialog
                          propertyId={propertyId}
                          applianceId={appliance.id}
                          warranty={warranty}
                          trigger={
                            <Button variant="ghost" size="icon-sm">
                              <Pencil />
                              <span className="sr-only">
                                Edit {warranty.provider} warranty
                              </span>
                            </Button>
                          }
                        />
                        <ConfirmDeleteDialog
                          action={deleteWarranty}
                          fields={{
                            id: warranty.id,
                            propertyId,
                            applianceId: appliance.id,
                          }}
                          title={`Delete the ${warranty.provider} warranty?`}
                          description="The policy record is removed from this appliance. There is no undo."
                          confirmLabel="Delete warranty"
                          trigger={
                            <Button variant="ghost" size="icon-sm">
                              <Trash2 />
                              <span className="sr-only">
                                Delete {warranty.provider} warranty
                              </span>
                            </Button>
                          }
                        />
                      </div>
                    </div>
                    {coverage.notes ? (
                      <p className="text-xs whitespace-pre-line text-muted-foreground">
                        {coverage.notes}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <CardTitle>Upkeep</CardTitle>
              <CardDescription>
                Recurring jobs for this appliance. Each becomes a task on its
                due date, then rolls forward.
              </CardDescription>
            </div>
            <ScheduleDialog propertyId={propertyId} applianceId={appliance.id} />
          </div>
        </CardHeader>
        <CardContent>
          {appliance.maintenance_schedules.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
              Nothing scheduled. Filters, flushes and services all belong here.
            </p>
          ) : (
            <ul className="grid gap-2">
              {appliance.maintenance_schedules.map((schedule) => {
                const daysOut = daysBetween(today, schedule.next_due_on);
                return (
                  <li
                    key={schedule.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {schedule.title}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {RECURRENCE_LABELS[schedule.recurrence]} · next{" "}
                        {formatIsoDate(schedule.next_due_on)}
                        {schedule.last_completed_on
                          ? ` · last done ${formatIsoDate(schedule.last_completed_on)}`
                          : ""}
                      </p>
                    </div>
                    <Badge variant={daysOut < 0 ? "destructive" : "secondary"}>
                      {daysOut < 0
                        ? `${Math.abs(daysOut)} days overdue`
                        : `in ${daysOut} days`}
                    </Badge>
                    <div className="flex items-center gap-1">
                      <ScheduleDialog
                        propertyId={propertyId}
                        applianceId={appliance.id}
                        schedule={schedule}
                        trigger={
                          <Button variant="ghost" size="icon-sm">
                            <Pencil />
                            <span className="sr-only">
                              Edit {schedule.title}
                            </span>
                          </Button>
                        }
                      />
                      <ConfirmDeleteDialog
                        action={deleteMaintenanceSchedule}
                        fields={{
                          id: schedule.id,
                          propertyId,
                          applianceId: appliance.id,
                        }}
                        title={`Delete “${schedule.title}”?`}
                        description="The recurring job stops here. Tasks it already created stay where they are."
                        confirmLabel="Delete job"
                        trigger={
                          <Button variant="ghost" size="icon-sm">
                            <Trash2 />
                            <span className="sr-only">
                              Delete {schedule.title}
                            </span>
                          </Button>
                        }
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="border-destructive/30">
        <CardHeader>
          <CardTitle>Danger zone</CardTitle>
          <CardDescription>
            Deleting the appliance takes its warranties and upkeep jobs with it.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <ConfirmRedirectDeleteDialog
            action={deleteAppliance}
            fields={{ id: appliance.id, propertyId }}
            title={`Delete ${appliance.name}?`}
            description="The appliance, its warranties and its upkeep schedule are removed permanently. There is no undo."
            triggerLabel="Delete appliance"
            confirmLabel="Delete forever"
          />
        </CardFooter>
      </Card>
    </div>
  );
}
