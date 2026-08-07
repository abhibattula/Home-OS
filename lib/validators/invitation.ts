/**
 * Invitation validators (T023, FR-003). Shared by the invite form now and
 * the assistant write-tools later.
 *
 * Rules (data-model.md §Validation): email format; role ∈ enum (owner is
 * never invitable — ownership comes from creating the property); tenant
 * invitations require a unit (that unit_id is what pins a tenant's RLS scope
 * once they accept); expiry ≤ 14 days.
 */
import { z } from "zod";

import { uuid } from "@/lib/validators/common";

/** Maximum (and default) invitation lifetime, per data-model.md. */
export const INVITATION_MAX_EXPIRY_DAYS = 14;

/** Roles an owner|manager may invite. Owner is intentionally absent. */
export const invitableRole = z.enum([
  "manager",
  "tenant",
  "family",
  "contractor",
]);
export type InvitableRole = z.infer<typeof invitableRole>;

export const invitationCreate = z
  .object({
    propertyId: uuid,
    email: z.email("Enter a valid email address."),
    role: invitableRole,
    unitId: uuid.nullish().transform((value) => value ?? null),
    expiresInDays: z
      .number()
      .int()
      .min(1)
      .max(
        INVITATION_MAX_EXPIRY_DAYS,
        `Invitations expire within ${INVITATION_MAX_EXPIRY_DAYS} days.`,
      )
      .default(INVITATION_MAX_EXPIRY_DAYS),
  })
  .check((ctx) => {
    if (ctx.value.role === "tenant" && !ctx.value.unitId) {
      ctx.issues.push({
        code: "custom",
        message: "Tenant invitations require a unit.",
        path: ["unitId"],
        input: ctx.value.unitId,
      });
    }
  });

export type InvitationCreate = z.infer<typeof invitationCreate>;

/** RFC 3339 expiry timestamp `days` from now (clamped to the 14-day cap). */
export function invitationExpiryDate(
  days: number = INVITATION_MAX_EXPIRY_DAYS,
  now: Date = new Date(),
): string {
  const clamped = Math.min(Math.max(days, 1), INVITATION_MAX_EXPIRY_DAYS);
  return new Date(now.getTime() + clamped * 86_400_000).toISOString();
}
