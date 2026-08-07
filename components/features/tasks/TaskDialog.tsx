"use client";
/**
 * Add / edit a task (T061, FR-024).
 *
 * One dialog for both, following the established shape: `useDialogAction`
 * drives the submit through a transition and closes on success, because the
 * React Compiler rightly rejects the useEffect-to-close pattern
 * (react-hooks/set-state-in-effect).
 *
 * The property select is the only piece of real state. It does two things:
 * leaving it on "Just me" makes the task personal (`property_id` null, owned
 * outright by its creator under RLS), and choosing a property swaps the
 * assignee list to that property's roster — because assigning somebody who is
 * not a member is a row the policy would refuse.
 *
 * A generated task (`source !== 'manual'`) is not editable here: its title and
 * recurrence belong to the maintenance schedule that produced it, so the page
 * offers "open the appliance" instead of a pencil.
 */
import * as React from "react";
import { Plus } from "lucide-react";

import { createTask, updateTask, type TaskAssignee, type TaskWithLinks } from "@/lib/db/tasks";
import { Constants } from "@/lib/db";
import { RECURRENCE_LABELS } from "@/lib/validators/appliance";
import { useDialogAction } from "@/components/features/shared/use-dialog-action";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30";

export interface TaskDialogProperty {
  id: string;
  name: string;
}

export function TaskDialog({
  properties,
  assignees,
  task,
  defaultPropertyId = "",
  trigger,
}: {
  /** Properties the caller may create tasks on (owner|manager). */
  properties: TaskDialogProperty[];
  /** propertyId → its roster, loaded once by the page. */
  assignees: Record<string, TaskAssignee[]>;
  task?: TaskWithLinks;
  defaultPropertyId?: string;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const editing = Boolean(task);
  const [open, setOpen] = React.useState(false);
  const [propertyId, setPropertyId] = React.useState<string>(
    task?.property_id ?? defaultPropertyId,
  );
  const [repeats, setRepeats] = React.useState<string>(
    task?.recurrence ?? "none",
  );
  const { onSubmit, pending, error } = useDialogAction(
    editing ? updateTask : createTask,
    () => setOpen(false),
  );

  const roster = propertyId ? (assignees[propertyId] ?? []) : [];
  const scope = task?.id ?? "new";
  const fieldId = (name: string) => `task-${scope}-${name}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button>
              <Plus data-icon="inline-start" />
              New task
            </Button>
          )
        }
      />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit task" : "New task"}</DialogTitle>
          <DialogDescription>
            {properties.length === 0
              ? "A task with no property is yours alone — nobody else can see it."
              : "Leave the property on “Just me” for something personal; nobody else can see those."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="grid gap-4">
          {task ? <input type="hidden" name="id" value={task.id} /> : null}

          <div className="grid gap-2">
            <Label htmlFor={fieldId("title")}>Title</Label>
            <Input
              id={fieldId("title")}
              name="title"
              defaultValue={task?.title ?? ""}
              placeholder="Replace the smoke alarm batteries"
              maxLength={200}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor={fieldId("property_id")}>Property</Label>
              <select
                id={fieldId("property_id")}
                name="property_id"
                value={propertyId}
                onChange={(event) => setPropertyId(event.currentTarget.value)}
                className={selectClass}
              >
                <option value="">Just me</option>
                {properties.map((property) => (
                  <option key={property.id} value={property.id}>
                    {property.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId("due_on")}>Due</Label>
              <Input
                id={fieldId("due_on")}
                name="due_on"
                type="date"
                defaultValue={task?.due_on ?? ""}
              />
            </div>
          </div>

          {roster.length > 0 ? (
            <div className="grid gap-2">
              <Label htmlFor={fieldId("assigned_to")}>Assign to</Label>
              <select
                id={fieldId("assigned_to")}
                name="assigned_to"
                defaultValue={task?.assigned_to ?? ""}
                className={selectClass}
              >
                <option value="">Nobody in particular</option>
                {roster.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor={fieldId("recurrence")}>Repeats</Label>
              <select
                id={fieldId("recurrence")}
                name="recurrence"
                value={repeats}
                onChange={(event) => setRepeats(event.currentTarget.value)}
                className={selectClass}
              >
                {Constants.public.Enums.recurrence.map((value) => (
                  <option key={value} value={value}>
                    {value === "none"
                      ? "Does not repeat"
                      : RECURRENCE_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
            {repeats === "none" ? null : (
              <p className="self-end pb-1.5 text-xs text-muted-foreground">
                Ticking it off writes the next one.
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("notes")}>Notes</Label>
            <textarea
              id={fieldId("notes")}
              name="notes"
              rows={2}
              maxLength={2000}
              defaultValue={task?.notes ?? ""}
              placeholder="Ladder is in the garage."
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
            />
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Saving…" : editing ? "Save changes" : "Add task"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
