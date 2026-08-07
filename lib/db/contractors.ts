"use server";
/**
 * Contractor phonebook server actions (T037) — the caller's RLS-scoped client.
 *
 * `contractors` is personal, not per-property: every policy in
 * 0004_structure.sql is `owner_id = auth.uid()`, so the owner column is set
 * from the session and never accepted from the form. A contractor needs no
 * account — `linked_user_id` stays null until they accept an invitation.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { Tables } from "@/lib/db";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import {
  formOptionalString,
  formString,
  type ActionState,
} from "@/lib/utils/form";
import {
  contractorCreate,
  contractorUpdate,
} from "@/lib/validators/contractor";

const SETTINGS_PATH = "/settings";

function contractorFields(formData: FormData) {
  return {
    name: formData.get("name"),
    trade: formOptionalString(formData, "trade"),
    phone: formOptionalString(formData, "phone"),
    email: formOptionalString(formData, "email"),
    notes: formOptionalString(formData, "notes"),
  };
}

/** The caller's phonebook, name-ordered. */
export async function listContractors(): Promise<Tables<"contractors">[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contractors")
    .select("*")
    .order("name", { ascending: true });
  if (error || !data) return [];
  return data;
}

export async function createContractor(
  formData: FormData,
): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const parsed = contractorCreate.safeParse(contractorFields(formData));
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

  const { error } = await supabase
    .from("contractors")
    .insert({ ...parsed.data, owner_id: user.id });
  if (error) {
    return { error: error.message };
  }

  revalidatePath(SETTINGS_PATH);
  return { ok: true };
}

export async function updateContractor(
  formData: FormData,
): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const parsed = contractorUpdate.safeParse({
    id: formString(formData, "id"),
    ...contractorFields(formData),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const { id, ...changes } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contractors")
    .update(changes)
    .eq("id", id)
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? "Could not save that contractor." };
  }

  revalidatePath(SETTINGS_PATH);
  return { ok: true };
}

export async function deleteContractor(
  formData: FormData,
): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contractors")
    .delete()
    .eq("id", formString(formData, "id"))
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? "Could not remove that contractor." };
  }

  revalidatePath(SETTINGS_PATH);
  return { ok: true };
}
