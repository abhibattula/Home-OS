"use client";
/**
 * The owner's verdict on the triage (T054, Constitution P3).
 *
 * The model's `category` and `urgency` were copied onto the request as
 * defaults the moment it was read; this is where a person confirms them or
 * says otherwise. Two selects and one button: accepting is a click, overriding
 * is a click and a choice, and either way the value the rest of the app reads
 * is the one a human left behind.
 *
 * The triage payload itself is never rewritten — it stays as the record of
 * what the model actually said, including where it was wrong.
 */
import * as React from "react";
import { Check } from "lucide-react";

import { classifyMaintenanceRequest } from "@/lib/db/maintenance";
import { Constants, type Enums } from "@/lib/db";
import {
  PRIORITY_LABELS,
  REQUEST_CATEGORY_LABELS,
} from "@/lib/validators/maintenance";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30";

export function TriageDecision({
  requestId,
  propertyId,
  category,
  priority,
  suggestedCategory,
  suggestedPriority,
}: {
  requestId: string;
  propertyId: string;
  category: Enums<"request_category">;
  priority: Enums<"priority">;
  /** What the model proposed, when this request carries a triage. */
  suggestedCategory?: Enums<"request_category">;
  suggestedPriority?: Enums<"priority">;
}) {
  const [chosenCategory, setChosenCategory] = React.useState(category);
  const [chosenPriority, setChosenPriority] = React.useState(priority);
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  const suggestionStands =
    suggestedCategory !== undefined &&
    suggestedPriority !== undefined &&
    (suggestedCategory !== category || suggestedPriority !== priority);

  function save(
    nextCategory: Enums<"request_category">,
    nextPriority: Enums<"priority">,
  ) {
    startTransition(async () => {
      const formData = new FormData();
      formData.set("id", requestId);
      formData.set("propertyId", propertyId);
      formData.set("category", nextCategory);
      formData.set("priority", nextPriority);
      const result = await classifyMaintenanceRequest(formData);
      setSaved(result.ok === true);
      setError(result.ok ? null : (result.error ?? "That could not be saved."));
    });
  }

  const dirty = chosenCategory !== category || chosenPriority !== priority;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save(chosenCategory, chosenPriority);
      }}
      className="grid gap-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="triage-category">Kind of problem</Label>
          <select
            id="triage-category"
            value={chosenCategory}
            onChange={(event) => {
              setChosenCategory(
                event.currentTarget.value as Enums<"request_category">,
              );
              setSaved(false);
            }}
            className={selectClass}
          >
            {Constants.public.Enums.request_category.map((value) => (
              <option key={value} value={value}>
                {REQUEST_CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="triage-priority">Priority</Label>
          <select
            id="triage-priority"
            value={chosenPriority}
            onChange={(event) => {
              setChosenPriority(event.currentTarget.value as Enums<"priority">);
              setSaved(false);
            }}
            className={selectClass}
          >
            {Constants.public.Enums.priority.map((value) => (
              <option key={value} value={value}>
                {PRIORITY_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending || !dirty}>
          <Check data-icon="inline-start" />
          {pending ? "Saving…" : dirty ? "Save override" : "Accepted"}
        </Button>
        {suggestionStands ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => {
              setChosenCategory(suggestedCategory);
              setChosenPriority(suggestedPriority);
              save(suggestedCategory, suggestedPriority);
            }}
          >
            Use what HomeOS suggested
          </Button>
        ) : null}
        {saved && !error ? (
          <span className="text-xs text-muted-foreground">Saved.</span>
        ) : null}
      </div>
    </form>
  );
}
