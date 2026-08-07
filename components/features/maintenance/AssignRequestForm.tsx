"use client";
/**
 * Assignment (T054): hand the job to a member of the property or to a
 * contractor from your own directory.
 *
 * One `<select>` for both, because they are one decision — who is doing this —
 * and the value carries its own kind (`member:<id>` / `contractor:<id>`). The
 * server splits it back apart into the two mutually exclusive columns.
 *
 * Nothing here adds the assignee to the conversation: `seat_maintenance_assignee`
 * does that inside the same UPDATE (0007), so a contractor handed a job by any
 * route — this form, the assistant, a script — can always ask the question that
 * saves the visit.
 */
import * as React from "react";
import { UserRoundPlus } from "lucide-react";

import { assignMaintenanceRequest } from "@/lib/db/maintenance";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export interface AssignOption {
  /** "member:<uuid>" or "contractor:<uuid>". */
  value: string;
  label: string;
  hint?: string;
  group: "Members" | "Contractors";
}

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30";

export function AssignRequestForm({
  requestId,
  propertyId,
  options,
  current,
}: {
  requestId: string;
  propertyId: string;
  options: AssignOption[];
  /** The current assignee as an option value, or "" when unassigned. */
  current: string;
}) {
  const [value, setValue] = React.useState(current);
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  const members = options.filter((option) => option.group === "Members");
  const contractors = options.filter((option) => option.group === "Contractors");

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const chosen = value;
    startTransition(async () => {
      const formData = new FormData();
      formData.set("id", requestId);
      formData.set("propertyId", propertyId);
      formData.set("assignee", chosen);
      const result = await assignMaintenanceRequest(formData);
      setSaved(result.ok === true);
      setError(result.ok ? null : (result.error ?? "That could not be saved."));
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:max-w-md">
      <div className="grid gap-2">
        <Label htmlFor="request-assignee">Assign to</Label>
        <select
          id="request-assignee"
          name="assignee"
          value={value}
          onChange={(event) => {
            setValue(event.currentTarget.value);
            setSaved(false);
          }}
          className={selectClass}
        >
          <option value="">Nobody yet</option>
          {members.length > 0 ? (
            <optgroup label="People at this property">
              {members.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                  {option.hint ? ` — ${option.hint}` : ""}
                </option>
              ))}
            </optgroup>
          ) : null}
          {contractors.length > 0 ? (
            <optgroup label="Your contractors">
              {contractors.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                  {option.hint ? ` — ${option.hint}` : ""}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
        <p className="text-xs text-muted-foreground">
          Whoever you pick joins the conversation on this request. Assigning an
          open request marks it assigned.
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={pending || value === current}>
          <UserRoundPlus data-icon="inline-start" />
          {pending ? "Saving…" : "Save assignment"}
        </Button>
        {saved && !error ? (
          <span className="text-xs text-muted-foreground">Saved.</span>
        ) : null}
      </div>
    </form>
  );
}
