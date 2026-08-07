import Link from "next/link";
import { Camera, MapPin, MessageSquare, UserRound } from "lucide-react";

import type { MaintenanceRequestDetail } from "@/lib/db/maintenance";
import { formatRelativeTime } from "@/lib/utils/format";
import {
  PriorityBadge,
  RequestStatusBadge,
} from "@/components/features/maintenance/RequestBadges";
import { Badge } from "@/components/ui/badge";

/**
 * The list a maintenance request lives in (T054) — the same row on the
 * dashboard and in the portal, because a tenant and an owner are looking at
 * the same fault and should recognise it in both places.
 *
 * Every row is one link. What it carries is what someone triaging a morning's
 * work actually scans for: what broke, where, how urgent, who has it, whether
 * there are photos, whether anything has been said since they last looked, and
 * how long it has been sitting there.
 */
export function RequestList({
  requests,
  basePath,
  unread = {},
  assignees = {},
  showAssignee = true,
}: {
  requests: MaintenanceRequestDetail[];
  /** Where a row links to; the request id is appended. */
  basePath: string;
  /** Unread message counts, keyed by thread id. */
  unread?: Record<string, number>;
  /** Display names for whoever holds the job, keyed by request id. */
  assignees?: Record<string, string>;
  showAssignee?: boolean;
}) {
  return (
    <ul className="grid gap-3">
      {requests.map((request) => {
        const location = request.unit?.name ?? request.room?.name ?? null;
        const assignee = assignees[request.id];
        const unreadCount = unread[request.thread_id] ?? 0;

        return (
          <li key={request.id}>
            <Link
              href={`${basePath}/${request.id}`}
              className="group/row block rounded-xl bg-card px-4 py-3.5 ring-1 ring-foreground/10 transition-colors hover:ring-cedar/40"
            >
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                <p className="min-w-0 flex-1 font-medium transition-colors group-hover/row:text-cedar">
                  {request.title}
                </p>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <PriorityBadge priority={request.priority} />
                  <RequestStatusBadge status={request.status} />
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {location ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3" />
                    {location}
                  </span>
                ) : null}
                {showAssignee ? (
                  <span className="inline-flex items-center gap-1">
                    <UserRound className="size-3" />
                    {assignee ?? "Unassigned"}
                  </span>
                ) : null}
                {request.photos.length > 0 ? (
                  <span className="inline-flex items-center gap-1">
                    <Camera className="size-3" />
                    {request.photos.length}
                    <span className="sr-only">
                      {request.photos.length === 1 ? "photo" : "photos"}
                    </span>
                  </span>
                ) : null}
                <span>{formatRelativeTime(request.created_at)}</span>
                {unreadCount > 0 ? (
                  <Badge className="bg-cedar text-plaster">
                    <MessageSquare data-icon="inline-start" />
                    {unreadCount} new
                  </Badge>
                ) : null}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
