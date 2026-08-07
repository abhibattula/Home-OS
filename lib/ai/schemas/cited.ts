/**
 * The `Cited<T>` wrapper (T042) — contracts/ai-schemas.md §Shared wrapper.
 *
 * Every extracted field carries three things, never just a value (FR-011):
 * what the model read, how sure it is, and the page-anchored quote that backs
 * it. The review UI renders all three, so an owner accepts a number because
 * they can see the sentence it came from — not because a model asserted it.
 *
 * Pass 1 produces this structure via structured output. Pass 2 re-reads the
 * document with citations enabled and may correct a value or downgrade its
 * confidence when the quote does not actually support it. (Structured output
 * and citations are mutually exclusive in one API request — hence two passes.)
 */
import { z } from "zod";

/** How much the model trusts the value it read. */
export const confidence = z.enum(["high", "medium", "low"]);

/** A page-anchored verbatim quote from the source PDF. */
export const citation = z.object({
  page: z.number().int().min(1),
  quote: z.string(),
});

/** Wrap a field type in value + confidence + citation. */
export const Cited = <T extends z.ZodType>(v: T) =>
  z.object({
    value: v.nullable(),
    confidence,
    citation: citation.nullable(),
  });

export type Confidence = z.infer<typeof confidence>;
export type Citation = z.infer<typeof citation>;
export type CitedValue<T> = {
  value: T | null;
  confidence: Confidence;
  citation: Citation | null;
};
