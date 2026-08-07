import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, ExternalLink, MapPin } from "lucide-react";

import {
  getMaintenancePhotoUrls,
  getMaintenanceRequest,
} from "@/lib/db/maintenance";
import { getThreadDetail } from "@/lib/db/messages";
import { getMembershipForProperty } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { formatRelativeTime } from "@/lib/utils/format";
import { MAINTENANCE_PHOTO_LIMIT } from "@/lib/validators/maintenance";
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
 * Portal request detail (T054/T055, FR-014/FR-016) — read the state, talk
 * about it, and that is all.
 *
 * There are no status or assignment controls here, and that is not a UI
 * preference: `guard_request_workflow_columns` (0007) refuses those columns to
 * anyone who is not an owner, a manager, or the assigned party, so offering
 * them would only manufacture an error. The one exception the database does
 * allow — the assigned member walking their own job forward — is offered,
 * because it is theirs to move.
 */
export default async function PortalMaintenanceRequestPage({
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
  if (!membership) redirect("/login");

  const request = await getMaintenanceRequest(requestId);
  if (!request || request.property_id !== propertyId) notFound();

  const [photos, thread] = await Promise.all([
    getMaintenancePhotoUrls(requestId, MAINTENANCE_PHOTO_LIMIT),
    getThreadDetail(request.thread_id),
  ]);

  const location = request.unit?.name ?? request.room?.name ?? null;
  const basePath = `/portal/${propertyId}/maintenance`;
  const mine = request.created_by === user.id;
  // Carve-out 2 of the workflow guard: the assigned member may advance their
  // own job. A contractor assigned from the owner's private directory cannot
  // be recognised here — `contractors` is owner-scoped — so they move their
  // work along by asking in the thread.
  const isAssignee = request.assigned_member_id === membership.id;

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
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {request.title}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
            {mine ? "You reported this" : "Reported"}{" "}
            {formatRelativeTime(request.created_at)}
          </span>
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>What you reported</CardTitle>
          <CardDescription>
            Exactly as it reached whoever looks after this property.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <p className="text-sm whitespace-pre-line">{request.description}</p>

          {photos.length > 0 ? (
            <ul className="grid grid-cols-3 gap-2">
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
          ) : null}
        </CardContent>
      </Card>

      <TriageCard
        requestId={request.id}
        propertyId={propertyId}
        triage={request.ai_triage}
        category={request.category}
        priority={request.priority}
        canDecide={false}
        canRetry={mine && request.ai_triage === null}
      />

      {isAssignee ? (
        <Card>
          <CardHeader>
            <CardTitle>Your job</CardTitle>
            <CardDescription>
              This one is assigned to you — move it along as you go.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <RequestStatusActions
              requestId={request.id}
              propertyId={propertyId}
              status={request.status}
              canManage={false}
              canAdvance
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Conversation</CardTitle>
          <CardDescription>
            Ask anything here — the people who can act on it are already in this
            thread.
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
              emptyLabel="No messages yet. Ask a question and whoever looks after this property will see it."
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              This conversation is not available.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
