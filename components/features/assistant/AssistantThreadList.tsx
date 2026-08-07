/**
 * The conversation switcher (T071). A server component on purpose: the list is
 * just links plus one form, and nothing about it needs to be interactive.
 *
 * Threads are ordered by when something was last said in them
 * (`assistant_threads.updated_at`, maintained by a trigger in 0009), which is
 * the only ordering that puts the conversation you were just having at the top.
 */
import Link from "next/link";
import { MessageSquarePlus, Trash2 } from "lucide-react";

import { deleteAssistantThread } from "@/lib/db/assistant";
import type { AssistantThreadSummary } from "@/lib/db/assistant";
import { cn } from "@/lib/utils";
import { formatRelativeTime } from "@/lib/utils/format";
import { Button } from "@/components/ui/button";

export function AssistantThreadList({
  threads,
  activeId,
}: {
  threads: AssistantThreadSummary[];
  /** The thread on screen, or null when this is a fresh conversation. */
  activeId: string | null;
}) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Conversations
        </h2>
        <Button
          render={<Link href="/assistant" />}
          size="xs"
          variant="ghost"
          aria-current={activeId === null ? "page" : undefined}
        >
          <MessageSquarePlus data-icon="inline-start" />
          New
        </Button>
      </div>

      {threads.length === 0 ? (
        <p className="px-1 text-sm text-muted-foreground">
          Nothing yet. Ask something and this conversation will be saved here.
        </p>
      ) : (
        <ul className="grid gap-1">
          {threads.map((thread) => {
            const active = thread.id === activeId;
            return (
              <li key={thread.id} className="flex items-center gap-1">
                <Link
                  href={`/assistant?thread=${thread.id}`}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-sm transition-colors",
                    active
                      ? "bg-cedar/10 font-medium text-cedar"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span className="block truncate">
                    {thread.title ?? "New conversation"}
                  </span>
                  <span
                    className="block text-[11px] text-muted-foreground"
                    suppressHydrationWarning
                  >
                    {formatRelativeTime(thread.updated_at)}
                  </span>
                </Link>

                <form action={deleteAssistantThread}>
                  <input type="hidden" name="threadId" value={thread.id} />
                  <Button
                    type="submit"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Delete “${thread.title ?? "New conversation"}”`}
                  >
                    <Trash2 />
                  </Button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
