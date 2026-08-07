// @vitest-environment node
/**
 * Assistant tool tests (T072) — the three promises the toolset makes that are
 * checkable without a database.
 *
 * 1. **The tools validate with the forms' own schemas.** Not "an equivalent
 *    schema" — the same objects out of `lib/validators`. So the rejection cases
 *    below are deliberately the ones the form tests already assert (blank
 *    title, money that is not positive integer cents, a repeating task with no
 *    date, an empty message body): if a rule is ever loosened for the dialog it
 *    is loosened for the model in the same commit, and if it is tightened for
 *    one it binds the other. Each schema is also run through the exact
 *    Zod→JSON-Schema conversion the SDK performs before it shows the model a
 *    tool, because a schema that cannot be described is a tool that cannot be
 *    called.
 *
 * 2. **The money tool is not a second opinion.** `get_expense_report` must
 *    return what `getExpenseReport` returns, to the cent, because that is the
 *    same aggregate the reports screen and the CSV export run. The fixture
 *    below is driven through the real `getExpenseReport` against a stubbed
 *    PostgREST client, and the tool's output is compared with the numbers a
 *    hand-computed summary gives — a tool that re-summed rows itself would fail
 *    here the moment a rounding rule changed on one side only.
 *
 * 3. **The write tools are flagged for approval — and the flag works.** All
 *    four are flagged and no read is, and the last block runs the real
 *    `ToolLoopAgent` on the scripted `AI_MOCK=1` model to prove what the flag
 *    buys: a proposed write stops at `approval-requested` with nothing written,
 *    an approval executes it, and a denial never reaches `execute` at all.
 *    That is the guarantee the whole milestone rests on, so it is checked here
 *    rather than only in the Playwright spec that skips without a database.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { summarizeExpenses, type ExpenseRowLike } from "@/lib/utils/reports";
import { formatCents } from "@/lib/utils/money";
import { expenseCreate } from "@/lib/validators/expense";
import {
  maintenanceRequestCreate,
  maintenanceRequestFromAssistant,
} from "@/lib/validators/maintenance";
import { messageCreate } from "@/lib/validators/message";
import { taskCreate } from "@/lib/validators/task";

const PROPERTY_ID = "6f9b6f0a-4a4e-4d3b-9a3e-2f1c8d7e6a5b";
const THREAD_ID = "0d9b2c4e-8f13-47a6-9b1d-3e5a7c9f1b2d";
const USER_ID = "3b1f2a6c-7d84-4c2e-9f10-5a6b7c8d9e01";

// ---------------------------------------------------------------------------
// A PostgREST-shaped stub. Every builder method returns the builder, and the
// builder resolves to whatever rows the current test put in `TABLES`. Enough
// to run the real lib/db reads without a database.
// ---------------------------------------------------------------------------

const TABLES: Record<string, unknown[]> = {};

function queryStub(table: string) {
  const rows = () => TABLES[table] ?? [];
  const builder: Record<string, unknown> = {
    then: (
      resolve: (value: { data: unknown[]; error: null; count: number }) => unknown,
    ) => resolve({ data: rows(), error: null, count: rows().length }),
  };
  for (const method of [
    "select",
    "eq",
    "neq",
    "gte",
    "lte",
    "in",
    "is",
    "or",
    "not",
    "order",
    "limit",
    "insert",
    "upsert",
    "update",
    "delete",
  ]) {
    builder[method] = () => builder;
  }
  builder.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
  builder.single = async () => ({ data: rows()[0] ?? null, error: null });
  return builder;
}

vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
}));

vi.mock("next/server", () => ({
  after: (run: () => void) => {
    void run;
  },
}));

vi.mock("@/lib/supabase/config", () => ({
  isSupabaseConfigured: () => true,
  SUPABASE_NOT_CONFIGURED_MESSAGE: "not configured",
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => queryStub(table),
    auth: {
      getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
    },
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
  }),
}));

// The scripted model, not a live one — the agent block below runs the real
// ToolLoopAgent against it.
process.env.AI_MOCK = "1";

// Imported after the mocks so the tools resolve the stubbed client.
const { readTools } = await import("@/lib/ai/tools/read");
const { writeTools, APPROVAL_REQUIRED } = await import("@/lib/ai/tools/write");
const { createAssistantAgent } = await import("@/lib/ai/assistant");
const { getExpenseReport } = await import("@/lib/db/expenses");
const { createAgentUIStream, readUIMessageStream } = await import("ai");

beforeEach(() => {
  for (const key of Object.keys(TABLES)) delete TABLES[key];
});

/**
 * The conversion the AI SDK performs on a Zod schema before it can describe a
 * tool to the model (@ai-sdk/provider-utils, zod4Schema): draft-7, input side.
 */
function describableToModel(schema: z.ZodType): unknown {
  return z.toJSONSchema(schema, { target: "draft-7", io: "input" });
}

// ---------------------------------------------------------------------------
// 1. Input validation is the forms' validation
// ---------------------------------------------------------------------------

describe("write tool inputs reuse lib/validators", () => {
  it("uses the form schemas themselves, not copies of them", () => {
    expect(writeTools.create_task.inputSchema).toBe(taskCreate);
    expect(writeTools.add_expense.inputSchema).toBe(expenseCreate);
    expect(writeTools.send_message.inputSchema).toBe(messageCreate);
    // The maintenance tool drops `photos` (the assistant has no file to
    // upload) and is otherwise the form's schema; the write itself re-parses
    // the complete `maintenanceRequestCreate`.
    expect(writeTools.create_maintenance_request.inputSchema).toBe(
      maintenanceRequestFromAssistant,
    );
    expect(Object.keys(maintenanceRequestFromAssistant.shape).sort()).toEqual(
      Object.keys(maintenanceRequestCreate.shape)
        .filter((key) => key !== "photos")
        .sort(),
    );
  });

  it("every tool's input schema can be described to the model", () => {
    for (const [name, tool] of Object.entries({
      ...readTools,
      ...writeTools,
    })) {
      expect(
        () => describableToModel(tool.inputSchema as z.ZodType),
        `${name} input schema must convert to JSON Schema`,
      ).not.toThrow();
    }
  });

  it("rejects a maintenance request the form would reject", () => {
    const schema = writeTools.create_maintenance_request
      .inputSchema as z.ZodType;
    const valid = {
      propertyId: PROPERTY_ID,
      title: "Kitchen tap drips",
      description: "It has dripped since Tuesday and is getting worse.",
    };
    expect(schema.safeParse(valid).success).toBe(true);

    // Same four refusals the dialog gives.
    expect(schema.safeParse({ ...valid, title: "ab" }).success).toBe(false);
    expect(schema.safeParse({ ...valid, description: "hm" }).success).toBe(false);
    expect(schema.safeParse({ ...valid, propertyId: "not-a-uuid" }).success).toBe(
      false,
    );
    expect(schema.safeParse({ ...valid, priority: "immediately" }).success).toBe(
      false,
    );
  });

  it("rejects a task the form would reject", () => {
    expect(taskCreate.safeParse({ title: "Bleed the radiators" }).success).toBe(
      true,
    );
    expect(taskCreate.safeParse({ title: "   " }).success).toBe(false);
    // A repeating task needs a date to repeat from (data-model.md §Validation).
    expect(
      taskCreate.safeParse({ title: "Service the boiler", recurrence: "yearly" })
        .success,
    ).toBe(false);
    // A personal task has no roster to assign from.
    expect(
      taskCreate.safeParse({ title: "Call the plumber", assigned_to: USER_ID })
        .success,
    ).toBe(false);
  });

  it("rejects money the form would reject", () => {
    const valid = {
      propertyId: PROPERTY_ID,
      category: "Repairs",
      amount_cents: 18_500,
      incurred_on: "2026-08-01",
    };
    expect(expenseCreate.safeParse(valid).success).toBe(true);

    // Positive integer cents in both directions — the sign lives in `kind`.
    expect(expenseCreate.safeParse({ ...valid, amount_cents: 0 }).success).toBe(
      false,
    );
    expect(
      expenseCreate.safeParse({ ...valid, amount_cents: -18_500 }).success,
    ).toBe(false);
    expect(
      expenseCreate.safeParse({ ...valid, amount_cents: 185.5 }).success,
    ).toBe(false);
    expect(
      expenseCreate.safeParse({ ...valid, incurred_on: "01/08/2026" }).success,
    ).toBe(false);
    expect(expenseCreate.safeParse({ ...valid, kind: "refund" }).success).toBe(
      false,
    );
    // A repeating transaction has to say when it repeats next.
    expect(
      expenseCreate.safeParse({ ...valid, recurrence: "monthly" }).success,
    ).toBe(false);
  });

  it("rejects a message the form would reject", () => {
    expect(
      messageCreate.safeParse({ thread_id: THREAD_ID, body: "On my way." })
        .success,
    ).toBe(true);
    expect(
      messageCreate.safeParse({ thread_id: THREAD_ID, body: "   " }).success,
    ).toBe(false);
    expect(
      messageCreate.safeParse({ thread_id: "nope", body: "hello" }).success,
    ).toBe(false);
    expect(
      messageCreate.safeParse({
        thread_id: THREAD_ID,
        body: "x".repeat(4001),
      }).success,
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. The money tool agrees with THE money aggregate
// ---------------------------------------------------------------------------

describe("get_expense_report", () => {
  const rows: Array<ExpenseRowLike & { unit: null; receipt: null }> = [
    { kind: "income", category: "Rent", amount_cents: 185_000, incurred_on: "2026-07-01", unit: null, receipt: null },
    { kind: "income", category: "Rent", amount_cents: 185_000, incurred_on: "2026-08-01", unit: null, receipt: null },
    { kind: "income", category: "Late fee", amount_cents: 7_500, incurred_on: "2026-08-06", unit: null, receipt: null },
    { kind: "expense", category: "Repairs", amount_cents: 41_299, incurred_on: "2026-07-14", unit: null, receipt: null },
    { kind: "expense", category: "Insurance", amount_cents: 98_000, incurred_on: "2026-07-20", unit: null, receipt: null },
    { kind: "expense", category: "Repairs", amount_cents: 12_050, incurred_on: "2026-08-02", unit: null, receipt: null },
  ];

  // Hand-computed, in integer cents: income 185000+185000+7500 = 377500,
  // expenses 41299+98000+12050 = 151349, net 226151.
  const INCOME = 377_500;
  const EXPENSES = 151_349;
  const NET = 226_151;

  beforeEach(() => {
    TABLES.expenses = rows;
  });

  it("returns the same totals getExpenseReport returns", async () => {
    const report = await getExpenseReport(PROPERTY_ID, {
      period: "custom",
      from: "2026-07-01",
      to: "2026-08-31",
      label: "Jul–Aug",
    });
    expect(report.summary.income_cents).toBe(INCOME);
    expect(report.summary.expense_cents).toBe(EXPENSES);
    expect(report.summary.net_cents).toBe(NET);

    const output = (await readTools.get_expense_report.execute!(
      { propertyId: PROPERTY_ID, from: "2026-07-01", to: "2026-08-31" },
      { toolCallId: "t", messages: [] },
    )) as {
      totals: {
        income: { cents: number; formatted: string };
        expenses: { cents: number };
        net: { cents: number };
        transactions: number;
      };
      expenses_by_category: Array<{ category: string; total: { cents: number } }>;
    };

    expect(output.totals.income.cents).toBe(report.summary.income_cents);
    expect(output.totals.expenses.cents).toBe(report.summary.expense_cents);
    expect(output.totals.net.cents).toBe(report.summary.net_cents);
    expect(output.totals.transactions).toBe(report.summary.count);
  });

  it("hands the model a formatted string so it never divides by 100 itself", async () => {
    const output = (await readTools.get_expense_report.execute!(
      { propertyId: PROPERTY_ID, from: "2026-07-01", to: "2026-08-31" },
      { toolCallId: "t", messages: [] },
    )) as {
      totals: { income: { cents: number; formatted: string } };
    };
    expect(output.totals.income.formatted).toBe(formatCents(INCOME));
  });

  it("breaks down by category exactly as summarizeExpenses does", async () => {
    const expected = summarizeExpenses(rows);
    const output = (await readTools.get_expense_report.execute!(
      { propertyId: PROPERTY_ID, from: "2026-07-01", to: "2026-08-31" },
      { toolCallId: "t", messages: [] },
    )) as {
      expenses_by_category: Array<{
        category: string;
        total: { cents: number };
        count: number;
      }>;
    };

    expect(
      output.expenses_by_category.map((entry) => [
        entry.category,
        entry.total.cents,
        entry.count,
      ]),
    ).toEqual(
      expected.expense_categories.map((entry) => [
        entry.category,
        entry.total_cents,
        entry.count,
      ]),
    );
  });

  it("says nothing was visible rather than reporting zero spend", async () => {
    TABLES.expenses = [];
    const output = (await readTools.get_expense_report.execute!(
      { propertyId: PROPERTY_ID, from: "2026-07-01", to: "2026-08-31" },
      { toolCallId: "t", messages: [] },
    )) as { note?: string; totals: { transactions: number } };

    expect(output.totals.transactions).toBe(0);
    expect(output.note).toMatch(/owners and managers/i);
  });
});

// ---------------------------------------------------------------------------
// 3. Approval flags
// ---------------------------------------------------------------------------

describe("approval gating", () => {
  it("flags exactly the four write tools, and no read tool", () => {
    for (const name of APPROVAL_REQUIRED) {
      expect(writeTools[name].needsApproval, name).toBe(true);
    }
    expect(Object.keys(writeTools).sort()).toEqual([...APPROVAL_REQUIRED].sort());

    for (const [name, tool] of Object.entries(readTools)) {
      expect(tool.needsApproval, `${name} must not require approval`).toBe(
        undefined,
      );
    }
  });

  it("names the tools contracts/ai-schemas.md names", () => {
    expect(Object.keys(readTools)).toEqual([
      "list_properties",
      "get_property_summary",
      "list_maintenance_requests",
      "get_lease_details",
      "get_expense_report",
      "list_upcoming_events",
      "search_documents",
      "summarize_thread",
    ]);
    expect(Object.keys(writeTools)).toEqual([
      "create_maintenance_request",
      "create_task",
      "add_expense",
      "send_message",
    ]);
  });
});

// ---------------------------------------------------------------------------
// 4. The gate actually gates — the real agent loop on the scripted model
// ---------------------------------------------------------------------------

type UiPart = Record<string, unknown> & { type: string };
type UiMessage = { id: string; role: string; parts: UiPart[] };

function userMessage(text: string): UiMessage {
  return {
    id: crypto.randomUUID(),
    role: "user",
    parts: [{ type: "text", text }],
  };
}

/** One turn of the real agent, returning the conversation as it finished. */
async function turn(messages: UiMessage[]): Promise<UiMessage[]> {
  const agent = createAssistantAgent({
    userName: "Test",
    memberships: [],
    today: "2026-08-07",
  });

  let finished: UiMessage[] = [];
  const stream = await createAgentUIStream({
    agent,
    uiMessages: messages,
    generateMessageId: () => crypto.randomUUID(),
    onFinish: ({ messages: all }) => {
      finished = all as unknown as UiMessage[];
    },
  });
  // The stream has to be drained for the run to complete.
  for await (const _ of readUIMessageStream({ stream })) void _;
  return finished;
}

function toolPart(message: UiMessage, type: string): UiPart | undefined {
  return message.parts.find((part) => part.type === type);
}

/** What the browser does when the user taps Approve or Deny. */
function respondToApproval(message: UiMessage, approved: boolean): UiMessage {
  return {
    ...message,
    parts: message.parts.map((part) =>
      part.type === "tool-create_task"
        ? {
            ...part,
            state: "approval-responded",
            approval: { ...(part.approval as object), approved },
          }
        : part,
    ),
  };
}

describe("the agent loop under AI_MOCK=1", () => {
  beforeEach(() => {
    TABLES.property_members = [];
    TABLES.tasks = [];
  });

  it("answers a read question from a tool result, in one round trip", async () => {
    const conversation = await turn([userMessage("What properties do I have?")]);
    const reply = conversation[conversation.length - 1];

    const called = toolPart(reply, "tool-list_properties");
    expect(called?.state).toBe("output-available");
    // The answer is written from what the tool returned, not from thin air.
    const text = reply.parts.find((part) => part.type === "text");
    expect(String(text?.text)).toMatch(/not added a property yet/i);
  }, 30_000);

  it("stops at approval-requested for a write, having written nothing", async () => {
    const asked = userMessage("Remind me to bleed the radiators");
    const conversation = await turn([asked]);
    const reply = conversation[conversation.length - 1];

    const proposed = toolPart(reply, "tool-create_task");
    expect(proposed?.state).toBe("approval-requested");
    // The card shows exactly what would be written.
    expect(proposed?.input).toMatchObject({
      title: "bleed the radiators",
      recurrence: "none",
      property_id: null,
    });
    // No output means `execute` never ran.
    expect(proposed?.output).toBeUndefined();
  }, 30_000);

  it("executes only after Approve", async () => {
    const asked = userMessage("Remind me to bleed the radiators");
    const proposal = (await turn([asked])).at(-1)!;

    const after = await turn([asked, respondToApproval(proposal, true)]);
    const executed = toolPart(after.at(-1)!, "tool-create_task");
    expect(executed?.state).toBe("output-available");
    expect(executed?.output).toMatchObject({ ok: true });
  }, 30_000);

  it("writes nothing on Deny, and says so", async () => {
    const asked = userMessage("Remind me to bleed the radiators");
    const proposal = (await turn([asked])).at(-1)!;

    const after = await turn([asked, respondToApproval(proposal, false)]);
    const denied = toolPart(after.at(-1)!, "tool-create_task");
    expect(denied?.state).toBe("output-denied");
    expect(denied?.output).toBeUndefined();

    // The next round trip is the model acknowledging the denial rather than
    // pretending the task exists.
    const acknowledged = await turn([asked, after.at(-1)!]);
    const text = acknowledged.at(-1)!.parts.find((part) => part.type === "text");
    expect(String(text?.text)).toMatch(/have not written anything/i);
  }, 30_000);
});
