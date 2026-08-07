"use client";
/**
 * Status stepper (T054) — where the work has got to, and the steps it can take
 * from here.
 *
 * The rail shows the happy path (open → assigned → in progress → completed)
 * so the state is legible at a glance; the buttons underneath come from
 * REQUEST_TRANSITIONS, the UI's copy of the state machine in
 * 0007_maintenance_chat.sql. Offering only legal steps is a courtesy, not the
 * guard: the database refuses an illegal one with SQLSTATE 23514 whatever this
 * component thinks, and that refusal is what the error line shows.
 *
 * An assigned contractor sees a narrower set — their own job, forward only —
 * which is carve-out 2 of guard_request_workflow_columns() spelled in buttons.
 */
import * as React from "react";
import { Check } from "lucide-react";

import { updateRequestStatus } from "@/lib/db/maintenance";
import type { Enums } from "@/lib/db";
import { cn } from "@/lib/utils";
import {
  canAssigneeAdvance,
  REQUEST_STATUS_LABELS,
  REQUEST_TRANSITIONS,
} from "@/lib/validators/maintenance";
import { Button } from "@/components/ui/button";

type RequestStatus = Enums<"request_status">;

/** The happy path, in order. `cancelled` is a side door, not a step. */
const RAIL: RequestStatus[] = ["open", "assigned", "in_progress", "completed"];

const ACTION_LABELS: Record<RequestStatus, string> = {
  open: "Reopen",
  assigned: "Mark assigned",
  in_progress: "Start work",
  completed: "Mark complete",
  cancelled: "Cancel request",
};

export function RequestStatusActions({
  requestId,
  propertyId,
  status,
  canManage,
  canAdvance = false,
}: {
  requestId: string;
  propertyId: string;
  status: RequestStatus;
  /** Owner|manager: every legal transition. */
  canManage: boolean;
  /** The assigned member or linked contractor: forward one step only. */
  canAdvance?: boolean;
}) {
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const [moving, setMoving] = React.useState<RequestStatus | null>(null);

  const targets = canManage
    ? REQUEST_TRANSITIONS[status]
    : canAdvance
      ? REQUEST_TRANSITIONS[status].filter((target) =>
          canAssigneeAdvance(status, target),
        )
      : [];

  function move(target: RequestStatus) {
    setMoving(target);
    startTransition(async () => {
      const formData = new FormData();
      formData.set("id", requestId);
      formData.set("propertyId", propertyId);
      formData.set("status", target);
      const result = await updateRequestStatus(formData);
      setMoving(null);
      setError(result.ok ? null : (result.error ?? "That step was refused."));
    });
  }

  const railIndex = RAIL.indexOf(status);
  const cancelled = status === "cancelled";

  return (
    <div className="grid gap-4">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-2">
        {RAIL.map((step, index) => {
          const done = !cancelled && railIndex > index;
          const current = step === status;
          return (
            <li key={step} className="flex items-center gap-1">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-4xl border px-2.5 py-1 text-xs font-medium",
                  current
                    ? "border-cedar/40 bg-cedar/10 text-cedar"
                    : done
                      ? "border-transparent bg-muted text-foreground"
                      : "border-dashed border-border text-muted-foreground",
                )}
                aria-current={current ? "step" : undefined}
              >
                {done ? <Check className="size-3" /> : null}
                {REQUEST_STATUS_LABELS[step]}
              </span>
              {index < RAIL.length - 1 ? (
                <span aria-hidden="true" className="w-4 border-t border-border" />
              ) : null}
            </li>
          );
        })}
        {cancelled ? (
          <li className="ml-1 text-xs font-medium text-muted-foreground">
            · Cancelled
          </li>
        ) : null}
      </ol>

      {targets.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {canManage || canAdvance
            ? "Nothing left to move here."
            : "Only the owner or manager can move this request along."}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {targets.map((target) => (
            <Button
              key={target}
              type="button"
              size="sm"
              variant={
                target === "cancelled"
                  ? "ghost"
                  : target === "completed" || target === "in_progress"
                    ? "default"
                    : "outline"
              }
              disabled={pending}
              onClick={() => move(target)}
            >
              {pending && moving === target ? "Saving…" : ACTION_LABELS[target]}
            </Button>
          ))}
        </div>
      )}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
