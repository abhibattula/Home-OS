"use server";
/**
 * Account profile server action (T037). Email is owned by Supabase Auth and
 * stays read-only here; the display name is the one thing account settings
 * edits, through the caller's own `profiles_update_self` policy.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { DEMO_CREDENTIALS_LOCKED_MESSAGE } from "@/lib/demo/accounts";
import { isDemoProfile } from "@/lib/demo/guard";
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

  // FR-033: the demo accounts are shared, so their identity stays put. The
  // settings form is already disabled for them; this is the half that holds
  // when the request does not come from that form. `notice`, not `error` — a
  // rule being explained is not something going wrong.
  if (await isDemoProfile(supabase, user.id)) {
    redirect(
      `/settings?notice=${encodeURIComponent(DEMO_CREDENTIALS_LOCKED_MESSAGE)}`,
    );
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
