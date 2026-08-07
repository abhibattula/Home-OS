import Link from "next/link";
import { Pencil, Trash2, Wrench } from "lucide-react";

import { deleteTask, type TaskAssignee, type TaskWithLinks } from "@/lib/db/tasks";
import { cn } from "@/lib/utils";
import { formatIsoDate, personName } from "@/lib/utils/format";
import { groupTasks } from "@/lib/utils/tasks";
import { isGeneratedTask } from "@/lib/validators/task";
import { RECURRENCE_LABELS } from "@/lib/validators/appliance";
import { ConfirmDeleteDialog } from "@/components/features/shared/ConfirmDeleteDialog";
import { TaskCheckbox } from "@/components/features/tasks/TaskCheckbox";
import {
  TaskDialog,
  type TaskDialogProperty,
} from "@/components/features/tasks/TaskDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * The grouped task list (T061, FR-024).
 *
 * Grouping is `groupTasks` from lib/utils/tasks.ts — pure, clock-passed-in, and
 * tested — so "overdue" means the same thing here as it does in the tests and
 * cannot drift into a timezone bug hidden in a render.
 *
 * A task the daily cron materialized from a maintenance schedule (`source =
 * 'schedule'`) is deliberately not the same object as one somebody typed: it
 * wears a wrench, it says where it came from, and it offers a link to the
 * appliance instead of a pencil, because its title and its recurrence belong to
 * the schedule and editing them here would be a lie the next sweep undoes.
 */
export function TaskList({
  tasks,
  today,
  properties,
  assignees,
  scheduleAppliances,
}: {
  tasks: TaskWithLinks[];
  today: string;
  properties: TaskDialogProperty[];
  assignees: Record<string, TaskAssignee[]>;
  /** `maintenance_schedules.id` → appliance id, for the provenance link. */
  scheduleAppliances: Record<string, string | null>;
}) {
  const groups = groupTasks(tasks, today);

  return (
    <div className="grid gap-6">
      {groups.map((group) => (
        <section key={group.bucket} className="grid gap-2">
          <div className="flex items-baseline gap-2">
            <h2
              className={cn(
                "font-heading text-sm font-semibold tracking-tight",
                group.bucket === "overdue" && "text-destructive",
              )}
            >
              {group.label}
            </h2>
            <span className="text-xs text-muted-foreground tabular-nums">
              {group.tasks.length}
            </span>
            <span className="hidden text-xs text-muted-foreground md:inline">
              {group.hint}
            </span>
          </div>

          <ul className="grid gap-1.5">
            {group.tasks.map((task) => {
              const generated = isGeneratedTask(task.source);
              const applianceId =
                task.source === "schedule" && task.source_id
                  ? scheduleAppliances[task.source_id]
                  : null;
              const done = Boolean(task.completed_at);

              return (
                <li
                  key={task.id}
                  className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded-lg border border-border bg-background px-3 py-2.5"
                >
                  <TaskCheckbox
                    id={task.id}
                    title={task.title}
                    completed={done}
                  />

                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "text-sm font-medium",
                        done && "text-muted-foreground line-through",
                      )}
                    >
                      {task.title}
                    </p>

                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      {task.due_on ? (
                        <span
                          className={cn(
                            !done &&
                              task.due_on < today &&
                              "font-medium text-destructive",
                          )}
                        >
                          {formatIsoDate(task.due_on)}
                        </span>
                      ) : (
                        <span>No date</span>
                      )}
                      {task.property ? <span>· {task.property.name}</span> : null}
                      {task.assignee ? (
                        <span>· {personName(task.assignee)}</span>
                      ) : null}
                      {task.recurrence !== "none" ? (
                        <span>· {RECURRENCE_LABELS[task.recurrence]}</span>
                      ) : null}
                    </p>

                    {task.notes ? (
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                        {task.notes}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {generated ? (
                      <Badge
                        variant="outline"
                        className="border-cedar/30 bg-cedar/5 text-cedar"
                        title="Created for you from a maintenance schedule"
                      >
                        <Wrench data-icon="inline-start" />
                        Upkeep
                      </Badge>
                    ) : null}

                    {generated ? (
                      applianceId && task.property_id ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          render={
                            <Link
                              href={`/properties/${task.property_id}/appliances/${applianceId}`}
                            />
                          }
                        >
                          <Wrench />
                          <span className="sr-only">
                            Open the schedule behind {task.title}
                          </span>
                        </Button>
                      ) : null
                    ) : (
                      <TaskDialog
                        properties={properties}
                        assignees={assignees}
                        task={task}
                        trigger={
                          <Button variant="ghost" size="icon-sm">
                            <Pencil />
                            <span className="sr-only">Edit {task.title}</span>
                          </Button>
                        }
                      />
                    )}

                    <ConfirmDeleteDialog
                      action={deleteTask}
                      fields={{ id: task.id }}
                      title={`Delete “${task.title}”?`}
                      description={
                        generated
                          ? "It will come back the next time the schedule falls due — the schedule itself is unchanged."
                          : "The task is removed for everyone who could see it."
                      }
                      confirmLabel="Delete"
                      trigger={
                        <Button variant="ghost" size="icon-sm">
                          <Trash2 />
                          <span className="sr-only">Delete {task.title}</span>
                        </Button>
                      }
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
