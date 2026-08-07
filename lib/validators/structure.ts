/**
 * Unit + room validators (T031, FR-008). Shared by the structure forms now and
 * the assistant write-tools later (Constitution: validators are shared).
 *
 * Mirrors supabase/migrations/0004_structure.sql exactly: units carry optional
 * bedrooms / bathrooms / sqft / market rent (bathrooms is `numeric(4,1)`, so
 * one decimal place and < 1000); rooms carry a free-text `room_type`.
 */
import { z } from "zod";

import { nonNegativeCents, optionalText, uuid } from "@/lib/validators/common";

const structureName = z
  .string({ error: "Give it a name." })
  .trim()
  .min(1, "Give it a name.")
  .max(120, "Keep the name under 120 characters.");

/** Optional non-negative whole number (bedrooms, square footage). */
const optionalCount = (max: number, message: string) =>
  z
    .number()
    .int(message)
    .min(0, message)
    .max(max, message)
    .nullish()
    .transform((value) => value ?? null);

/** numeric(4,1) >= 0 — half-baths are the point, so one decimal is allowed. */
const optionalBathrooms = z
  .number()
  .min(0, "Bathrooms cannot be negative.")
  .max(999.9, "Bathrooms must be under 1000.")
  .refine(
    (value) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-9,
    "Bathrooms take at most one decimal place (2.5).",
  )
  .nullish()
  .transform((value) => value ?? null);

const optionalRentCents = nonNegativeCents
  .nullish()
  .transform((value) => value ?? null);

export const unitCreate = z.object({
  propertyId: uuid,
  name: structureName,
  bedrooms: optionalCount(50, "Bedrooms must be a whole number from 0 to 50."),
  bathrooms: optionalBathrooms,
  sqft: optionalCount(1_000_000, "Square footage must be a whole number."),
  market_rent_cents: optionalRentCents,
});

/** Updates address a row by id — RLS resolves the property, so it is omitted. */
export const unitUpdate = unitCreate
  .omit({ propertyId: true })
  .partial()
  .extend({ id: uuid });

export const roomCreate = z.object({
  propertyId: uuid,
  name: structureName,
  room_type: optionalText(60),
});

export const roomUpdate = roomCreate
  .omit({ propertyId: true })
  .partial()
  .extend({ id: uuid });

/** Suggestions for the room-type combobox; the column stays free text. */
export const ROOM_TYPE_SUGGESTIONS = [
  "Bedroom",
  "Bathroom",
  "Kitchen",
  "Living room",
  "Dining room",
  "Office",
  "Laundry",
  "Garage",
  "Basement",
  "Attic",
  "Outdoor",
] as const;

export type UnitCreate = z.infer<typeof unitCreate>;
export type UnitUpdate = z.infer<typeof unitUpdate>;
export type RoomCreate = z.infer<typeof roomCreate>;
export type RoomUpdate = z.infer<typeof roomUpdate>;
