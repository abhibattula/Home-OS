import { redirect } from "next/navigation";
import { MessageSquare } from "lucide-react";

import { listThreads } from "@/lib/db/messages";
import { createClient } from "@/lib/supabase/server";
import { ThreadList } from "@/components/features/messaging/ThreadList";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * The inbox (T055, FR-016) — every conversation this person is seated in,
 * across every property they manage.
 *
 * Threads are not browsable: `messages` is participant-scoped, so this list is
 * literally "the rooms you are in", and an owner who was never added to a
 * thread does not see it here even though they own the property.
 */
export default async function MessagesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const threads = await listThreads();
  const unread = threads.reduce((total, thread) => total + thread.unread, 0);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Messages
        </h1>
        <p className="text-sm text-muted-foreground">
          {threads.length === 0
            ? "Conversations about your properties appear here."
            : unread === 0
              ? "You are up to date."
              : `${unread} unread message${unread === 1 ? "" : "s"}.`}
        </p>
      </div>

      {threads.length === 0 ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <MessageSquare className="mx-auto size-8 text-muted-foreground" />
            <CardTitle>No conversations yet</CardTitle>
            <CardDescription className="max-w-sm">
              Every maintenance request opens a thread with the reporter, you,
              and whoever the work is handed to. They show up here as soon as
              somebody reports something.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <ThreadList threads={threads} basePath="/messages" showProperty />
      )}
    </div>
  );
}
