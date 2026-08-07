"use client";
/**
 * Realtime message thread (T055, FR-016).
 *
 * **Broadcast vs postgres_changes.** contracts/api-routes.md sketched a
 * Broadcast topic per thread, and 0007_maintenance_chat.sql deliberately left
 * the `realtime.messages` authorization policies unwritten so the client could
 * decide (its "SEAM FOR T055"). This client subscribes with `postgres_changes`
 * on `public.messages`, filtered to one `thread_id`, because that path needs no
 * new policy to be correct: `messages` is already in the `supabase_realtime`
 * publication, and Realtime applies the table's own RLS to every replicated
 * row — so a subscriber receives exactly the messages it could have SELECTed,
 * enforced by the same policy that guards the history below it. A Broadcast
 * topic would have needed a second, parallel authorization rule on
 * `realtime.messages` that could drift from the first. One rule, one place.
 *
 * **Realtime is a nice-to-have.** A poll runs whenever the socket is not
 * subscribed, exactly as ExtractionStatus does, so a blocked WebSocket costs a
 * few seconds of latency rather than a dead conversation.
 *
 * **Sending is optimistic.** The message appears the moment it is typed, marked
 * as sending; the server action replaces it with the stored row, or hands the
 * text back with the reason it was refused. Nothing is ever silently lost.
 */
import * as React from "react";
import { CircleAlert, Loader, Send } from "lucide-react";

import { markThreadRead, sendMessage, type ThreadMessage } from "@/lib/db/messages";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import {
  formatClockTime,
  formatDayHeading,
  initials,
  personName,
} from "@/lib/utils/format";
import { MESSAGE_MAX_LENGTH } from "@/lib/validators/message";
import { Button } from "@/components/ui/button";

/** How often the fallback poll asks, while Realtime is not connected. */
const POLL_MS = 5000;

/** Two messages from the same person inside this window read as one turn. */
const GROUP_WINDOW_MS = 5 * 60 * 1000;

const SELECT =
  "id, thread_id, sender_id, body, created_at, sender:profiles!sender_id(id, full_name, email)";

interface Person {
  id: string;
  full_name: string | null;
  email: string | null;
}

interface PendingMessage {
  id: string;
  body: string;
  created_at: string;
}

function configured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function Thread({
  threadId,
  propertyId,
  currentUserId,
  initialMessages,
  participants,
  emptyLabel = "No messages yet. Say something — everyone on this request will see it.",
}: {
  threadId: string;
  propertyId: string;
  currentUserId: string;
  initialMessages: ThreadMessage[];
  /** The roster, so a live-delivered row can be named without a round trip. */
  participants: Person[];
  emptyLabel?: string;
}) {
  const [messages, setMessages] = React.useState<ThreadMessage[]>(initialMessages);
  const [pending, setPending] = React.useState<PendingMessage[]>([]);
  const [draft, setDraft] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [live, setLive] = React.useState(false);
  const [sending, startSending] = React.useTransition();

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const liveRef = React.useRef(false);

  // The newest message we hold, so the poll only ever asks for what is new.
  const latestRef = React.useRef(
    initialMessages.at(-1)?.created_at ?? new Date(0).toISOString(),
  );

  const names = React.useMemo(() => {
    const map = new Map<string, Person>();
    for (const person of participants) map.set(person.id, person);
    for (const message of initialMessages) {
      if (message.sender) map.set(message.sender_id, message.sender);
    }
    return map;
  }, [participants, initialMessages]);

  // The subscription must not be torn down and rebuilt every time the server
  // hands down a fresh array, so it reads the roster through a ref instead of
  // listing it as a dependency.
  const namesRef = React.useRef(names);
  React.useEffect(() => {
    namesRef.current = names;
  }, [names]);

  const apply = React.useCallback((incoming: ThreadMessage) => {
    if (incoming.created_at > latestRef.current) {
      latestRef.current = incoming.created_at;
    }
    setMessages((current) =>
      current.some((message) => message.id === incoming.id)
        ? current
        : [...current, incoming].sort((a, b) =>
            a.created_at.localeCompare(b.created_at),
          ),
    );
  }, []);

  // ------------------------------------------------------------------ live
  React.useEffect(() => {
    if (!configured()) return;

    const supabase = createClient();
    let cancelled = false;

    const channel = supabase
      .channel(`thread-${threadId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `thread_id=eq.${threadId}`,
        },
        (payload) => {
          if (cancelled) return;
          const row = payload.new as ThreadMessage;
          apply({
            ...row,
            sender: row.sender ?? namesRef.current.get(row.sender_id) ?? null,
          });
        },
      )
      .subscribe((state) => {
        if (cancelled) return;
        liveRef.current = state === "SUBSCRIBED";
        setLive(state === "SUBSCRIBED");
      });

    const timer = window.setInterval(async () => {
      if (cancelled || liveRef.current) return;
      const { data } = await supabase
        .from("messages")
        .select(SELECT)
        .eq("thread_id", threadId)
        .gt("created_at", latestRef.current)
        .order("created_at", { ascending: true });
      for (const row of (data ?? []) as unknown as ThreadMessage[]) apply(row);
    }, POLL_MS);

    return () => {
      cancelled = true;
      liveRef.current = false;
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [threadId, apply]);

  // ------------------------------------------------------------- unread
  // Stamped when the thread is opened and again each time somebody else says
  // something while it is on screen. Derived during render rather than held in
  // state, so this effect never chases its own tail.
  const lastForeignId =
    [...messages].reverse().find((message) => message.sender_id !== currentUserId)
      ?.id ?? null;

  React.useEffect(() => {
    void markThreadRead(threadId, propertyId);
  }, [threadId, propertyId, lastForeignId]);

  // ------------------------------------------------------------- scrolling
  React.useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length, pending.length]);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (body === "" || sending) return;

    const tempId = `pending-${crypto.randomUUID()}`;
    setPending((current) => [
      ...current,
      { id: tempId, body, created_at: new Date().toISOString() },
    ]);
    setDraft("");
    setError(null);

    startSending(async () => {
      const formData = new FormData();
      formData.set("thread_id", threadId);
      formData.set("propertyId", propertyId);
      formData.set("body", body);

      const result = await sendMessage(formData);
      setPending((current) => current.filter((entry) => entry.id !== tempId));

      if (result.ok && result.message) {
        apply(result.message);
        return;
      }
      setError(result.error ?? "That message could not be sent.");
      // Hand the words back rather than losing them.
      setDraft((current) => (current === "" ? body : current));
    });
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends, Shift+Enter breaks the line — what a chat box is expected
    // to do. The form is still a form, so a screen reader user can submit it
    // the ordinary way.
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  const rendered = renderable(messages, currentUserId, names);
  const empty = messages.length === 0 && pending.length === 0;

  return (
    <div className="grid gap-3">
      <div
        ref={scrollRef}
        className="max-h-[26rem] min-h-40 overflow-y-auto rounded-xl bg-muted/40 px-3 py-3 ring-1 ring-foreground/5"
        role="log"
        aria-live="polite"
        aria-label="Conversation"
      >
        {empty ? (
          <p className="px-1 py-8 text-center text-sm text-muted-foreground">
            {emptyLabel}
          </p>
        ) : (
          <ol className="grid gap-1">
            {rendered.map((entry) =>
              entry.kind === "day" ? (
                <li
                  key={`day-${entry.key}`}
                  className="my-2 text-center text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
                  suppressHydrationWarning
                >
                  {entry.label}
                </li>
              ) : (
                <li
                  key={entry.message.id}
                  className={cn(
                    "flex items-end gap-2",
                    entry.mine ? "flex-row-reverse" : "flex-row",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-7 shrink-0 place-items-center rounded-full bg-cedar/10 text-[10px] font-medium text-cedar",
                      entry.grouped && "invisible",
                    )}
                    aria-hidden={entry.grouped ? "true" : undefined}
                  >
                    {initials(entry.name)}
                  </span>
                  <div
                    className={cn(
                      "max-w-[min(32rem,80%)] rounded-xl px-3 py-2",
                      entry.mine
                        ? "bg-cedar text-plaster"
                        : "bg-card ring-1 ring-foreground/10",
                    )}
                  >
                    {entry.grouped ? null : (
                      <p
                        className={cn(
                          "text-xs font-medium",
                          entry.mine ? "text-plaster/80" : "text-muted-foreground",
                        )}
                      >
                        {entry.mine ? "You" : entry.name}
                      </p>
                    )}
                    <p className="text-sm whitespace-pre-line">
                      {entry.message.body}
                    </p>
                    <p
                      className={cn(
                        "mt-0.5 text-[10px] tabular-nums",
                        entry.mine ? "text-plaster/70" : "text-muted-foreground",
                      )}
                      suppressHydrationWarning
                    >
                      {formatClockTime(entry.message.created_at)}
                    </p>
                  </div>
                </li>
              ),
            )}
            {pending.map((entry) => (
              <li key={entry.id} className="flex flex-row-reverse items-end gap-2">
                <span className="size-7 shrink-0" aria-hidden="true" />
                <div className="max-w-[min(32rem,80%)] rounded-xl bg-cedar/60 px-3 py-2 text-plaster">
                  <p className="text-sm whitespace-pre-line">{entry.body}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-[10px] text-plaster/80">
                    <Loader className="size-2.5 animate-spin" />
                    Sending…
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      {!live ? (
        <p className="text-xs text-muted-foreground">
          Live updates unavailable — checking every few seconds.
        </p>
      ) : null}

      <form onSubmit={onSubmit} className="grid gap-2">
        <label htmlFor={`message-${threadId}`} className="sr-only">
          Message
        </label>
        <textarea
          id={`message-${threadId}`}
          name="body"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={onKeyDown}
          rows={2}
          maxLength={MESSAGE_MAX_LENGTH}
          placeholder="Write a message…"
          className="w-full resize-y rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
        />
        {error ? (
          <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
            <CircleAlert className="size-3.5" />
            {error}
          </p>
        ) : null}
        <div className="flex justify-end">
          <Button type="submit" disabled={sending || draft.trim() === ""}>
            <Send data-icon="inline-start" />
            {sending ? "Sending…" : "Send"}
          </Button>
        </div>
      </form>
    </div>
  );
}

type Rendered =
  | { kind: "day"; key: string; label: string }
  | {
      kind: "message";
      message: ThreadMessage;
      mine: boolean;
      name: string;
      /** True when this continues the previous turn: no repeated name or avatar. */
      grouped: boolean;
    };

/**
 * History with its day separators, and consecutive turns from one person
 * collapsed. Pure, so the ordering rules are testable and the render stays a
 * map over a list.
 */
function renderable(
  messages: ThreadMessage[],
  currentUserId: string,
  names: Map<string, Person>,
): Rendered[] {
  const out: Rendered[] = [];
  let previousDay = "";
  let previousSender = "";
  let previousAt = 0;

  for (const message of messages) {
    const day = message.created_at.slice(0, 10);
    if (day !== previousDay) {
      out.push({
        kind: "day",
        key: day,
        label: formatDayHeading(message.created_at),
      });
      previousDay = day;
      previousSender = "";
    }

    const at = new Date(message.created_at).getTime();
    const grouped =
      message.sender_id === previousSender && at - previousAt < GROUP_WINDOW_MS;

    out.push({
      kind: "message",
      message,
      mine: message.sender_id === currentUserId,
      name: personName(message.sender ?? names.get(message.sender_id) ?? null),
      grouped,
    });

    previousSender = message.sender_id;
    previousAt = at;
  }

  return out;
}
