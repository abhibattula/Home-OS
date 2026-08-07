import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, Wrench } from "lucide-react";

import { getThreadDetail } from "@/lib/db/messages";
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
 * One conversation (T055, FR-016). The guard is RLS: a thread the caller is
 * not a participant of returns nothing, which is a 404 here — the same answer
 * a thread that does not exist gives.
 */
export default async function ThreadPage({
  params,
}: {
  params: Promise<{ threadId: string }>;
}) {
  const { threadId } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const detail = await getThreadDetail(threadId);
  if (!detail) notFound();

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
          href="/messages"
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
          {detail.property_name ? `${detail.property_name} · ` : ""}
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
              href={`/properties/${detail.thread.property_id}/maintenance/${detail.request.id}`}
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
            Everyone listed above sees these messages, live.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Thread
            threadId={detail.thread.id}
            propertyId={detail.thread.property_id}
            currentUserId={user.id}
            initialMessages={detail.messages}
            participants={detail.participants}
          />
        </CardContent>
      </Card>
    </div>
  );
}
