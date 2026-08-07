/**
 * Task validators (T061, FR-024). Shared by the task dialogs now and by the
 * assistant's "add a task" tool later (Constitution: validators are shared).
 *
 * Mirrors `public.tasks` in 0005_assets_docs_money.sql:
 *   * `property_id` is nullable — a task with no property is personal, and its
 *     creator owns it outright (RLS);
 *   * `source` records what materialized a task, and the app only ever writes
 *     `manual`; the daily cron writes `schedule` (T059) and the UI must not be
 *     able to forge that provenance, so it is not a field on these schemas;
 *   * `recurrence` is on the task itself, so a one-off chore can repeat without
 *     needing a maintenance schedule and an appliance to hang off.
 *
 * The one app-side rule (data-model.md §Validation rules): a repeating task has
 * to say when it is next due, because a recurrence with no date is a rule
 * nothing can ever act on.
 */
import { z } from "zod";

import {
  optionalIsoDate,
  optionalText,
  optionalUuid,
  recurrence,
  uuid,
} from "@/lib/validators/common";

/** What `tasks.source` may say, and what each provenance means on screen. */
export const TASK_SOURCE_LABELS: Record<string, string> = {
  manual: "Added by hand",
  schedule: "From a maintenance schedule",
  lease: "From a lease",
  warranty: "From a warranty",
  system: "Created by HomeOS",
};

/**
 * A task the daily cron materialized rather than a person typing it. These are
 * shown differently and edited differently — the recurrence lives on the
 * schedule, so changing it here would be a lie.
 */
export function isGeneratedTask(source: string): boolean {
  return source !== "manual";
}

const taskFields = z.object({
  title: z
    .string({ error: "Give the task a title." })
    .trim()
    .min(1, "Give the task a title.")
    .max(200, "Keep the title under 200 characters."),
  notes: optionalText(2000),
  /** Null means a personal task — see the RLS note above. */
  property_id: optionalUuid,
  /** Must be an active member of the task's property (the policy decides). */
  assigned_to: optionalUuid,
  due_on: optionalIsoDate,
  recurrence: recurrence.default("none"),
});

function taskShapeProblems(value: {
  recurrence?: string;
  due_on?: string | null;
  property_id?: string | null;
  assigned_to?: string | null;
}): Array<{ message: string; path: string[] }> {
  const problems: Array<{ message: string; path: string[] }> = [];

  if (value.recurrence && value.recurrence !== "none" && !value.due_on) {
    problems.push({
      message: "A repeating task needs a date to repeat from.",
      path: ["due_on"],
    });
  }

  // A personal task has no roster to pick an assignee from, and the RLS policy
  // would refuse the row anyway — say so in words rather than as a 42501.
  if (!value.property_id && value.assigned_to) {
    problems.push({
      message: "Choose a property before assigning the task to someone.",
      path: ["assigned_to"],
    });
  }

  return problems;
}

export const taskCreate = taskFields.check((ctx) => {
  for (const problem of taskShapeProblems(ctx.value)) {
    ctx.issues.push({
      code: "custom",
      message: problem.message,
      path: problem.path,
      input: ctx.value,
    });
  }
});

/** Updates address a row by id — RLS resolves the property, so it is implied. */
export const taskUpdate = taskFields
  .partial()
  .extend({ id: uuid })
  .check((ctx) => {
    for (const problem of taskShapeProblems(ctx.value)) {
      ctx.issues.push({
        code: "custom",
        message: problem.message,
        path: problem.path,
        input: ctx.value,
      });
    }
  });

/** Marking a task done or not done — the one edit an assignee is allowed. */
export const taskToggle = z.object({
  id: uuid,
  completed: z.boolean(),
});

export type TaskCreate = z.infer<typeof taskCreate>;
export type TaskUpdate = z.infer<typeof taskUpdate>;
