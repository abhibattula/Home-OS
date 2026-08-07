/**
 * FormData coercion (T031/T032/T037) — the one narrow bridge between HTML
 * forms and the Zod validators.
 *
 * Validators speak real types (numbers, booleans, integer cents) so the same
 * schema serves a form today and an assistant tool later (Constitution:
 * validators are shared). HTML forms only ever send strings, so these helpers
 * do the conversion and raise `FormFieldError` with a human sentence when a
 * field cannot be read — actions hand that straight back to the dialog.
 */
import { parseToCents } from "@/lib/utils/money";

/** Shape every dialog server action returns (drives `useActionState`). */
export interface ActionState {
  ok?: boolean;
  error?: string;
}

/** A field the user typed wrong; the message is safe to render verbatim. */
export class FormFieldError extends Error {}

/** Trimmed string value ("" when absent or not a string). */
export function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/** Trimmed value, or null when the field was absent or blank. */
export function formOptionalString(
  formData: FormData,
  key: string,
): string | null {
  const value = formString(formData, key);
  return value === "" ? null : value;
}

/** Checkbox semantics: present and truthy → true. */
export function formBoolean(formData: FormData, key: string): boolean {
  const value = formData.get(key);
  return value === "on" || value === "true" || value === "1";
}

/** Optional number field; null when blank. */
export function formOptionalNumber(
  formData: FormData,
  key: string,
  label: string,
): number | null {
  const raw = formString(formData, key);
  if (raw === "") return null;
  const parsed = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(parsed)) {
    throw new FormFieldError(`${label} must be a number.`);
  }
  return parsed;
}

/** Number field with a default for blanks. */
export function formNumber(
  formData: FormData,
  key: string,
  label: string,
  fallback: number,
): number {
  return formOptionalNumber(formData, key, label) ?? fallback;
}

/** Optional money field, parsed to integer cents; null when blank. */
export function formOptionalCents(
  formData: FormData,
  key: string,
  label: string,
): number | null {
  const raw = formString(formData, key);
  if (raw === "") return null;
  try {
    return parseToCents(raw);
  } catch {
    throw new FormFieldError(`${label} must look like 1200 or 1,200.50.`);
  }
}

/** Money field in integer cents, with a default for blanks. */
export function formCents(
  formData: FormData,
  key: string,
  label: string,
  fallback = 0,
): number {
  return formOptionalCents(formData, key, label) ?? fallback;
}

/**
 * Run a server-action body, turning `FormFieldError` into an inline form
 * error. Anything else (including Next's redirect signal) rethrows.
 *
 * Generic so an action may return more than `{ ok, error }` — the document
 * upload hands back the new row's id, for instance. The cast in the catch is
 * safe because every field an action adds on top of `ActionState` is optional.
 */
export async function withFormErrors<T extends ActionState = ActionState>(
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof FormFieldError) {
      return { error: error.message } as T;
    }
    throw error;
  }
}
