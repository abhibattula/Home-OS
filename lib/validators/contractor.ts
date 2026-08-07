/**
 * Contractor validators (T037). The phonebook is personal — `owner_id` is
 * always the caller (RLS: `contractors_*_own`), so it is never a form field.
 */
import { z } from "zod";

import { optionalText, uuid } from "@/lib/validators/common";

export const contractorCreate = z.object({
  name: z
    .string({ error: "Give the contractor a name." })
    .trim()
    .min(1, "Give the contractor a name.")
    .max(120, "Keep the name under 120 characters."),
  trade: optionalText(80),
  phone: optionalText(40),
  email: z
    .email("Enter a valid email address.")
    .nullish()
    .transform((value) => value ?? null),
  notes: optionalText(2000),
});

export const contractorUpdate = contractorCreate.partial().extend({ id: uuid });

export type ContractorCreate = z.infer<typeof contractorCreate>;
export type ContractorUpdate = z.infer<typeof contractorUpdate>;
