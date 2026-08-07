/**
 * Property validators (T020, FR-002). Shared by the property forms now and
 * the assistant write-tools later (Constitution: validators are shared).
 */
import { z } from "zod";

import { optionalText, propertyMode, uuid } from "@/lib/validators/common";

export const propertyCreate = z.object({
  name: z
    .string({ error: "Give the property a name." })
    .trim()
    .min(1, "Give the property a name.")
    .max(120, "Keep the name under 120 characters."),
  mode: propertyMode,
  address_line1: optionalText(160),
  address_line2: optionalText(160),
  city: optionalText(80),
  state: optionalText(80),
  postal_code: optionalText(20),
});

export const propertyUpdate = propertyCreate.partial().extend({
  id: uuid,
});

export type PropertyCreate = z.infer<typeof propertyCreate>;
export type PropertyUpdate = z.infer<typeof propertyUpdate>;
