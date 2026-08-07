import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, ExternalLink, MapPin } from "lucide-react";

import { listContractors } from "@/lib/db/contractors";
import {
  getMaintenancePhotoUrls,
  getMaintenanceRequest,
} from "@/lib/db/maintenance";
import { listPropertyMembers } from "@/lib/db/members";
import { getThreadDetail } from "@/lib/db/messages";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { formatRelativeTime, personName, roleLabel } from "@/lib/utils/format";
import { MAINTENANCE_PHOTO_LIMIT } from "@/lib/validators/maintenance";
import {
  AssignRequestForm,
  type AssignOption,
} from "@/components/features/maintenance/AssignRequestForm";
import {
  CategoryBadge,
  PriorityBadge,
  RequestStatusBadge,
} from "@/components/features/maintenance/RequestBadges";
import { RequestStatusActions } from "@/components/features/maintenance/RequestStatusActions";
import { TriageCard } from "@/components/features/maintenance/TriageCard";
import { Thread } from "@/components/features/messaging/Thread";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Maintenance request detail, management side (T054/T055, FR-014–FR-016).
 *
 * Everything one fault needs in one column: what was reported and by whom, the
 * photos (signed for this render and dead in minutes), what HomeOS made of it
 * with the owner's accept-or-override on top, where it is in the workflow, who
 * has it, and the conversation everybody involved is already in.
 *
 * No permission logic beyond the shell guard: every control here posts to an
 * action whose write the database checks. Hiding a button a policy would
 * refuse is courtesy; the refusal is the security.
 */
export default async function MaintenanceRequestPage({
  params,
}: {
  params: Promise<{ propertyId: string; requestId: string }>;
}) {
  const { propertyId, requestId } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const membership = await getMembershipForProperty(supabase, user.id, propertyId);
  if (!membership) notFound();
  if (!MANAGEMENT_ROLES.includes(membership.role)) {
    redirect(`/portal/${propertyId}/maintenance/${requestId}`);
  }

  const request = await getMaintenanceRequest(requestId);
  if (!request || request.property_id !== propertyId) notFound();

  const [photos, thread, members, contractors, reporter] = await Promise.all([
    getMaintenancePhotoUrls(requestId, MAINTENANCE_PHOTO_LIMIT),
    getThreadDetail(request.thread_id),
    listPropertyMembers(supabase, propertyId),
    listContractors(),
    supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", request.created_by)
      .maybeSingle(),
  ]);

  const options: AssignOption[] = [
    ...members
      .filter((member) => member.status === "active")
      .map((member) => ({
        value: `member:${member.id}`,
        label: personName(member.profile),
        hint: roleLabel(member.role),
        group: "Members" as const,
      })),
    ...contractors.map((contractor) => ({
      value: `contractor:${contractor.id}`,
      label: contractor.name,
      hint: contractor.trade ?? undefined,
      group: "Contractors" as const,
    })),
  ];

  const current = request.assigned_member_id
    ? `member:${request.assigned_member_id}`
    : request.assigned_contractor_id
      ? `contractor:${request.assigned_contractor_id}`
      : "";
  const assigneeLabel =
    options.find((option) => option.value === current)?.label ??
    (current ? "Assigned" : "Nobody yet");

  const location = request.unit?.name ?? request.room?.name ?? null;
  const basePath = `/properties/${propertyId}/maintenance`;

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Link
          href={basePath}
          className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          Maintenance
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {request.title}
          </h1>
          <RequestStatusBadge status={request.status} />
          <PriorityBadge priority={request.priority} />
          <CategoryBadge category={request.category} />
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {location ? (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" />
              {location}
            </span>
          ) : null}
          <span>
            Reported by {personName(reporter.data)} ·{" "}
            {formatRelativeTime(request.created_at)}
          </span>
          {request.completed_at ? (
            <span>Completed {formatRelativeTime(request.completed_at)}</span>
          ) : null}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>What was reported</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <p className="text-sm whitespace-pre-line">{request.description}</p>

          {photos.length > 0 ? (
            <div className="grid gap-2">
              <p className="text-xs text-muted-foreground">
                {photos.length} photo{photos.length === 1 ? "" : "s"} — links
                expire after a few minutes.
              </p>
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {photos.map((url, index) => (
                  <li key={url}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="group/photo relative block aspect-square overflow-hidden rounded-lg border border-border bg-muted bg-cover bg-center transition-opacity hover:opacity-90"
                      style={{ backgroundImage: `url(${url})` }}
                    >
                      <span className="sr-only">
                        Open photo {index + 1} of {photos.length}
                      </span>
                      <ExternalLink className="absolute right-1.5 bottom-1.5 size-3.5 text-plaster opacity-0 drop-shadow transition-opacity group-hover/photo:opacity-100" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <TriageCard
        requestId={request.id}
        propertyId={propertyId}
        triage={request.ai_triage}
        category={request.category}
        priority={request.priority}
        canDecide
        canRetry
      />

      <Card>
        <CardHeader>
          <CardTitle>Where it stands</CardTitle>
          <CardDescription>
            Open, assigned, in progress, done. A request can also be cancelled,
            and reopened if it turns out not to be.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RequestStatusActions
            requestId={request.id}
            propertyId={propertyId}
            status={request.status}
            canManage
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Who has it</CardTitle>
          <CardDescription>
            Currently {assigneeLabel === "Nobody yet" ? "unassigned" : `with ${assigneeLabel}`}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AssignRequestForm
            requestId={request.id}
            propertyId={propertyId}
            options={options}
            current={current}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Conversation</CardTitle>
          <CardDescription>
            {thread
              ? `${thread.participants.length} ${
                  thread.participants.length === 1 ? "person" : "people"
                } in this thread — the reporter, whoever manages the property, and anyone assigned.`
              : "This conversation is not available."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {thread ? (
            <Thread
              threadId={thread.thread.id}
              propertyId={propertyId}
              currentUserId={user.id}
              initialMessages={thread.messages}
              participants={thread.participants}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              No thread was found for this request.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
