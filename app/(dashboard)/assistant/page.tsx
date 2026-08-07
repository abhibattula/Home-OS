import { redirect } from "next/navigation";
import { Sparkles } from "lucide-react";

import type { AssistantUIMessage } from "@/lib/ai/assistant";
import {
  getAssistantThread,
  listAssistantThreads,
  loadAssistantMessages,
} from "@/lib/db/assistant";
import { getActiveMemberships } from "@/lib/db/memberships";
import { listThreads } from "@/lib/db/messages";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { isAiMock } from "@/lib/ai/models";
import { AssistantChat } from "@/components/features/assistant/AssistantChat";
import { AssistantThreadList } from "@/components/features/assistant/AssistantThreadList";
import type { NameLookups } from "@/components/features/assistant/ApprovalCard";

/**
 * The assistant (T071, FR-025) — one page, three parts: the conversations you
 * have had, the one you are having, and the approval cards that stand between
 * the model and your records.
 *
 * Everything on screen is scoped by RLS twice over. This page reads the
 * caller's own threads (`user_id = auth.uid()`, 0009), and the tools the chat
 * route runs read through the caller's client too (lib/ai/tools) — so there is
 * no membership check written here, because writing one would be a second,
 * weaker copy of the policies (Constitution P1).
 *
 * The two name maps exist so an approval card never asks somebody to approve a
 * uuid. They are the properties and conversations the caller can already see;
 * a write proposed against anything else would be refused by the database
 * anyway, and shows up as the raw id rather than a borrowed name.
 */
export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/login");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const query = await searchParams;
  const requested = typeof query.thread === "string" ? query.thread : null;

  const [threads, memberships, conversations] = await Promise.all([
    listAssistantThreads(),
    getActiveMemberships(supabase, user.id),
    listThreads(),
  ]);

  // A thread id that is not the caller's simply is not found, and the page
  // opens a fresh conversation instead of saying whose it was.
  const active = requested ? await getAssistantThread(requested) : null;
  const history = active ? await loadAssistantMessages(active.id) : [];

  // A brand-new conversation gets its id here so the client, the API route and
  // the `assistant_threads` row all agree on one uuid from the first keystroke.
  const threadId = active?.id ?? crypto.randomUUID();

  const names: NameLookups = {
    properties: Object.fromEntries(
      memberships.map((membership) => [
        membership.property.id,
        membership.property.name,
      ]),
    ),
    threads: Object.fromEntries(
      conversations.map((conversation) => [
        conversation.id,
        conversation.request?.title ??
          conversation.title ??
          `${conversation.property_name ?? "Property"} conversation`,
      ]),
    ),
  };

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="flex items-center gap-2 font-heading text-2xl font-semibold tracking-tight">
          <Sparkles className="size-5 text-cedar" />
          Assistant
        </h1>
        <p className="text-sm text-muted-foreground">
          Ask about anything in your records. It reads what you can read, and
          asks before it writes.
          {isAiMock() ? " Running on local fixtures — no model calls leave this machine." : ""}
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="md:order-last">
          <AssistantThreadList threads={threads} activeId={active?.id ?? null} />
        </aside>

        <AssistantChat
          // Remounts when the conversation changes, so the previous thread's
          // messages never bleed into the next one.
          key={threadId}
          threadId={threadId}
          initialMessages={history as unknown as AssistantUIMessage[]}
          names={names}
        />
      </div>
    </div>
  );
}
