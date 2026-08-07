/**
 * Extraction prompts (T043) — the four things the async worker says to the
 * model: lease pass 1, lease pass 2, the warranty equivalents, and the
 * document summary.
 *
 * Why two passes at all: structured output (`output_config.format`) and
 * citations (`citations: {enabled: true}`) cannot appear in the same request.
 * So pass 1 gets the shape right under a JSON Schema, and pass 2 re-reads the
 * same PDF with citations on and is asked to confirm or correct each value —
 * which is what turns "the model said $1,850" into "page 1 says $1,850".
 *
 * Everything here is written to make *absence* cheap: a lease that never
 * mentions a pet policy should come back null, not with a plausible-sounding
 * sentence. Guessed values are worse than blanks, because the review UI
 * presents them for one-click acceptance.
 *
 * ⚠️ Mirrored verbatim in supabase/functions/process-extraction-job/index.ts.
 *    Deno cannot import from the Next app tree, so the worker carries a copy —
 *    change both together. This file is the source of truth.
 */

// ---------------------------------------------------------------------------
// Pass 1 — structured extraction
// ---------------------------------------------------------------------------

export const EXTRACTION_PASS1_SYSTEM = `You extract facts from property documents for a home and rental management app. A person reviews everything you return before it is saved, so a blank is cheap and a plausible invention is expensive.

Rules:
- Use only the attached document. Never infer a value from what such documents usually say.
- A field the document does not state gets value null, confidence "low", and citation null. Do not guess.
- Money is an integer number of cents: $1,850.00 is 185000. Dates are ISO calendar dates: 2026-09-01.
- Every citation quote is copied verbatim from the document, is one sentence or shorter, and contains the value it supports.
- citation.page is the 1-based page the quote appears on.
- confidence: "high" when the document states the fact plainly; "medium" when you had to read it indirectly or combine two statements; "low" when you are unsure or the field is absent.`;

export const LEASE_PASS1_USER = `Extract the lease terms from the attached lease agreement.

Notes for this document type:
- rent_amount_cents is the recurring rent, not the first payment or the total for the term.
- deposit_cents is the security deposit only. Ignore pet, key and cleaning deposits.
- late_fee.kind is "flat" for a fixed charge (amount is cents) or "percent" for a percentage of rent (amount is the percentage). grace_days is the days after the due date before the fee applies; 0 if none is stated.
- notice_period_days is the notice a party must give to end or not renew the lease.
- policies.pets and policies.smoking are one short sentence each, in the document's own terms.
- policies.utilities_included lists only the utilities the landlord pays.`;

export const WARRANTY_PASS1_USER = `Extract the warranty terms from the attached warranty or service contract.

Notes for this document type:
- provider is the company that honours the claim, not the retailer or the manufacturer of the appliance unless they are the same.
- coverage_items lists what is covered, one short noun phrase each.
- exclusions lists what is explicitly not covered, one short noun phrase each.
- claim_phone and claim_url are the contact details for making a claim, copied exactly as printed.`;

// ---------------------------------------------------------------------------
// Pass 2 — citation verification
// ---------------------------------------------------------------------------

export const EXTRACTION_PASS2_SYSTEM = `You audit a first-pass extraction against the document it came from. For each field you are given the value a previous pass produced. Re-read the document and decide, field by field, whether it actually says that.

For each field:
- Keep the value when the document supports it.
- Replace it when the document says something different.
- Set it to null when the document does not state the field at all. A first pass that invented a value must be corrected to null, not softened.
- Set confidence to "high" only when your quote states the value plainly, "medium" when the support is indirect, and "low" when you could not find real support. Never keep a "high" you cannot quote.
- quote is copied verbatim from the document and contains the value. Use an empty string only when the field is absent.

Same conventions as before: money in integer cents, dates as YYYY-MM-DD.

Output rules:
- Return ONLY a JSON array. No prose before or after it, no markdown fences.
- One element per field: {"path": "<the exact path given>", "value": <same shape as the first-pass value, or null>, "confidence": "high" | "medium" | "low", "quote": "<verbatim text>"}
- Include every path listed, in the order given, and use those paths exactly.`;

/**
 * The pass-2 user turn: the paths to audit and the first-pass answer, so the
 * model is correcting a concrete claim rather than extracting from scratch.
 */
export function buildPass2User(
  kind: "lease" | "warranty",
  pass1Result: unknown,
  paths: readonly string[],
): string {
  const noun = kind === "lease" ? "lease agreement" : "warranty";
  return `Audit this first-pass extraction against the attached ${noun}.

Fields to audit, by path:
${paths.map((path) => `- ${path}`).join("\n")}

First-pass result:
${JSON.stringify(pass1Result, null, 2)}

Return the JSON array described in your instructions.`;
}

// ---------------------------------------------------------------------------
// Document summary (job_type `doc_summary`)
// ---------------------------------------------------------------------------

/** Section markers the worker splits the summary reply on. */
export const DOC_SUMMARY_MARKER = "SUMMARY:";
export const DOC_FACTS_MARKER = "KEY FACTS:";

export const DOC_SUMMARY_SYSTEM = `You summarise documents that people keep about their home or rental — manuals, insurance policies, receipts, notices, inspection reports.

Rules:
- Use only the attached document. Say nothing it does not say.
- Write for the owner, in plain language, no preamble.
- Quote the document verbatim for every fact, so the quotes stay searchable later.`;

export const DOC_SUMMARY_USER = `Summarise the attached document in exactly this format:

${DOC_SUMMARY_MARKER}
Two to four sentences: what this document is, who issued it, and what it obliges or entitles the owner to.

${DOC_FACTS_MARKER}
- One line per fact that matters later (dates, amounts, model or policy numbers, contacts, deadlines), each quoting the document verbatim.

If the document is too short or unreadable to summarise, say so under ${DOC_SUMMARY_MARKER} and leave ${DOC_FACTS_MARKER} empty.`;

/**
 * Split a summary reply into the prose that lands in `documents.ai_summary`
 * and the quoted facts that land in `documents.extracted_text`. Tolerant by
 * design: a reply that ignored the format still yields a usable summary
 * rather than failing the job.
 */
export function parseDocSummary(text: string): {
  summary: string;
  facts: string;
} {
  const trimmed = text.trim();
  const summaryIndex = trimmed.indexOf(DOC_SUMMARY_MARKER);
  const factsIndex = trimmed.indexOf(DOC_FACTS_MARKER);

  if (summaryIndex === -1 && factsIndex === -1) {
    return { summary: trimmed, facts: "" };
  }

  const summaryStart =
    summaryIndex === -1 ? 0 : summaryIndex + DOC_SUMMARY_MARKER.length;
  const summaryEnd = factsIndex === -1 ? trimmed.length : factsIndex;

  return {
    summary: trimmed.slice(summaryStart, summaryEnd).trim(),
    facts:
      factsIndex === -1
        ? ""
        : trimmed.slice(factsIndex + DOC_FACTS_MARKER.length).trim(),
  };
}
