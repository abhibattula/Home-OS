"use client";
/**
 * Browser-side upload to the private `property-files` bucket (T034, FR-012).
 *
 * The bucket is never public: reads only ever happen through short-lived
 * signed URLs minted server-side (lib/db/documents.ts). Writes, on the other
 * hand, go straight from the browser to Storage — routing a 10 MB PDF through
 * a server action would burn the serverless request budget for nothing, and
 * the storage policies in 0003_claims_storage.sql already scope every write
 * to a property the caller belongs to.
 *
 * Photos are re-encoded before they leave: WebP, longest edge ≤1600px. A
 * phone photo lands at a few hundred KB instead of six megabytes, which is the
 * difference between a free tier that lasts and one that does not
 * (Constitution: free-tier discipline). PDFs pass through untouched with the
 * size cap enforced.
 *
 * The path is `{propertyId}/{folder}/{uuid}-{filename}` — the first segment is
 * what the storage policies read to resolve the property, so it is never
 * negotiable.
 */
import imageCompression from "browser-image-compression";

import { createClient } from "@/lib/supabase/client";
import {
  documentFileProblem,
  formatBytes,
  IMAGE_MAX_DIMENSION,
  isImageMime,
  MAX_DOCUMENT_BYTES,
} from "@/lib/validators/document";

export const PROPERTY_FILES_BUCKET = "property-files";

export type UploadResult =
  | { ok: true; path: string; mimeType: string; size: number }
  | { ok: false; error: string };

/**
 * A storage key is a URL path segment, so keep it boring: lowercase ASCII,
 * dots, dashes and underscores. Directory separators are stripped outright —
 * the caller owns the folder structure, not the file's original name.
 */
function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-.]+/, "")
    .replace(/-+/g, "-");
  return cleaned.slice(0, 100) || "file";
}

function withExtension(name: string, extension: string): string {
  return `${name.replace(/\.[^.]+$/, "")}.${extension}`;
}

/**
 * Images become ≤1600px WebP; everything else is returned untouched. Throws
 * only if the browser cannot decode the image at all — the caller turns that
 * into a form message.
 */
export async function compressIfImage(file: File): Promise<File> {
  if (!isImageMime(file.type)) return file;
  return imageCompression(file, {
    maxWidthOrHeight: IMAGE_MAX_DIMENSION,
    maxSizeMB: MAX_DOCUMENT_BYTES / (1024 * 1024),
    fileType: "image/webp",
    initialQuality: 0.82,
    // The web-worker path fetches the library from a CDN at runtime; doing the
    // work on the main thread keeps the app self-contained.
    useWebWorker: false,
  });
}

/** Upload one file, returning the storage path the metadata row will point at. */
export async function uploadPropertyFile({
  propertyId,
  file,
  folder = "documents",
}: {
  propertyId: string;
  file: File;
  folder?: string;
}): Promise<UploadResult> {
  const problem = documentFileProblem(file);
  if (problem) return { ok: false, error: problem };

  let prepared: File;
  try {
    prepared = await compressIfImage(file);
  } catch {
    return {
      ok: false,
      error: "That image could not be read. Try a different file.",
    };
  }

  if (prepared.size > MAX_DOCUMENT_BYTES) {
    return {
      ok: false,
      error: `Even compressed, that file is ${formatBytes(prepared.size)} — the limit is ${formatBytes(MAX_DOCUMENT_BYTES)}.`,
    };
  }

  const baseName = safeFileName(file.name);
  const storedName = isImageMime(prepared.type)
    ? withExtension(baseName, prepared.type.split("/")[1] || "webp")
    : baseName;
  const path = `${propertyId}/${folder}/${crypto.randomUUID()}-${storedName}`;

  const supabase = createClient();
  const { error } = await supabase.storage
    .from(PROPERTY_FILES_BUCKET)
    .upload(path, prepared, {
      contentType: prepared.type || "application/octet-stream",
      cacheControl: "3600",
      upsert: false,
    });
  if (error) {
    return { ok: false, error: error.message };
  }

  return {
    ok: true,
    path,
    mimeType: prepared.type || "application/octet-stream",
    size: prepared.size,
  };
}

/**
 * Best-effort cleanup when the metadata row fails to save: without it the
 * bucket would keep an object no row references.
 */
export async function removePropertyFile(path: string): Promise<void> {
  const supabase = createClient();
  await supabase.storage.from(PROPERTY_FILES_BUCKET).remove([path]);
}
