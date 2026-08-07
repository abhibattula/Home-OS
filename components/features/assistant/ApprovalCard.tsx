"use client";
/**
 * The approval card (T071) — the only thing standing between a language model
 * and somebody's records.
 *
 * Its whole job is to be unambiguous. It shows the tool that would run, every
 * field that would be written, in the units a person reads (money formatted
 * from cents, a property id resolved to its name), and two buttons. Nothing is
 * summarised away and nothing is hidden behind "show details": a card that
 * paraphrases what will be written is a card you cannot actually consent to.
 *
 * Deny writes nothing, and not because this component is careful — because the
 * SDK never calls the tool's `execute` for a denied approval at all
 * (lib/ai/tools/write.ts). The card just reports the outcome afterwards, so a
 * reloaded conversation still shows that a write was proposed and refused.
 */
import * as React from "react";
import {
  BadgeCheck,
  Ban,
  CircleAlert,
  Loader,
  ShieldQuestion,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { formatIsoDate } from "@/lib/utils/format";
import { formatCents } from "@/lib/utils/money";
import { RECURRENCE_LABELS } from "@/lib/validators/appliance";
import {
  PRIORITY_LABELS,
  REQUEST_CATEGORY_LABELS,
} from "@/lib/validators/maintenance";
import { TXN_KIND_LABELS } from "@/lib/validators/expense";
import { Button } from "@/components/ui/button";

/** What each write tool is called when it is being proposed to a person. */
export const WRITE_TOOL_LABELS: Record<string, string> = {
  create_maintenance_request: "File a maintenance request",
  create_task: "Add a task",
  add_expense: "Record a transaction",
  send_message: "Send a message",
};

export interface NameLookups {
  /** property id → name, so a card never shows a bare uuid. */
  properties: Record<string, string>;
  /** thread id → what that conversation is called. */
  threads: Record<string, string>;
}

export interface ApprovalCardProps {
  toolName: string;
  input: unknown;
  /** SDK part state: approval-requested / approval-responded / output-* . */
  state: string;
  approved?: boolean;
  output?: unknown;
  errorText?: string;
  names: NameLookups;
  pending: boolean;
  onDecision?: (approved: boolean) => void;
}

interface Field {
  label: string;
  value: string;
  /** Long prose gets its own block rather than a right-aligned value. */
  block?: boolean;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * The proposed write, field by field, in the words and units a person reads.
 * Anything the model left empty is simply absent — a row saying "null" is
 * noise, and an approval card must be scannable in three seconds.
 */
function fieldsFor(
  toolName: string,
  input: unknown,
  names: NameLookups,
): Field[] {
  const record = (input ?? {}) as Record<string, unknown>;
  const property = (id: unknown) => {
    const key = text(id);
    if (!key) return null;
    return names.properties[key] ?? key;
  };
  const fields: Field[] = [];
  const push = (label: string, value: string | null, block = false) => {
    if (value) fields.push({ label, value, block });
  };

  switch (toolName) {
    case "create_maintenance_request":
      push("Property", property(record.propertyId));
      push("Title", text(record.title));
      push("Description", text(record.description), true);
      push(
        "Category",
        REQUEST_CATEGORY_LABELS[
          String(record.category) as keyof typeof REQUEST_CATEGORY_LABELS
        ] ?? text(record.category),
      );
      push(
        "Priority",
        PRIORITY_LABELS[String(record.priority) as keyof typeof PRIORITY_LABELS] ??
          text(record.priority),
      );
      break;

    case "create_task":
      push("Task", text(record.title));
      push("Notes", text(record.notes), true);
      push("Property", property(record.property_id) ?? "Personal task");
      push(
        "Due",
        text(record.due_on) ? formatIsoDate(String(record.due_on)) : null,
      );
      push(
        "Repeats",
        record.recurrence && record.recurrence !== "none"
          ? (RECURRENCE_LABELS[
              String(record.recurrence) as keyof typeof RECURRENCE_LABELS
            ] ?? String(record.recurrence))
          : null,
      );
      break;

    case "add_expense":
      push("Property", property(record.propertyId));
      push(
        "Direction",
        TXN_KIND_LABELS[String(record.kind) as keyof typeof TXN_KIND_LABELS] ??
          "Expense",
      );
      push("Category", text(record.category));
      push(
        "Amount",
        typeof record.amount_cents === "number"
          ? formatCents(record.amount_cents)
          : null,
      );
      push(
        "Date",
        text(record.incurred_on)
          ? formatIsoDate(String(record.incurred_on))
          : null,
      );
      push("Vendor", text(record.vendor));
      push("Note", text(record.description), true);
      break;

    case "send_message": {
      const threadId = text(record.thread_id);
      push(
        "Conversation",
        threadId ? (names.threads[threadId] ?? "A conversation you are in") : null,
      );
      push("Message", text(record.body), true);
      break;
    }

    default:
      // A tool this card has not been taught about still gets shown in full
      // rather than approved blind.
      for (const [key, value] of Object.entries(record)) {
        push(key, text(value) ?? (value == null ? null : JSON.stringify(value)));
      }
  }

  return fields;
}

export function ApprovalCard({
  toolName,
  input,
  state,
  approved,
  output,
  errorText,
  names,
  pending,
  onDecision,
}: ApprovalCardProps) {
  const fields = fieldsFor(toolName, input, names);
  const title = WRITE_TOOL_LABELS[toolName] ?? toolName;

  const waiting = state === "approval-requested";
  const deciding = state === "approval-responded";
  const denied = state === "output-denied" || approved === false;
  const failed =
    state === "output-error" ||
    (output != null &&
      typeof output === "object" &&
      (output as { ok?: boolean }).ok === false);
  const done = state === "output-available" && !failed;

  const outcome = failed
    ? {
        icon: CircleAlert,
        tone: "text-destructive",
        label:
          errorText ??
          (output as { error?: string } | null)?.error ??
          "That did not go through.",
      }
    : done
      ? {
          icon: BadgeCheck,
          tone: "text-cedar",
          label:
            (output as { message?: string } | null)?.message ?? "Done.",
        }
      : denied
        ? {
            icon: Ban,
            tone: "text-muted-foreground",
            label: "Declined — nothing was written.",
          }
        : null;

  return (
    <div
      className={cn(
        "rounded-xl border bg-card p-3 ring-1 ring-foreground/5",
        waiting ? "border-brass/60 bg-brass/5" : "border-border",
      )}
    >
      <div className="flex items-start gap-2">
        <ShieldQuestion
          className={cn(
            "mt-0.5 size-4 shrink-0",
            waiting ? "text-brass" : "text-muted-foreground",
          )}
        />
        <div className="grid gap-0.5">
          <p className="text-sm font-medium">{title}</p>
          <p className="text-xs text-muted-foreground">
            {waiting
              ? "Nothing is written until you approve this."
              : "Proposed by the assistant."}
          </p>
        </div>
      </div>

      <dl className="mt-3 grid gap-1.5 text-sm">
        {fields.map((field) => (
          <div
            key={field.label}
            className={cn(
              field.block
                ? "grid gap-0.5"
                : "flex items-baseline justify-between gap-4",
            )}
          >
            <dt className="text-xs text-muted-foreground">{field.label}</dt>
            <dd
              className={cn(
                field.block
                  ? "whitespace-pre-line"
                  : "text-right font-medium tabular-nums",
              )}
            >
              {field.value}
            </dd>
          </div>
        ))}
      </dl>

      {waiting ? (
        <div className="mt-3 flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={pending}
            onClick={() => onDecision?.(true)}
          >
            Approve
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => onDecision?.(false)}
          >
            Deny
          </Button>
        </div>
      ) : null}

      {deciding ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader className="size-3 animate-spin" />
          Applying your decision…
        </p>
      ) : null}

      {outcome ? (
        <p
          className={cn(
            "mt-3 flex items-center gap-1.5 text-xs font-medium",
            outcome.tone,
          )}
        >
          <outcome.icon className="size-3.5" />
          {outcome.label}
        </p>
      ) : null}
    </div>
  );
}
