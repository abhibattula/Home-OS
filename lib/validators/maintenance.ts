/**
 * Maintenance request validators (T053, FR-014/FR-015). Shared by the two
 * submission forms, the server actions behind them, the triage route's write
 * back, and the assistant's `create_maintenance_request` write tool later
 * (Constitution: validators are shared, never duplicated).
 *
 * Mirrors supabase/migrations/0007_maintenance_chat.sql: a fresh request is
 * always `open`, unassigned and un-triaged — those columns belong to the owner
 * and to the model, and the INSERT policy refuses a row that arrives with them
 * already filled in. `priority` and `category` are the two the reporter may
 * suggest, because the triage result overwrites them with its own defaults
 * moments later and the owner overrides both.
 *
 * `photos` are storage keys, not files: the browser puts each image in the
 * private `property-files` bucket first (lib/utils/upload.ts, folder
 * `maintenance`) and only the resulting path travels to the server.
 */
import { z } from "zod";

import type { Enums } from "@/lib/db";
import {
  optionalText,
  optionalUuid,
  priority,
  requestCategory,
  requestStatus,
  uuid,
} from "@/lib/validators/common";
import type { Priority, RequestCategory, RequestStatus } from "@/lib/validators/common";

/** How many photos one request may carry (the DB check allows 10). */
export const MAINTENANCE_PHOTO_LIMIT = 6;

/** Storage folder under the property prefix: {propertyId}/maintenance/... */
export const MAINTENANCE_PHOTO_FOLDER = "maintenance";

/** `accept` for the photo input — images only; PDFs belong in the vault. */
export const MAINTENANCE_PHOTO_ACCEPT = "image/*";

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  open: "Open",
  assigned: "Assigned",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const REQUEST_CATEGORY_LABELS: Record<RequestCategory, string> = {
  plumbing: "Plumbing",
  electrical: "Electrical",
  hvac: "Heating & cooling",
  appliance: "Appliance",
  structural: "Structural",
  pest: "Pest",
  landscaping: "Landscaping",
  safety: "Safety",
  other: "Other",
};

/** Urgent first — the order every list and badge row sorts by. */
export const PRIORITY_RANK: Record<Priority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

/**
 * The state machine from 0007_maintenance_chat.sql, restated so the status
 * stepper (T054) can grey out what the database would refuse rather than
 * offering it and catching the error. The database remains the authority —
 * this is the UI's copy of its rules, and the two must change together.
 */
export const REQUEST_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  open: ["assigned", "cancelled"],
  assigned: ["in_progress", "open", "cancelled"],
  in_progress: ["completed", "assigned", "cancelled"],
  completed: ["in_progress"],
  cancelled: ["open"],
};

export function canTransitionRequest(
  from: RequestStatus,
  to: RequestStatus,
): boolean {
  return from === to || REQUEST_TRANSITIONS[from].includes(to);
}

/**
 * What an assigned contractor may do without an owner: walk their own job
 * forward, one step at a time. Mirrors carve-out 2 of
 * guard_request_workflow_columns().
 */
export function canAssigneeAdvance(
  from: RequestStatus,
  to: RequestStatus,
): boolean {
  return (
    (from === "assigned" && to === "in_progress") ||
    (from === "in_progress" && to === "completed")
  );
}

/**
 * The sentence to show when a chosen photo cannot be uploaded, or null when it
 * can. Size is not checked here: images are re-encoded to ≤1600px WebP before
 * they leave the browser, and the result is checked afterwards by
 * uploadPropertyFile.
 */
export function maintenancePhotoProblem(file: {
  type: string;
  size: number;
}): string | null {
  if (file.size === 0) return "That file is empty.";
  if (!file.type.startsWith("image/")) {
    return "Photos only — attach a JPEG, PNG or HEIC image.";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/** A storage key inside the property-files bucket. */
const photoPath = z
  .string()
  .trim()
  .min(1, "That photo did not finish uploading.")
  .max(500);

const requestFields = z.object({
  title: z
    .string({ error: "Give the request a short title." })
    .trim()
    .min(3, "Give the request a short title.")
    .max(160, "Keep the title under 160 characters."),
  description: z
    .string({ error: "Describe what is happening." })
    .trim()
    .min(5, "Describe what is happening — even one line helps.")
    .max(4000, "Keep the description under 4000 characters."),
  unit_id: optionalUuid,
  room_id: optionalUuid,
  category: requestCategory.default("other"),
  priority: priority.default("medium"),
  photos: z
    .array(photoPath)
    .max(
      MAINTENANCE_PHOTO_LIMIT,
      `Attach up to ${MAINTENANCE_PHOTO_LIMIT} photos.`,
    )
    .default([]),
});

/** A request is somewhere: a unit or a room, never both. */
function locationProblems(value: {
  unit_id?: string | null;
  room_id?: string | null;
}): Array<{ message: string; path: string[] }> {
  if (value.unit_id && value.room_id) {
    return [
      {
        message: "Pick either a unit or a room, not both.",
        path: ["room_id"],
      },
    ];
  }
  return [];
}

export const maintenanceRequestCreate = requestFields
  .extend({ propertyId: uuid })
  .check((ctx) => {
    for (const problem of locationProblems(ctx.value)) {
      ctx.issues.push({
        code: "custom",
        message: problem.message,
        path: problem.path,
        input: ctx.value,
      });
    }
  });

/**
 * The same request as the dialog files, minus `photos` — the assistant's write
 * tool (T069, lib/ai/tools/write.ts).
 *
 * A photo key is produced by the browser uploading a file to the bucket before
 * the form is submitted; the model has no file and must not be able to name a
 * storage path. Every other field, and the unit-or-room rule, is identical —
 * and the write itself re-parses the complete `maintenanceRequestCreate`, so
 * this schema narrows what the model may propose without loosening what the
 * database accepts.
 *
 * The check is repeated rather than shared because Zod 4 refuses `.omit()` on a
 * schema that already carries refinements; the rule itself still lives once, in
 * `locationProblems`. Same shape as taskCreate/taskUpdate in task.ts.
 */
export const maintenanceRequestFromAssistant = requestFields
  .omit({ photos: true })
  .extend({ propertyId: uuid })
  .check((ctx) => {
    for (const problem of locationProblems(ctx.value)) {
      ctx.issues.push({
        code: "custom",
        message: problem.message,
        path: problem.path,
        input: ctx.value,
      });
    }
  });

/**
 * The owner-side edit (T054). `status` and the assignment columns are here
 * because owner|manager may set them; the database refuses the same fields
 * from anyone else, so this schema is permission-blind by design.
 */
export const maintenanceRequestUpdate = requestFields
  .partial()
  .extend({
    id: uuid,
    status: requestStatus.optional(),
    assigned_member_id: optionalUuid,
    assigned_contractor_id: optionalUuid,
    notes: optionalText(2000).optional(),
  })
  .check((ctx) => {
    for (const problem of locationProblems(ctx.value)) {
      ctx.issues.push({
        code: "custom",
        message: problem.message,
        path: problem.path,
        input: ctx.value,
      });
    }
  });

export type MaintenanceRequestCreate = z.infer<typeof maintenanceRequestCreate>;
export type MaintenanceRequestUpdate = z.infer<typeof maintenanceRequestUpdate>;
export type MaintenanceRequestFromAssistant = z.infer<
  typeof maintenanceRequestFromAssistant
>;

/**
 * The body of POST /api/ai/triage (contracts/api-routes.md). Just the id: the
 * description and the photos are read server-side from the row through the
 * caller's own RLS client, so nothing a client sends can widen what the model
 * gets to see.
 */
export const triageRequestBody = z.object({
  requestId: uuid,
});

export type TriageRequestBody = z.infer<typeof triageRequestBody>;

/** Priority a fresh request gets when nobody chose one. */
export const DEFAULT_PRIORITY: Enums<"priority"> = "medium";
