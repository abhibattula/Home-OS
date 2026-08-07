/**
 * Assistant WRITE tools (T069) — the four approval-gated tools of
 * contracts/ai-schemas.md §Assistant tools.
 *
 * ===========================================================================
 * THE LOAD-BEARING RULE (Constitution P1 — RLS is the security boundary)
 * ===========================================================================
 * Every tool in this file executes through the CALLER'S RLS-scoped Supabase
 * client (`lib/supabase/server.ts`) — never `lib/supabase/admin.ts`, never the
 * service role. See the header of read.ts for why that containment is the
 * whole security story of a model with tools. It matters more here than there:
 * a read the policies refuse costs an unanswered question, a write they refuse
 * would cost somebody else's data.
 *
 * Two further rules make these four safe to hand a model:
 *
 *   1. **Nothing here writes until a human says so.** Each tool carries
 *      `needsApproval: true`, so the SDK stops the loop, streams an approval
 *      request to the browser, and only ever calls `execute` after the user
 *      taps Approve. Deny never reaches `execute` at all — the denial is
 *      structural, not a branch inside a function that could be got wrong.
 *      Drafting the text of a message needs no approval; *sending* it does.
 *   2. **The write is the same write the form does.** Each tool builds the
 *      exact FormData the dialog would submit and calls the same server action
 *      (`lib/db/*`), which re-parses it through the same `lib/validators`
 *      schema. So the model cannot reach a code path a person could not, and a
 *      rule added to a form — a repeating task needs a date, a request belongs
 *      to a unit or a room but not both, money is positive integer cents —
 *      binds the assistant the moment it is written, with nothing to keep in
 *      sync. The tool's own `inputSchema` is that same validator, so the model
 *      is told the rules up front rather than discovering them as refusals.
 */
import { tool } from "ai";

import { createExpense } from "@/lib/db/expenses";
import { createMaintenanceRequest } from "@/lib/db/maintenance";
import { sendMessage } from "@/lib/db/messages";
import { createTask } from "@/lib/db/tasks";
import { centsToDecimalString } from "@/lib/utils/money";
import { expenseCreate } from "@/lib/validators/expense";
import { maintenanceRequestFromAssistant } from "@/lib/validators/maintenance";
import { messageCreate } from "@/lib/validators/message";
import { taskCreate } from "@/lib/validators/task";

/** FormData from a plain object, skipping absent fields the way a form does. */
function formOf(fields: Record<string, string | number | null | undefined>) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined || value === "") continue;
    formData.set(key, String(value));
  }
  return formData;
}

/** What a tool returns when the action refused. Never throws — the model reads it. */
function refused(error: string | undefined, fallback: string) {
  return { ok: false as const, error: error ?? fallback };
}

// ---------------------------------------------------------------------------
// create_maintenance_request
// ---------------------------------------------------------------------------

const createMaintenanceRequestTool = tool({
  description:
    "File a maintenance request against a property. Creates the request, its " +
    "conversation thread, and asks for an AI triage — the same thing the " +
    "'Report an issue' form does. Use it when the user describes something " +
    "broken and wants it logged. Write the title and description in the user's " +
    "own words; do not invent symptoms, causes, or a location they did not give. " +
    "Requires the user's approval before anything is written.",
  inputSchema: maintenanceRequestFromAssistant,
  needsApproval: true,
  execute: async (input) => {
    const result = await createMaintenanceRequest(
      formOf({
        propertyId: input.propertyId,
        title: input.title,
        description: input.description,
        unit_id: input.unit_id,
        room_id: input.room_id,
        category: input.category,
        priority: input.priority,
      }),
    );
    if (!result.ok) {
      return refused(result.error, "That request could not be filed.");
    }
    return {
      ok: true as const,
      requestId: result.requestId,
      message:
        "Request filed. It is open on the property's maintenance list and its " +
        "conversation thread is ready.",
    };
  },
});

// ---------------------------------------------------------------------------
// create_task
// ---------------------------------------------------------------------------

const createTaskTool = tool({
  description:
    "Add a to-do. Leave property_id empty for a personal task; set it to put " +
    "the task on a property (which needs owner or manager access). A repeating " +
    "task must carry the date it repeats from. Use it when the user asks to be " +
    "reminded of something or says they need to do something. Requires the " +
    "user's approval before anything is written.",
  inputSchema: taskCreate,
  needsApproval: true,
  execute: async (input) => {
    const result = await createTask(
      formOf({
        title: input.title,
        notes: input.notes,
        property_id: input.property_id,
        assigned_to: input.assigned_to,
        due_on: input.due_on,
        recurrence: input.recurrence,
      }),
    );
    if (!result.ok) {
      return refused(result.error, "That task could not be added.");
    }
    return { ok: true as const, message: "Task added." };
  },
});

// ---------------------------------------------------------------------------
// add_expense
// ---------------------------------------------------------------------------

const addExpenseTool = tool({
  description:
    "Record a transaction against a property — an expense or a payment " +
    "received. Amounts are POSITIVE integer cents in both directions; the " +
    "direction lives in `kind` ('expense' or 'income'), never in the sign. " +
    "$1,850.00 is 185000. Only owners and managers can write to a property's " +
    "books. Use the exact figure the user gave; if they were vague about the " +
    "amount or the date, ask rather than round. Requires the user's approval " +
    "before anything is written.",
  inputSchema: expenseCreate,
  needsApproval: true,
  execute: async (input) => {
    const result = await createExpense(
      formOf({
        propertyId: input.propertyId,
        unit_id: input.unit_id,
        kind: input.kind,
        category: input.category,
        // The form field is a decimal string; `formCents` parses it back to the
        // same integer, so the assistant and the dialog agree to the cent.
        amount: centsToDecimalString(input.amount_cents),
        incurred_on: input.incurred_on,
        vendor: input.vendor,
        description: input.description,
        receipt_document_id: input.receipt_document_id,
        recurrence: input.recurrence,
        next_occurs_on: input.next_occurs_on,
      }),
    );
    if (!result.ok) {
      return refused(result.error, "That transaction could not be recorded.");
    }
    return { ok: true as const, message: "Transaction recorded." };
  },
});

// ---------------------------------------------------------------------------
// send_message
// ---------------------------------------------------------------------------

const sendMessageTool = tool({
  description:
    "Send a message into a conversation the user takes part in — usually the " +
    "thread attached to a maintenance request. Drafting text for the user to " +
    "read costs nothing and needs no tool; call this ONLY when they have asked " +
    "you to actually send it. Call summarize_thread first so the message answers " +
    "what was already said. It is sent under the user's own name, so write in " +
    "their voice. Requires the user's approval before anything is sent.",
  inputSchema: messageCreate,
  needsApproval: true,
  execute: async (input) => {
    const result = await sendMessage(
      formOf({ thread_id: input.thread_id, body: input.body }),
    );
    if (!result.ok) {
      return refused(result.error, "That message could not be sent.");
    }
    return { ok: true as const, message: "Message sent." };
  },
});

/**
 * The write half of the assistant's toolset. Names match
 * contracts/ai-schemas.md exactly, and every one of them is `needsApproval`.
 */
export const writeTools = {
  create_maintenance_request: createMaintenanceRequestTool,
  create_task: createTaskTool,
  add_expense: addExpenseTool,
  send_message: sendMessageTool,
} as const;

export type WriteToolName = keyof typeof writeTools;

/**
 * The tool names that must never execute without a human tapping Approve.
 * Exported so tests/unit/assistant-tools.test.ts can assert the flag rather
 * than trust it, and so the chat UI can label the card before the SDK's
 * approval part arrives.
 */
export const APPROVAL_REQUIRED: readonly WriteToolName[] = [
  "create_maintenance_request",
  "create_task",
  "add_expense",
  "send_message",
];
