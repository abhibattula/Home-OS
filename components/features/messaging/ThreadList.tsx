import Link from "next/link";
import { MessageSquare, Wrench } from "lucide-react";

import type { ThreadSummary } from "@/lib/db/messages";
import { cn } from "@/lib/utils";
import { formatRelativeTime } from "@/lib/utils/format";
import { messagePreview } from "@/lib/validators/message";
import { RequestStatusBadge } from "@/components/features/maintenance/RequestBadges";
import { Badge } from "@/components/ui/badge";

/**
 * The inbox (T055): every conversation the reader is seated in, most recent
 * first, with what was last said and how much of it they have not seen.
 *
 * A thread with unread messages is the only thing on this screen that gets
 * weight — bolder title, a cedar count — because that is the only thing the
 * reader has to act on.
 */
export function ThreadList({
  threads,
  basePath,
  showProperty = false,
}: {
  threads: ThreadSummary[];
  /** Where a row links to; the thread id is appended. */
  basePath: string;
  /** The dashboard spans properties, so it names each one. */
  showProperty?: boolean;
}) {
  return (
    <ul className="grid gap-3">
      {threads.map((thread) => {
        const maintenance = thread.kind === "maintenance";
        const title =
          thread.request?.title ??
          thread.title ??
          (maintenance ? "Maintenance request" : "Property thread");

        return (
          <li key={thread.id}>
            <Link
              href={`${basePath}/${thread.id}`}
              className="group/row flex items-start gap-3 rounded-xl bg-card px-4 py-3.5 ring-1 ring-foreground/10 transition-colors hover:ring-cedar/40"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-cedar/10 text-cedar">
                {maintenance ? (
                  <Wrench className="size-4" />
                ) : (
                  <MessageSquare className="size-4" />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p
                    className={cn(
                      "min-w-0 flex-1 truncate transition-colors group-hover/row:text-cedar",
                      thread.unread > 0 ? "font-semibold" : "font-medium",
                    )}
                  >
                    {title}
                  </p>
                  {thread.request ? (
                    <RequestStatusBadge status={thread.request.status} />
                  ) : null}
                  {thread.unread > 0 ? (
                    <Badge className="bg-cedar text-plaster">
                      {thread.unread} new
                    </Badge>
                  ) : null}
                </div>

                <p className="mt-1 truncate text-sm text-muted-foreground">
                  {thread.last_message
                    ? `${thread.last_message.sender_name}: ${messagePreview(
                        thread.last_message.body,
                      )}`
                    : "No messages yet."}
                </p>

                <p className="mt-1 text-xs text-muted-foreground">
                  {showProperty && thread.property_name
                    ? `${thread.property_name} · `
                    : ""}
                  {formatRelativeTime(
                    thread.last_message?.created_at ?? thread.created_at,
                  )}
                </p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
