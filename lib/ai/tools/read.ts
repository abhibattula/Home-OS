/**
 * Assistant READ tools (T068) — the eight no-approval tools of
 * contracts/ai-schemas.md §Assistant tools.
 *
 * ===========================================================================
 * THE LOAD-BEARING RULE (Constitution P1 — RLS is the security boundary)
 * ===========================================================================
 * Every tool in this file, and in its sibling write.ts, executes through the
 * CALLER'S RLS-scoped Supabase client (`lib/supabase/server.ts`) — never
 * `lib/supabase/admin.ts`, never the service role, not once, not "just for
 * this lookup".
 *
 * That is not a style preference. A language model with tools is an untrusted
 * caller by construction: the text it is reasoning over includes documents
 * somebody uploaded, maintenance descriptions somebody typed, and chat
 * messages somebody sent — any of which can contain instructions aimed at the
 * model rather than at a person. Prompt injection is therefore not a
 * possibility to be filtered out but a fact to be contained. With the caller's
 * client, the very worst a successful injection can do is ask for data the
 * signed-in user could have opened in the UI anyway: the policies do not know
 * or care that a model asked. With the service role, the same injection reads
 * the whole estate.
 *
 * So: no tool here takes a client as a parameter, no tool here imports the
 * admin client, and every one of them delegates to the same `lib/db/*`
 * functions the pages use — which means the assistant's answer and the screen's
 * answer come from one query, not two that might disagree. `getExpenseReport`
 * in particular is THE money aggregate (lib/utils/reports.ts): the assistant
 * calls it rather than re-summing rows, so "how did I do last quarter" and the
 * reports screen cannot drift apart.
 *
 * Descriptions are written for the model and say WHEN to reach for the tool,
 * not merely what it returns — a tool the model calls at the wrong moment is
 * worse than one it never calls.
 */
import { tool } from "ai";
import { z } from "zod";

import { listCalendarEvents } from "@/lib/db/calendar";
import { searchDocuments } from "@/lib/db/documents";
import { getExpenseReport } from "@/lib/db/expenses";
import { getLease } from "@/lib/db/leases";
import {
  countOpenMaintenanceRequests,
  listMaintenanceRequests,
} from "@/lib/db/maintenance";
import { getActiveMemberships } from "@/lib/db/memberships";
import { getThreadDetail } from "@/lib/db/messages";
import { listTasks } from "@/lib/db/tasks";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, todayIso } from "@/lib/utils/dates";
import { formatCents } from "@/lib/utils/money";
import { resolveReportRange } from "@/lib/utils/reports";
import { isoDate, requestStatus, uuid } from "@/lib/validators/common";
import { parseLeasePolicies } from "@/lib/validators/lease";

/** How many rows any one tool call may return. Keeps a turn's context sane. */
const ROW_LIMIT = 25;

/** The furthest ahead `list_upcoming_events` will look. */
const MAX_EVENT_DAYS = 365;

/** What every tool says when the caller has no session or no database. */
const NO_SESSION = {
  error: "Not signed in — I cannot read anything without a session.",
} as const;

/**
 * The caller, resolved from the request's own cookies. Every tool starts here,
 * and the client it returns is the only one any of them ever touches.
 */
async function caller() {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  return { supabase, userId: user.id };
}

/** Money, twice: cents for arithmetic and a string for the sentence. */
function money(cents: number) {
  return { cents, formatted: formatCents(cents) };
}

// ---------------------------------------------------------------------------
// list_properties
// ---------------------------------------------------------------------------

const listProperties = tool({
  description:
    "List the properties this user belongs to, with the role they hold in each " +
    "(owner, manager, tenant, family or contractor) and whether it is a home or " +
    "a rental. Call this FIRST whenever a question mentions a property by name, " +
    "or when you need a property id for another tool and were not given one. If " +
    "it returns exactly one property, it is safe to assume the user means that " +
    "one; if it returns several, ask which unless the name makes it obvious.",
  inputSchema: z.object({}),
  execute: async () => {
    const context = await caller();
    if (!context) return NO_SESSION;

    const memberships = await getActiveMemberships(
      context.supabase,
      context.userId,
    );
    return {
      properties: memberships.map((membership) => ({
        id: membership.property.id,
        name: membership.property.name,
        mode: membership.property.mode,
        your_role: membership.role,
        city: membership.property.city,
        state: membership.property.state,
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// get_property_summary
// ---------------------------------------------------------------------------

const getPropertySummary = tool({
  description:
    "A snapshot of one property: how many units, rooms and appliances it has, " +
    "how many maintenance requests are still open, how many tasks are " +
    "outstanding, and what is coming up on its calendar in the next 30 days. " +
    "Call this for open-ended questions like \"how is the duplex doing?\" or " +
    "\"anything I should know about the house?\" — then follow up with the more " +
    "specific tool for whatever the summary flags.",
  inputSchema: z.object({
    propertyId: uuid.describe("The property's id, from list_properties."),
  }),
  execute: async ({ propertyId }) => {
    const context = await caller();
    if (!context) return NO_SESSION;
    const { supabase } = context;

    const memberships = await getActiveMemberships(supabase, context.userId);
    const membership = memberships.find((row) => row.property.id === propertyId);
    if (!membership) {
      return {
        error:
          "No property with that id is visible to this user. Call list_properties first.",
      };
    }

    const from = todayIso();
    const to = addDays(from, 30);

    const [units, rooms, appliances, documents, openRequests, tasks, events] =
      await Promise.all([
        supabase
          .from("units")
          .select("id", { count: "exact", head: true })
          .eq("property_id", propertyId),
        supabase
          .from("rooms")
          .select("id", { count: "exact", head: true })
          .eq("property_id", propertyId),
        supabase
          .from("appliances")
          .select("id", { count: "exact", head: true })
          .eq("property_id", propertyId),
        supabase
          .from("documents")
          .select("id", { count: "exact", head: true })
          .eq("property_id", propertyId),
        countOpenMaintenanceRequests(propertyId),
        listTasks({ propertyId, includeCompleted: false }),
        listCalendarEvents(from, to, { propertyId }),
      ]);

    return {
      property: {
        id: membership.property.id,
        name: membership.property.name,
        mode: membership.property.mode,
        your_role: membership.role,
      },
      counts: {
        units: units.count ?? 0,
        rooms: rooms.count ?? 0,
        appliances: appliances.count ?? 0,
        documents: documents.count ?? 0,
        open_maintenance_requests: openRequests,
        open_tasks: tasks.length,
      },
      upcoming_30_days: events.slice(0, ROW_LIMIT).map((event) => ({
        date: event.date,
        kind: event.kind,
        title: event.title,
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// list_maintenance_requests
// ---------------------------------------------------------------------------

const listMaintenance = tool({
  description:
    "Maintenance requests the user can see, newest first, with status, " +
    "priority, category and the model's earlier triage when one exists. Use it " +
    "for anything about repairs, faults, breakages or 'what is still open'. " +
    "Omit propertyId to sweep every property the user belongs to; pass status " +
    "to narrow to one stage of the workflow.",
  inputSchema: z.object({
    propertyId: uuid
      .nullish()
      .describe("Limit to one property. Omit to search all of them."),
    status: requestStatus
      .nullish()
      .describe(
        "open | assigned | in_progress | completed | cancelled. Omit for all.",
      ),
  }),
  execute: async ({ propertyId, status }) => {
    const context = await caller();
    if (!context) return NO_SESSION;

    const memberships = await getActiveMemberships(
      context.supabase,
      context.userId,
    );
    const propertyIds = propertyId
      ? [propertyId]
      : memberships.map((membership) => membership.property.id);
    const names = new Map(
      memberships.map((membership) => [
        membership.property.id,
        membership.property.name,
      ]),
    );

    const perProperty = await Promise.all(
      propertyIds.map((id) => listMaintenanceRequests(id)),
    );

    const requests = perProperty
      .flat()
      .filter((request) => !status || request.status === status)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, ROW_LIMIT);

    return {
      count: requests.length,
      requests: requests.map((request) => ({
        id: request.id,
        property_id: request.property_id,
        property_name: names.get(request.property_id) ?? null,
        title: request.title,
        description: request.description,
        status: request.status,
        priority: request.priority,
        category: request.category,
        location: request.unit?.name ?? request.room?.name ?? null,
        reported_on: request.created_at,
        thread_id: request.thread_id,
        triage: request.ai_triage,
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// get_lease_details
// ---------------------------------------------------------------------------

const getLeaseDetails = tool({
  description:
    "The full terms of one lease: rent and when it falls due, the term dates, " +
    "deposit, late fee, notice period, the policies on pets/smoking/utilities, " +
    "and who the tenants are. Use it for any question about what a lease says. " +
    "A tenant can only ever see their own unit's lease, so an empty answer here " +
    "means 'not yours to read', not 'does not exist'.",
  inputSchema: z.object({
    leaseId: uuid.describe(
      "The lease's id — from get_property_summary, list_upcoming_events or a document.",
    ),
  }),
  execute: async ({ leaseId }) => {
    const context = await caller();
    if (!context) return NO_SESSION;

    const lease = await getLease(leaseId);
    if (!lease) {
      return { error: "No lease with that id is visible to this user." };
    }

    return {
      lease: {
        id: lease.id,
        property_id: lease.property_id,
        unit: lease.unit?.name ?? null,
        status: lease.status,
        start_date: lease.start_date,
        end_date: lease.end_date,
        rent: money(lease.rent_amount_cents),
        rent_due_day: lease.rent_due_day,
        deposit: money(lease.deposit_cents),
        late_fee: money(lease.late_fee_cents),
        late_fee_grace_days: lease.late_fee_grace_days,
        notice_period_days: lease.notice_period_days,
        policies: parseLeasePolicies(lease.policies),
        tenants: lease.lease_tenants.map((tenant) => ({
          name: tenant.display_name,
          email: tenant.email,
          is_primary: tenant.is_primary,
        })),
      },
    };
  },
});

// ---------------------------------------------------------------------------
// get_expense_report — THE money aggregate, not a second opinion
// ---------------------------------------------------------------------------

const getExpenses = tool({
  description:
    "Income and expenses for one property over a date range: the totals, the " +
    "net, and the breakdown by category. This is the ONLY way to answer a " +
    "question about money — it runs the same aggregate the reports screen and " +
    "the CSV export run, so your answer matches what the user sees. Never add " +
    "up transactions yourself and never estimate: quote the figures this " +
    "returns. Amounts come back in integer cents plus a formatted string; use " +
    "the formatted string when you write the answer.",
  inputSchema: z.object({
    propertyId: uuid.describe("The property's id, from list_properties."),
    from: isoDate.describe("Inclusive start date, YYYY-MM-DD."),
    to: isoDate.describe("Inclusive end date, YYYY-MM-DD."),
  }),
  execute: async ({ propertyId, from, to }) => {
    const context = await caller();
    if (!context) return NO_SESSION;

    const range = resolveReportRange({ from, to });
    const report = await getExpenseReport(propertyId, range);

    // Books are owner|manager only — every policy on `expenses` says so — and
    // a portal member simply reads zero rows. Say which it is, so the model
    // does not report "£0 spent" to a tenant who cannot see the books.
    if (report.summary.count === 0) {
      return {
        range: { from: range.from, to: range.to, label: range.label },
        totals: {
          income: money(0),
          expenses: money(0),
          net: money(0),
          transactions: 0,
        },
        note:
          "No transactions in this range that this user is allowed to see. " +
          "Only owners and managers can read a property's books.",
      };
    }

    return {
      range: { from: range.from, to: range.to, label: range.label },
      totals: {
        income: money(report.summary.income_cents),
        expenses: money(report.summary.expense_cents),
        net: money(report.summary.net_cents),
        transactions: report.summary.count,
      },
      income_by_category: report.summary.income_categories.map((row) => ({
        category: row.category,
        total: money(row.total_cents),
        count: row.count,
      })),
      expenses_by_category: report.summary.expense_categories.map((row) => ({
        category: row.category,
        total: money(row.total_cents),
        count: row.count,
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// list_upcoming_events
// ---------------------------------------------------------------------------

const listUpcomingEvents = tool({
  description:
    "Everything dated in the next N days across every property the user can " +
    "see: rent due, leases ending, warranties expiring, scheduled upkeep and " +
    "tasks. Use it for 'what is coming up', 'anything due this week', 'when " +
    "does the lease end'. Dates are calendar dates in the user's records, not " +
    "guesses.",
  inputSchema: z.object({
    days: z
      .number()
      .int()
      .min(1)
      .max(MAX_EVENT_DAYS)
      .describe("How many days ahead to look, 1–365. 30 is a good default."),
    propertyId: uuid
      .nullish()
      .describe("Limit to one property. Omit for all of them."),
  }),
  execute: async ({ days, propertyId }) => {
    const context = await caller();
    if (!context) return NO_SESSION;

    const from = todayIso();
    const to = addDays(from, days);
    const events = await listCalendarEvents(from, to, { propertyId });

    return {
      window: { from, to },
      count: events.length,
      events: events.slice(0, ROW_LIMIT).map((event) => ({
        date: event.date,
        kind: event.kind,
        title: event.title,
        property_id: event.propertyId,
        property_name: event.propertyName,
        source: event.source,
        source_id: event.sourceId,
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// search_documents
// ---------------------------------------------------------------------------

const searchDocs = tool({
  description:
    "Search the document vault by keyword — matches the title, the text " +
    "extracted from the file, and the AI summary. Use it when the user asks " +
    "what a document says, where a document is, or for a fact that would live " +
    "in one (a warranty's claim number, an insurance policy, a receipt). The " +
    "snippet returned is the only part of the file you have seen: quote from it " +
    "and say so, and do not claim anything the snippet does not support.",
  inputSchema: z.object({
    query: z
      .string()
      .trim()
      .min(2)
      .max(200)
      .describe("Keywords to look for. Two or three words work best."),
    propertyId: uuid
      .nullish()
      .describe("Limit to one property. Omit to search all of them."),
  }),
  execute: async ({ query, propertyId }) => {
    const context = await caller();
    if (!context) return NO_SESSION;

    const documents = await searchDocuments(query, {
      propertyId,
      limit: ROW_LIMIT,
    });

    return {
      query,
      count: documents.length,
      documents: documents.map((document) => ({
        id: document.id,
        property_id: document.property_id,
        title: document.title,
        category: document.category,
        uploaded_on: document.created_at,
        summary: document.ai_summary,
        snippet: snippetAround(document.extracted_text, query),
      })),
    };
  },
});

/**
 * The window of extracted text around the first hit, so the model quotes the
 * relevant paragraph rather than the first page of every PDF. Falls back to the
 * opening of the document when the match was in the title or the summary.
 */
function snippetAround(
  text: string | null,
  query: string,
  radius = 300,
): string | null {
  if (!text) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat === "") return null;

  const at = flat.toLowerCase().indexOf(query.trim().toLowerCase());
  if (at < 0) return flat.slice(0, radius * 2);

  const start = Math.max(0, at - radius);
  const end = Math.min(flat.length, at + query.length + radius);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
}

// ---------------------------------------------------------------------------
// summarize_thread
// ---------------------------------------------------------------------------

const summarizeThread = tool({
  description:
    "Read one conversation the user takes part in — usually the chat attached " +
    "to a maintenance request — and get back who is in it, how it started and " +
    "what has been said most recently. Use it before answering 'what did the " +
    "plumber say' or 'where did we get to on the boiler', and before drafting a " +
    "reply with send_message, so the reply follows the conversation rather than " +
    "restarting it.",
  inputSchema: z.object({
    threadId: uuid.describe(
      "The thread's id — list_maintenance_requests returns one per request.",
    ),
  }),
  execute: async ({ threadId }) => {
    const context = await caller();
    if (!context) return NO_SESSION;

    const detail = await getThreadDetail(threadId);
    if (!detail) {
      return {
        error:
          "No conversation with that id is visible to this user — they may not be a participant.",
      };
    }

    const recent = detail.messages.slice(-12);
    return {
      thread: {
        id: detail.thread.id,
        kind: detail.thread.kind,
        title: detail.thread.title,
        property_name: detail.property_name,
        about_request: detail.request,
        participants: detail.participants.map(
          (person) => person.full_name ?? person.email ?? "Someone",
        ),
        message_count: detail.messages.length,
      },
      recent_messages: recent.map((message) => ({
        at: message.created_at,
        from:
          message.sender?.full_name ?? message.sender?.email ?? "Someone",
        body: message.body,
      })),
    };
  },
});

/**
 * The read half of the assistant's toolset. Names match
 * contracts/ai-schemas.md exactly — they are what the model sees, and what the
 * chat UI keys its tool cards off.
 */
export const readTools = {
  list_properties: listProperties,
  get_property_summary: getPropertySummary,
  list_maintenance_requests: listMaintenance,
  get_lease_details: getLeaseDetails,
  get_expense_report: getExpenses,
  list_upcoming_events: listUpcomingEvents,
  search_documents: searchDocs,
  summarize_thread: summarizeThread,
} as const;

export type ReadToolName = keyof typeof readTools;
