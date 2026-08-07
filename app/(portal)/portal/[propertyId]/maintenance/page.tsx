import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus, Wrench } from "lucide-react";

import { listMaintenanceRequests } from "@/lib/db/maintenance";
import { unreadByThread } from "@/lib/db/messages";
import { getMembershipForProperty } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { PRIORITY_RANK } from "@/lib/validators/maintenance";
import { RequestList } from "@/components/features/maintenance/RequestList";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Portal maintenance (T054, FR-014) — what this member reported, and what has
 * happened to it since.
 *
 * There is no filtering to do: RLS has already decided what a tenant sees
 * (their own unit's requests and anything they filed themselves) and a
 * contractor sees what is assigned to them, so the list is simply "yours",
 * live work first.
 */
export default async function PortalMaintenancePage({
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

  const requests = await listMaintenanceRequests(propertyId);
  const unread = await unreadByThread(
    requests.map((request) => request.thread_id),
  );

  const ordered = [...requests].sort((a, b) => {
    const closed = (status: string) =>
      status === "completed" || status === "cancelled" ? 1 : 0;
    const byLive = closed(a.status) - closed(b.status);
    if (byLive !== 0) return byLive;
    const byPriority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (byPriority !== 0) return byPriority;
    return b.created_at.localeCompare(a.created_at);
  });

  const basePath = `/portal/${propertyId}/maintenance`;
  const openCount = requests.filter(
    (request) =>
      request.status !== "completed" && request.status !== "cancelled",
  ).length;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Maintenance
        </h1>
        <p className="text-sm text-muted-foreground">
          Report something broken and follow what happens next.
        </p>
      </div>

      {requests.length === 0 ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <Wrench className="mx-auto size-8 text-muted-foreground" />
            <CardTitle>Something not working?</CardTitle>
            <CardDescription className="max-w-sm">
              Describe it, add a photo, and it reaches whoever looks after this
              property straight away. Your open requests and the conversation
              about them appear here.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button render={<Link href={`${basePath}/new`} />}>
              <Plus data-icon="inline-start" />
              Report an issue
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {openCount === 0
                ? "Nothing outstanding."
                : `${openCount} still open.`}
            </p>
            <Button size="sm" render={<Link href={`${basePath}/new`} />}>
              <Plus data-icon="inline-start" />
              Report an issue
            </Button>
          </div>

          <RequestList
            requests={ordered}
            basePath={basePath}
            unread={unread}
            showAssignee={false}
          />
        </>
      )}
    </div>
  );
}
