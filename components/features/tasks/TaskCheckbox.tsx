"use client";
/**
 * The tick box (T061) — the one control on a task row that has to feel instant.
 *
 * Driven through a transition rather than a plain `<form action>` so a refusal
 * has somewhere to go: an assignee may stamp `completed_at` but not edit the
 * task (`guard_task_assignee_update`, 0005), and a member with neither claim
 * gets nothing back from the UPDATE at all. Both come back here as a sentence
 * beside the row instead of a silent no-op.
 *
 * It is a `<button role="checkbox">` rather than an `<input>`: the label is the
 * task's own title, which is already on the row, and a real checkbox would need
 * either a duplicate label or an unlabelled control.
 */
import * as React from "react";
import { Check } from "lucide-react";

import { toggleTaskComplete } from "@/lib/db/tasks";
import { cn } from "@/lib/utils";

export function TaskCheckbox({
  id,
  title,
  completed,
}: {
  id: string;
  title: string;
  completed: boolean;
}) {
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  function onToggle() {
    startTransition(async () => {
      const formData = new FormData();
      formData.set("id", id);
      if (completed) formData.set("completed", "1");
      const result = await toggleTaskComplete(formData);
      setError(result.ok ? null : (result.error ?? "That did not work."));
    });
  }

  return (
    <>
      <button
        type="button"
        role="checkbox"
        aria-checked={completed}
        aria-label={completed ? `Reopen ${title}` : `Complete ${title}`}
        onClick={onToggle}
        disabled={pending}
        className={cn(
          "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50",
          completed
            ? "border-cedar bg-cedar text-plaster"
            : "border-input hover:border-cedar",
        )}
      >
        {completed ? <Check className="size-3" /> : null}
      </button>
      {/*
        `basis-full order-last` drops the message onto its own line at the
        bottom of the row (which is `flex flex-wrap`), rather than wedging it
        between the tick box and the title.
      */}
      {error ? (
        <span
          role="alert"
          className="order-last basis-full text-xs text-destructive"
        >
          {error}
        </span>
      ) : null}
    </>
  );
}
