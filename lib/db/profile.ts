"use server";
/**
 * Account profile server action (T037). Email is owned by Supabase Auth and
 * stays read-only here; the display name is the one thing account settings
 * edits, through the caller's own `profiles_update_self` policy.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { formString } from "@/lib/utils/form";

const displayName = z
  .string({ error: "Enter your name." })
  .trim()
  .min(1, "Enter your name.")
  .max(120, "Keep your name under 120 characters.");

export async function updateProfile(formData: FormData): Promise<void> {
  if (!isSupabaseConfigured()) {
    redirect(
      `/settings?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`,
    );
  }

  const parsed = displayName.safeParse(formString(formData, "full_name"));
  if (!parsed.success) {
    redirect(`/settings?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

  const { error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data })
    .eq("id", user.id);
  if (error) {
    redirect(`/settings?error=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/settings");
  redirect("/settings?saved=1");
}
