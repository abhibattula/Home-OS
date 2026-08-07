import { redirect } from "next/navigation";
import { MessageSquare } from "lucide-react";

import { listThreads } from "@/lib/db/messages";
import { getMembershipForProperty } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { ThreadList } from "@/components/features/messaging/ThreadList";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Portal messages (T055, FR-016) — the conversations this member is in at
 * this property. Every maintenance request they file opens one and seats the
 * people who can act on it, so this list fills itself.
 */
export default async function PortalMessagesPage({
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

  const threads = await listThreads(propertyId);
  const unread = threads.reduce((total, thread) => total + thread.unread, 0);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Messages
        </h1>
        <p className="text-sm text-muted-foreground">
          {threads.length === 0
            ? "Conversations about this property appear here."
            : unread === 0
              ? "You are up to date."
              : `${unread} unread message${unread === 1 ? "" : "s"}.`}
        </p>
      </div>

      {threads.length === 0 ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <MessageSquare className="mx-auto size-8 text-muted-foreground" />
            <CardTitle>Nothing to talk about yet</CardTitle>
            <CardDescription className="max-w-sm">
              Report a maintenance issue and a conversation opens with whoever
              looks after this property — no email chains, no phone tag.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <ThreadList
          threads={threads}
          basePath={`/portal/${propertyId}/messages`}
        />
      )}
    </div>
  );
}
