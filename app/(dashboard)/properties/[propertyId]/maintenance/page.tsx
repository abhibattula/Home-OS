import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Plus, Wrench } from "lucide-react";

import { listContractors } from "@/lib/db/contractors";
import { listMaintenanceRequests } from "@/lib/db/maintenance";
import { listPropertyMembers } from "@/lib/db/members";
import { unreadByThread } from "@/lib/db/messages";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import type { Enums } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { personName } from "@/lib/utils/format";
import {
  PRIORITY_LABELS,
  PRIORITY_RANK,
  REQUEST_STATUS_LABELS,
} from "@/lib/validators/maintenance";
import { RequestList } from "@/components/features/maintenance/RequestList";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/** The two filters this page offers, and the "everything" option each starts with. */
const STATUS_FILTERS: Array<Enums<"request_status"> | "open_only"> = [
  "open_only",
  "open",
  "assigned",
  "in_progress",
  "completed",
  "cancelled",
];

const PRIORITY_FILTERS: Enums<"priority">[] = ["urgent", "high", "medium", "low"];

function Chip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cn(
        "rounded-4xl border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors",
        active
          ? "border-cedar/40 bg-cedar/10 text-cedar"
          : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

/**
 * The maintenance list (T054, FR-014/FR-015) — the morning triage view.
 *
 * Sorted the way the work actually arrives at somebody's attention: live
 * requests first, most urgent first inside that, newest first inside that. A
 * completed request never outranks an open one however recent it is.
 *
 * The filters are links, not client state, so a filtered view is a URL you can
 * send to the person who has to deal with it.
 */
export default async function PropertyMaintenancePage({
  params,
  searchParams,
}: {
  params: Promise<{ propertyId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ propertyId }, query] = await Promise.all([params, searchParams]);
  const statusFilter = typeof query.status === "string" ? query.status : null;
  const priorityFilter =
    typeof query.priority === "string" ? query.priority : null;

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
  const [requests, members, contractors] = await Promise.all([
    listMaintenanceRequests(propertyId),
    listPropertyMembers(supabase, propertyId),
    listContractors(),
  ]);

  const unread = await unreadByThread(
    requests.map((request) => request.thread_id),
  );

  const assignees: Record<string, string> = {};
  const memberNames = new Map(
    members.map((member) => [member.id, personName(member.profile)]),
  );
  const contractorNames = new Map(
    contractors.map((contractor) => [contractor.id, contractor.name]),
  );
  for (const request of requests) {
    const name =
      (request.assigned_member_id
        ? memberNames.get(request.assigned_member_id)
        : null) ??
      (request.assigned_contractor_id
        ? (contractorNames.get(request.assigned_contractor_id) ?? "Contractor")
        : null);
    if (name) assignees[request.id] = name;
  }

  const openCount = requests.filter(
    (request) =>
      request.status !== "completed" && request.status !== "cancelled",
  ).length;

  const visible = requests
    .filter((request) => {
      if (statusFilter === "open_only") {
        return request.status !== "completed" && request.status !== "cancelled";
      }
      if (statusFilter && request.status !== statusFilter) return false;
      if (priorityFilter && request.priority !== priorityFilter) return false;
      return true;
    })
    .sort((a, b) => {
      const closed = (status: Enums<"request_status">) =>
        status === "completed" || status === "cancelled" ? 1 : 0;
      const byLive = closed(a.status) - closed(b.status);
      if (byLive !== 0) return byLive;
      const byPriority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (byPriority !== 0) return byPriority;
      return b.created_at.localeCompare(a.created_at);
    });

  const basePath = `/properties/${propertyId}/maintenance`;
  const filterHref = (next: {
    status?: string | null;
    priority?: string | null;
  }) => {
    const search = new URLSearchParams();
    const status = next.status === undefined ? statusFilter : next.status;
    const priority = next.priority === undefined ? priorityFilter : next.priority;
    if (status) search.set("status", status);
    if (priority) search.set("priority", priority);
    const queryString = search.toString();
    return queryString ? `${basePath}?${queryString}` : basePath;
  };

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {property.name}
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        <p className="text-sm text-muted-foreground">Maintenance</p>
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      {requests.length === 0 ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <Wrench className="mx-auto size-8 text-muted-foreground" />
            <CardTitle>Nothing to show here yet</CardTitle>
            <CardDescription className="max-w-sm">
              Requests filed by your tenants land here, each with a first read
              from HomeOS and somewhere to talk it through. You can log one
              yourself for work you have spotted.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button render={<Link href={`${basePath}/new`} />}>
              <Plus data-icon="inline-start" />
              Log a request
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {openCount === 0
                ? `Nothing open — ${requests.length} on the record.`
                : `${openCount} open of ${requests.length}.`}
            </p>
            <Button size="sm" render={<Link href={`${basePath}/new`} />}>
              <Plus data-icon="inline-start" />
              Log a request
            </Button>
          </div>

          <div className="grid gap-2">
            <nav
              aria-label="Filter by status"
              className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4"
            >
              <Chip href={filterHref({ status: null })} active={!statusFilter}>
                All {requests.length}
              </Chip>
              {STATUS_FILTERS.map((value) => {
                const count =
                  value === "open_only"
                    ? openCount
                    : requests.filter((request) => request.status === value)
                        .length;
                if (count === 0 && value !== "open_only") return null;
                return (
                  <Chip
                    key={value}
                    href={filterHref({ status: value })}
                    active={statusFilter === value}
                  >
                    {value === "open_only"
                      ? "Still open"
                      : REQUEST_STATUS_LABELS[value]}{" "}
                    {count}
                  </Chip>
                );
              })}
            </nav>

            <nav
              aria-label="Filter by priority"
              className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4"
            >
              <Chip
                href={filterHref({ priority: null })}
                active={!priorityFilter}
              >
                Any priority
              </Chip>
              {PRIORITY_FILTERS.map((value) => {
                const count = requests.filter(
                  (request) => request.priority === value,
                ).length;
                if (count === 0) return null;
                return (
                  <Chip
                    key={value}
                    href={filterHref({ priority: value })}
                    active={priorityFilter === value}
                  >
                    {PRIORITY_LABELS[value]} {count}
                  </Chip>
                );
              })}
            </nav>
          </div>

          {visible.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
              Nothing matches that filter.
            </p>
          ) : (
            <RequestList
              requests={visible}
              basePath={basePath}
              unread={unread}
              assignees={assignees}
            />
          )}
        </>
      )}
    </div>
  );
}
