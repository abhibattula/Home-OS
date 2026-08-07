"use client";
/**
 * The assistant chat (T071, FR-025) — streaming answers, a trace of what was
 * looked up, and an approval card for anything that would be written.
 *
 * Three decisions worth naming:
 *
 * 1. **The tool trace is shown, not hidden.** Every read the model performs
 *    appears as a small line above the answer ("Checked your properties",
 *    "Ran the expense report"). It is the receipt for the answer: the prompt
 *    forbids the model from saying anything a tool did not return, and this is
 *    how a user can tell that it didn't.
 *
 * 2. **Approvals are a round trip, not a confirm dialog.** `addToolApprovalResponse`
 *    records the decision on the message, and `sendAutomaticallyWhen` posts the
 *    conversation back so the server can execute the approved tool (or not).
 *    The predicate below covers three moments the SDK's own helpers cover
 *    between them: an approval has just been answered, a tool has produced
 *    output, and a tool was denied — that last one matters because
 *    `output-denied` is not a state `lastAssistantMessageIsCompleteWithToolCalls`
 *    accepts, and without it a denial would sit there unacknowledged.
 *
 * 3. **No state-setting effects.** `useChat` owns the conversation and the
 *    composer owns its draft; the only effect here scrolls a div, which is DOM
 *    work rather than a second copy of state (the `react-hooks/set-state-in-effect`
 *    rule this codebase enforces, see components/features/shared/use-dialog-action.ts).
 */
import * as React from "react";
import {
  DefaultChatTransport,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  getToolName,
} from "ai";
import { useChat } from "@ai-sdk/react";
import { CircleAlert, Search, Send, Sparkles } from "lucide-react";

import type { AssistantUIMessage } from "@/lib/ai/assistant";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  ApprovalCard,
  WRITE_TOOL_LABELS,
  type NameLookups,
} from "@/components/features/assistant/ApprovalCard";

/** What each read tool is called while it is running, and once it has run. */
const READ_TOOL_LABELS: Record<string, [running: string, done: string]> = {
  list_properties: ["Looking up your properties", "Checked your properties"],
  get_property_summary: ["Reading the property", "Read the property overview"],
  list_maintenance_requests: [
    "Checking maintenance",
    "Checked maintenance requests",
  ],
  get_lease_details: ["Opening the lease", "Read the lease"],
  get_expense_report: ["Running the numbers", "Ran the expense report"],
  list_upcoming_events: ["Checking the calendar", "Checked the calendar"],
  search_documents: ["Searching your documents", "Searched your documents"],
  summarize_thread: ["Reading the conversation", "Read the conversation"],
};

/** Openers that show what the assistant is for without a tour. */
const SUGGESTIONS = [
  "What properties do I have?",
  "What's coming up in the next two weeks?",
  "Which maintenance requests are still open?",
  "Remind me to service the boiler",
];

/**
 * The fields a tool part carries, flattened. The SDK's `ToolUIPart` is a union
 * keyed by `state` — precise, and awkward to read through when the renderer's
 * job is "show whatever this part has got". Reading it flat is honest as long
 * as every field stays optional.
 */
type ToolPartFields = {
  toolCallId: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { id: string; approved?: boolean };
};

/**
 * True when the last assistant turn is waiting on the server rather than on the
 * user: an approval was just answered, or every tool in the last step has
 * finished one way or another (output, error, or refusal).
 */
function needsAnotherRoundTrip({
  messages,
}: {
  messages: AssistantUIMessage[];
}): boolean {
  if (lastAssistantMessageIsCompleteWithApprovalResponses({ messages })) {
    return true;
  }

  const message = messages[messages.length - 1];
  if (!message || message.role !== "assistant") return false;

  const lastStep = message.parts.reduce(
    (index, part, at) => (part.type === "step-start" ? at : index),
    -1,
  );
  const tools = message.parts
    .slice(lastStep + 1)
    .filter(isToolUIPart)
    .filter((part) => !part.providerExecuted);

  return (
    tools.length > 0 &&
    tools.every(
      (part) =>
        part.state === "output-available" ||
        part.state === "output-error" ||
        part.state === "output-denied",
    )
  );
}

export function AssistantChat({
  threadId,
  initialMessages,
  names,
}: {
  /** The conversation's id — also the chat id, so the two cannot diverge. */
  threadId: string;
  initialMessages: AssistantUIMessage[];
  names: NameLookups;
}) {
  const [draft, setDraft] = React.useState("");
  const scrollRef = React.useRef<HTMLDivElement>(null);

  const { messages, sendMessage, addToolApprovalResponse, status, error } =
    useChat<AssistantUIMessage>({
      id: threadId,
      messages: initialMessages,
      // UUIDs on both ends: the route persists messages by id (0009).
      generateId: () => crypto.randomUUID(),
      transport: new DefaultChatTransport<AssistantUIMessage>({
        api: "/api/ai/chat",
        prepareSendMessagesRequest: ({ id, messages: outgoing }) => ({
          body: { threadId: id, messages: outgoing },
        }),
      }),
      sendAutomaticallyWhen: needsAnotherRoundTrip,
    });

  const busy = status === "submitted" || status === "streaming";

  // DOM only — see the header note about state-setting effects.
  React.useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, status]);

  function ask(text: string) {
    const question = text.trim();
    if (question === "" || busy) return;
    setDraft("");
    void sendMessage({ text: question });
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    ask(draft);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  return (
    <div className="grid gap-3">
      <div
        ref={scrollRef}
        className="min-h-[22rem] max-h-[32rem] overflow-y-auto rounded-xl bg-muted/40 px-3 py-4 ring-1 ring-foreground/5"
        role="log"
        aria-live="polite"
        aria-label="Assistant conversation"
      >
        {messages.length === 0 ? (
          <div className="grid place-items-center gap-3 px-2 py-10 text-center">
            <Sparkles className="size-7 text-cedar" />
            <p className="max-w-sm text-sm text-muted-foreground">
              Ask about your properties, money, maintenance or what is coming
              up. I only answer from your own records — and I will ask before
              writing anything.
            </p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {SUGGESTIONS.map((suggestion) => (
                <Button
                  key={suggestion}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => ask(suggestion)}
                >
                  {suggestion}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="grid gap-4">
            {messages.map((message) => (
              <li key={message.id} className="grid gap-2">
                <MessageTurn
                  message={message}
                  names={names}
                  busy={busy}
                  onDecision={(approvalId, approved) =>
                    void addToolApprovalResponse({ id: approvalId, approved })
                  }
                />
              </li>
            ))}
          </ol>
        )}

        {status === "submitted" ? (
          <p className="mt-3 px-1 text-xs text-muted-foreground">Thinking…</p>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="flex items-center gap-1.5 text-sm text-destructive"
        >
          <CircleAlert className="size-3.5" />
          {error.message || "The assistant could not answer that."}
        </p>
      ) : null}

      <form onSubmit={onSubmit} className="grid gap-2">
        <label htmlFor={`assistant-${threadId}`} className="sr-only">
          Ask the assistant
        </label>
        <textarea
          id={`assistant-${threadId}`}
          name="question"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={onKeyDown}
          rows={2}
          maxLength={2000}
          placeholder="Ask about your properties…"
          className="w-full resize-y rounded-lg border border-input bg-background px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Answers come from your records. Writes need your approval.
          </p>
          <Button type="submit" disabled={busy || draft.trim() === ""}>
            <Send data-icon="inline-start" />
            {busy ? "Working…" : "Ask"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function MessageTurn({
  message,
  names,
  busy,
  onDecision,
}: {
  message: AssistantUIMessage;
  names: NameLookups;
  busy: boolean;
  onDecision: (approvalId: string, approved: boolean) => void;
}) {
  if (message.role === "user") {
    const said = message.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim();
    return (
      <div className="flex justify-end">
        <p className="max-w-[min(34rem,85%)] rounded-xl bg-cedar px-3 py-2 text-sm whitespace-pre-line text-plaster">
          {said}
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      {message.parts.map((part, index) => {
        if (part.type === "text") {
          const said = part.text.trim();
          if (said === "") return null;
          return (
            <p
              key={`${message.id}-text-${index}`}
              className="max-w-[min(40rem,95%)] rounded-xl bg-card px-3 py-2 text-sm whitespace-pre-line ring-1 ring-foreground/10"
            >
              {said}
            </p>
          );
        }

        if (!isToolUIPart(part)) return null;
        const tool = part as unknown as ToolPartFields;
        const toolName = getToolName(part);

        if (toolName in WRITE_TOOL_LABELS) {
          return (
            <div key={tool.toolCallId} className="max-w-[min(34rem,95%)]">
              <ApprovalCard
                toolName={toolName}
                input={tool.input}
                state={tool.state}
                approved={tool.approval?.approved}
                output={tool.output}
                errorText={tool.errorText}
                names={names}
                pending={busy}
                onDecision={(approved) => {
                  if (tool.approval) onDecision(tool.approval.id, approved);
                }}
              />
            </div>
          );
        }

        const [running, done] = READ_TOOL_LABELS[toolName] ?? [
          `Running ${toolName}`,
          `Used ${toolName}`,
        ];
        const finished =
          tool.state === "output-available" || tool.state === "output-error";
        return (
          <p
            key={tool.toolCallId}
            className={cn(
              "flex items-center gap-1.5 px-1 text-xs",
              finished ? "text-muted-foreground" : "text-cedar",
            )}
          >
            <Search className="size-3" />
            {finished ? done : `${running}…`}
          </p>
        );
      })}
    </div>
  );
}
