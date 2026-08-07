/**
 * Document validators (T034, FR-012/FR-023). Shared by the upload dialog, the
 * metadata server actions, and later the extraction review + assistant tools.
 *
 * The file constraints live here rather than in the upload helper because both
 * sides need them: the browser refuses an oversized PDF before spending the
 * user's bandwidth, and the server refuses a metadata row that claims a size
 * the private bucket would never have accepted (0003 caps objects at 10 MB).
 *
 * Images are the exception to the cap: they are re-encoded to WebP at
 * ≤1600px before upload (lib/utils/upload.ts), so what reaches the bucket is
 * always far under it.
 */
import { z } from "zod";

import { docCategory, optionalText, uuid } from "@/lib/validators/common";
import type { DocCategory } from "@/lib/validators/common";

/** Storage bucket cap from 0003_claims_storage.sql — 10 MB, exactly. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

/** Longest edge an uploaded photo keeps after client-side compression. */
export const IMAGE_MAX_DIMENSION = 1600;

/** `accept` attribute for the file input. */
export const DOCUMENT_FILE_ACCEPT = "application/pdf,image/*";

export const DOC_CATEGORY_LABELS: Record<DocCategory, string> = {
  lease: "Lease",
  warranty: "Warranty",
  manual: "Manual",
  insurance: "Insurance",
  receipt: "Receipt",
  tax: "Tax",
  photo: "Photo",
  other: "Other",
};

export function isPdfMime(mimeType: string): boolean {
  return mimeType === "application/pdf";
}

export function isImageMime(mimeType: string): boolean {
  return mimeType.startsWith("image/");
}

export function isAllowedDocumentMime(mimeType: string): boolean {
  return isPdfMime(mimeType) || isImageMime(mimeType);
}

/** Round bytes for a message: 10485760 → "10 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

/**
 * The sentence to show the user when a chosen file cannot be uploaded, or
 * null when it can. Images are never rejected for size here — compression
 * runs first and the result is checked afterwards.
 */
export function documentFileProblem(file: {
  type: string;
  size: number;
}): string | null {
  if (file.size === 0) return "That file is empty.";
  if (!isAllowedDocumentMime(file.type)) {
    return "Only PDFs and images can be uploaded.";
  }
  if (isPdfMime(file.type) && file.size > MAX_DOCUMENT_BYTES) {
    return `PDFs must be under ${formatBytes(MAX_DOCUMENT_BYTES)} — that one is ${formatBytes(file.size)}.`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

const documentMetadata = z.object({
  title: z
    .string({ error: "Give the document a title." })
    .trim()
    .min(1, "Give the document a title.")
    .max(200, "Keep the title under 200 characters."),
  category: docCategory.default("other"),
  shared_with_tenants: z.boolean().default(false),
});

export const documentCreate = documentMetadata.extend({
  propertyId: uuid,
  storage_path: z
    .string({ error: "The upload did not complete. Try again." })
    .trim()
    .min(1, "The upload did not complete. Try again.")
    .max(500),
  mime_type: optionalText(160),
  size_bytes: z
    .number()
    .int()
    .nonnegative()
    .max(
      MAX_DOCUMENT_BYTES,
      `Files must be under ${formatBytes(MAX_DOCUMENT_BYTES)}.`,
    )
    .nullish()
    .transform((value) => value ?? null),
});

/** Only the three things a landlord edits after the fact. */
export const documentUpdate = documentMetadata.partial().extend({ id: uuid });

export type DocumentCreate = z.infer<typeof documentCreate>;
export type DocumentUpdate = z.infer<typeof documentUpdate>;

// ---------------------------------------------------------------------------
// Ask-a-question (T047) — POST /api/documents/[id]/qa
// ---------------------------------------------------------------------------

/**
 * The body of a Q&A request. The cap is a cost guard as much as a validation
 * rule: the whole question is sent to the model on every ask, and an
 * accidental paste of the document back into the box would pay for it twice.
 */
export const documentQuestion = z.object({
  question: z
    .string({ error: "Ask a question about this document." })
    .trim()
    .min(3, "Ask a question about this document.")
    .max(500, "Keep questions under 500 characters."),
});

export type DocumentQuestion = z.infer<typeof documentQuestion>;
