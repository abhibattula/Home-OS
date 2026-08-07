"use client";
/**
 * Create / edit a maintenance schedule (T033, FR-011).
 *
 * A schedule is a standing intention — "replace the furnace filter every
 * quarter". The daily cron (M5) turns `next_due_on` into a real task and
 * steps the date forward; until then this is the record of what should happen
 * and when it is next owed.
 */
import * as React from "react";
import { Plus } from "lucide-react";

import {
  createMaintenanceSchedule,
  updateMaintenanceSchedule,
} from "@/lib/db/appliances";
import { Constants, type Tables } from "@/lib/db";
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

export function ScheduleDialog({
  propertyId,
  applianceId,
  schedule,
  trigger,
}: {
  propertyId: string;
  applianceId?: string;
  schedule?: Tables<"maintenance_schedules">;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const editing = Boolean(schedule);
  const [open, setOpen] = React.useState(false);
  const { onSubmit, pending, error } = useDialogAction(
    editing ? updateMaintenanceSchedule : createMaintenanceSchedule,
    () => setOpen(false),
  );

  const fieldId = (name: string) => `schedule-${schedule?.id ?? "new"}-${name}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button variant="outline" size="sm">
              <Plus data-icon="inline-start" />
              Add upkeep job
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit upkeep job" : "New upkeep job"}</DialogTitle>
          <DialogDescription>
            Recurring upkeep becomes a task on its due date, then rolls
            forward.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="propertyId" value={propertyId} />
          {schedule ? (
            <input type="hidden" name="id" value={schedule.id} />
          ) : null}
          <input
            type="hidden"
            name="appliance_id"
            value={applianceId ?? schedule?.appliance_id ?? ""}
          />

          <div className="grid gap-2">
            <Label htmlFor={fieldId("title")}>Job</Label>
            <Input
              id={fieldId("title")}
              name="title"
              defaultValue={schedule?.title ?? ""}
              placeholder="Replace furnace filter"
              maxLength={160}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor={fieldId("recurrence")}>Repeats</Label>
              <select
                id={fieldId("recurrence")}
                name="recurrence"
                defaultValue={schedule?.recurrence ?? "monthly"}
                className={selectClass}
              >
                {Constants.public.Enums.recurrence.map((value) => (
                  <option key={value} value={value}>
                    {RECURRENCE_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId("next_due_on")}>Next due</Label>
              <Input
                id={fieldId("next_due_on")}
                name="next_due_on"
                type="date"
                defaultValue={schedule?.next_due_on ?? ""}
                required
              />
            </div>
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Saving…" : editing ? "Save changes" : "Add job"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
