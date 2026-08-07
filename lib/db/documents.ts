"use server";
/**
 * Document vault server actions (T034, FR-012/FR-023) — the caller's
 * RLS-scoped client throughout.
 *
 * Two rules from 0005_assets_docs_money.sql shape this module:
 *
 *   1. `shared_with_tenants` is the only switch that makes a row visible to a
 *      non-managing member. Owner|manager read everything; everyone else reads
 *      a row only while that flag is true.
 *   2. `uploaded_by` must equal the caller. It is taken from the session here
 *      and never from the form, so a tenant attaching a receipt cannot file it
 *      under someone else's name.
 *
 * The bucket itself is private (0003_claims_storage.sql). Nothing in the app
 * ever hands out a bucket URL: every read goes through `getSignedUrl`, which
 * re-checks visibility through RLS and mints a link that dies in five minutes
 * (FR-023).
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { Enums, Tables } from "@/lib/db";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import {
  formBoolean,
  formOptionalNumber,
  formOptionalString,
  formString,
  withFormErrors,
  type ActionState,
} from "@/lib/utils/form";
import { documentCreate, documentUpdate } from "@/lib/validators/document";

/** Same bucket name as lib/utils/upload.ts; server side never guesses it. */
const BUCKET = "property-files";

/** Long enough to open a PDF, short enough that a leaked link is worthless. */
const SIGNED_URL_TTL_SECONDS = 300;

const NO_ACCESS = "You do not have access to change that document.";

export interface DocumentWithUrl extends Tables<"documents"> {
  /** Short-lived signed URL, or null when the object could not be signed. */
  url: string | null;
}

export interface SignedUrlResult {
  url?: string;
  error?: string;
}

/** `createDocument`'s result — the new row's id when the insert landed. */
export interface DocumentActionState extends ActionState {
  documentId?: string;
}

function revalidateDocuments(propertyId: string, documentId?: string): void {
  revalidatePath(`/properties/${propertyId}/documents`);
  revalidatePath(`/properties/${propertyId}`);
  revalidatePath(`/portal/${propertyId}/lease`);
  if (documentId) {
    revalidatePath(`/properties/${propertyId}/documents/${documentId}`);
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** Every document the caller may see for a property, newest first. */
export async function listDocuments(
  propertyId: string,
): Promise<Tables<"documents">[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .select("*")
    .eq("property_id", propertyId)
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return data;
}

/**
 * Free-text search across the documents the caller may see (T068,
 * contracts/ai-schemas.md §`search_documents`) — ILIKE over the title, the
 * extracted text and the AI summary, which is the whole index HomeOS has (no
 * pgvector in the MVP, data-model.md §documents).
 *
 * No membership clause: RLS already answers "which documents are mine to
 * search", and a tenant searching here sees exactly the shared ones the vault
 * would show them.
 *
 * The term is escaped twice on the way down, because two layers read it: LIKE
 * treats `%` and `_` as wildcards, and PostgREST's `or=` grammar treats commas
 * and parentheses as syntax and `*` as a wildcard of its own. So the LIKE
 * metacharacters are backslash-escaped, `*` is dropped, and the whole value is
 * double-quoted. A search for "50% deposit, signed" therefore searches for
 * that string rather than for everything.
 */
export async function searchDocuments(
  query: string,
  options: { propertyId?: string | null; limit?: number } = {},
): Promise<Tables<"documents">[]> {
  if (!isSupabaseConfigured()) return [];
  const term = query.trim();
  if (term === "") return [];

  const likePattern = `%${term
    .replace(/\*/g, " ")
    .replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  // PostgREST unquotes the value before it reaches ILIKE, so the backslashes
  // above have to survive this layer too.
  const value = `"${likePattern.replace(/["\\]/g, (char) => `\\${char}`)}"`;

  const supabase = await createClient();
  let request = supabase
    .from("documents")
    .select("*")
    .or(
      [
        `title.ilike.${value}`,
        `extracted_text.ilike.${value}`,
        `ai_summary.ilike.${value}`,
      ].join(","),
    );
  if (options.propertyId) request = request.eq("property_id", options.propertyId);

  const { data, error } = await request
    .order("created_at", { ascending: false })
    .limit(options.limit ?? 10);
  if (error || !data) return [];
  return data;
}

/** One document, or null when RLS hides it. */
export async function getDocument(
  documentId: string,
): Promise<Tables<"documents"> | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .select("*")
    .eq("id", documentId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

/**
 * A short-lived signed URL for one document. Visibility is decided by the
 * SELECT policy: if the caller cannot read the row, there is nothing to sign.
 */
export async function getSignedUrl(
  documentId: string,
  expiresIn: number = SIGNED_URL_TTL_SECONDS,
): Promise<SignedUrlResult> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const supabase = await createClient();
  const { data: document } = await supabase
    .from("documents")
    .select("storage_path")
    .eq("id", documentId)
    .maybeSingle();
  if (!document) {
    return { error: "That document is not available." };
  }

  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(document.storage_path, expiresIn);
  if (error || !data) {
    return { error: error?.message ?? "Could not open that file." };
  }
  return { url: data.signedUrl };
}

/**
 * The documents a portal member may see — everything the landlord ticked
 * "share with tenants" — each with a signed URL already attached. RLS would
 * hide the rest anyway; the explicit filter keeps the intent readable and
 * means an owner previewing the portal sees what a tenant sees.
 */
export async function listSharedDocuments(
  propertyId: string,
): Promise<DocumentWithUrl[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .select("*")
    .eq("property_id", propertyId)
    .eq("shared_with_tenants", true)
    .order("created_at", { ascending: false });
  if (error || !data || data.length === 0) return [];

  const { data: signed } = await supabase.storage
    .from(BUCKET)
    .createSignedUrls(
      data.map((document) => document.storage_path),
      SIGNED_URL_TTL_SECONDS,
    );

  const urlByPath = new Map<string, string>();
  for (const entry of signed ?? []) {
    if (entry.path && entry.signedUrl) urlByPath.set(entry.path, entry.signedUrl);
  }

  return data.map((document) => ({
    ...document,
    url: urlByPath.get(document.storage_path) ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/**
 * Record an already-uploaded object. The browser puts the file in the bucket
 * (lib/utils/upload.ts) and hands the path here; this is the step that makes
 * it a document rather than an orphaned blob.
 *
 * Returns the new row's id so callers can chain — `createDocumentWithExtraction`
 * (lib/db/extraction.ts) enqueues an AI job against it.
 */
export async function createDocument(
  formData: FormData,
): Promise<DocumentActionState> {
  return withFormErrors<DocumentActionState>(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const parsed = documentCreate.safeParse({
      propertyId: formString(formData, "propertyId"),
      title: formData.get("title"),
      category: formString(formData, "category") || undefined,
      shared_with_tenants: formBoolean(formData, "shared_with_tenants"),
      storage_path: formString(formData, "storage_path"),
      mime_type: formOptionalString(formData, "mime_type"),
      size_bytes: formOptionalNumber(formData, "size_bytes", "File size"),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return { error: "Sign in again to upload documents." };
    }

    const { propertyId: property_id, ...document } = parsed.data;
    const { data, error } = await supabase
      .from("documents")
      .insert({ ...document, property_id, uploaded_by: user.id })
      .select("id")
      .single();
    if (error || !data) {
      return {
        error:
          error?.code === "42501"
            ? "You need to be a member of this property to upload documents."
            : (error?.message ?? "Could not save that document."),
      };
    }

    revalidateDocuments(property_id);
    return { ok: true, documentId: data.id };
  });
}

/** Title, category and the share switch — the file itself is immutable. */
export async function updateDocument(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const parsed = documentUpdate.safeParse({
    id: formString(formData, "id"),
    title: formData.get("title"),
    category: formString(formData, "category") || undefined,
    shared_with_tenants: formBoolean(formData, "shared_with_tenants"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const { id, ...changes } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .update(changes)
    .eq("id", id)
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? NO_ACCESS };
  }

  revalidateDocuments(propertyId, id);
  return { ok: true };
}

/**
 * Flip only the share switch — the affordance the detail page puts next to
 * the preview, so sharing a lease with a tenant is one click, not a dialog.
 */
export async function setDocumentShared(
  formData: FormData,
): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const id = formString(formData, "id");
  const shared = formBoolean(formData, "shared_with_tenants");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .update({ shared_with_tenants: shared })
    .eq("id", id)
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? NO_ACCESS };
  }

  revalidateDocuments(propertyId, id);
  return { ok: true };
}

/**
 * Delete the row, then the object. That order matters: the row delete is the
 * RLS-checked step, so if the caller is not allowed to remove the document
 * the file is still there. A storage failure afterwards leaves an unreferenced
 * object, which the demo-reset prefix purge sweeps up.
 */
export async function deleteDocument(formData: FormData): Promise<void> {
  const propertyId = formString(formData, "propertyId");
  const listPath = `/properties/${propertyId}/documents`;

  if (!isSupabaseConfigured()) {
    redirect(
      `${listPath}?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`,
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .delete()
    .eq("id", formString(formData, "id"))
    .select("storage_path");
  if (error || !data || data.length === 0) {
    redirect(
      `${listPath}?error=${encodeURIComponent(error?.message ?? NO_ACCESS)}`,
    );
  }

  await supabase.storage.from(BUCKET).remove(data.map((row) => row.storage_path));

  revalidateDocuments(propertyId);
  redirect(listPath);
}

/** Documents of one category — used by the appliance manual picker later. */
export async function listDocumentsByCategory(
  propertyId: string,
  category: Enums<"doc_category">,
): Promise<Tables<"documents">[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .select("*")
    .eq("property_id", propertyId)
    .eq("category", category)
    .order("title", { ascending: true });
  if (error || !data) return [];
  return data;
}
