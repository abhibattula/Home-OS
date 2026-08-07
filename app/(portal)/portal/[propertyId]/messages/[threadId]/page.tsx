import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, Wrench } from "lucide-react";

import { getThreadDetail } from "@/lib/db/messages";
import { getMembershipForProperty } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { personName } from "@/lib/utils/format";
import { RequestStatusBadge } from "@/components/features/maintenance/RequestBadges";
import { Thread } from "@/components/features/messaging/Thread";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Portal thread view (T055, FR-016) — the same conversation the manager is
 * reading, from the other side. Participation is the key: a thread this member
 * is not in is a 404 here, exactly as it is on the management side.
 */
export default async function PortalThreadPage({
  params,
}: {
  params: Promise<{ propertyId: string; threadId: string }>;
}) {
  const { propertyId, threadId } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const membership = await getMembershipForProperty(supabase, user.id, propertyId);
  if (!membership) redirect("/login");

  const detail = await getThreadDetail(threadId);
  if (!detail || detail.thread.property_id !== propertyId) notFound();

  const title =
    detail.request?.title ??
    detail.thread.title ??
    (detail.thread.kind === "maintenance"
      ? "Maintenance request"
      : "Property thread");

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Link
          href={`/portal/${propertyId}/messages`}
          className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          Messages
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {title}
          </h1>
          {detail.request ? (
            <RequestStatusBadge status={detail.request.status} />
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground">
          {detail.participants.map((person) => personName(person)).join(", ")}
        </p>
      </div>

      {detail.request ? (
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          render={
            <Link
              href={`/portal/${propertyId}/maintenance/${detail.request.id}`}
            />
          }
        >
          <Wrench data-icon="inline-start" />
          Open the request
        </Button>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Conversation</CardTitle>
          <CardDescription>
            Messages appear for everyone here as they are sent.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Thread
            threadId={detail.thread.id}
            propertyId={propertyId}
            currentUserId={user.id}
            initialMessages={detail.messages}
            participants={detail.participants}
          />
        </CardContent>
      </Card>
    </div>
  );
}
