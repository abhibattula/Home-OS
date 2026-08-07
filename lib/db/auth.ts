"use server";
/**
 * Auth server actions (T018): email/password sign-in and sign-up, Google
 * OAuth, password reset, and sign-out — all through the RLS-scoped server
 * client (`supabase.auth`). Errors surface via redirect + searchParams so the
 * (server-rendered) auth pages stay dependency-free.
 */
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  DEMO_CREDENTIALS_LOCKED_MESSAGE,
  DEMO_EMAILS,
} from "@/lib/demo/accounts";
import { isDemoProfile } from "@/lib/demo/guard";
import {
  getActiveMemberships,
  resolvePostAuthDestination,
} from "@/lib/db/memberships";
import {
  getSiteUrl,
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const credentialsSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

const signUpSchema = credentialsSchema.extend({
  fullName: z.string().trim().min(1, "Enter your name.").max(120),
});

/** Only allow same-origin path redirects (never protocol-relative or absolute). */
function safeInternalPath(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

function backWithError(page: string, message: string, next: string | null): never {
  const params = new URLSearchParams({ error: message });
  if (next) params.set("next", next);
  redirect(`${page}?${params.toString()}`);
}

async function destinationFor(userId: string): Promise<string> {
  const supabase = await createClient();
  const memberships = await getActiveMemberships(supabase, userId);
  return resolvePostAuthDestination(memberships);
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export async function signInWithPassword(formData: FormData): Promise<void> {
  const next = safeInternalPath(formData.get("next"));
  if (!isSupabaseConfigured()) {
    backWithError("/login", SUPABASE_NOT_CONFIGURED_MESSAGE, next);
  }

  const parsed = credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    backWithError("/login", parsed.error.issues[0].message, next);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) {
    backWithError("/login", error?.message ?? "Could not sign in.", next);
  }

  redirect(next ?? (await destinationFor(data.user.id)));
}

export async function signUpWithPassword(formData: FormData): Promise<void> {
  const next = safeInternalPath(formData.get("next"));
  if (!isSupabaseConfigured()) {
    backWithError("/signup", SUPABASE_NOT_CONFIGURED_MESSAGE, next);
  }

  const parsed = signUpSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    fullName: formData.get("fullName"),
  });
  if (!parsed.success) {
    backWithError("/signup", parsed.error.issues[0].message, next);
  }

  const callbackParams = next ? `?next=${encodeURIComponent(next)}` : "";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${getSiteUrl()}/auth/callback${callbackParams}`,
    },
  });
  if (error) {
    backWithError("/signup", error.message, next);
  }

  if (data.session && data.user) {
    // Email confirmation disabled (local dev default) — signed in already.
    redirect(next ?? (await destinationFor(data.user.id)));
  }

  const params = new URLSearchParams({
    message: "Check your email to confirm your account, then sign in.",
  });
  if (next) params.set("next", next);
  redirect(`/login?${params.toString()}`);
}

export async function signInWithGoogle(formData: FormData): Promise<void> {
  const next = safeInternalPath(formData.get("next"));
  const from = formData.get("from") === "signup" ? "/signup" : "/login";
  if (!isSupabaseConfigured()) {
    backWithError(from, SUPABASE_NOT_CONFIGURED_MESSAGE, next);
  }

  const callbackParams = next ? `?next=${encodeURIComponent(next)}` : "";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${getSiteUrl()}/auth/callback${callbackParams}`,
    },
  });
  if (error || !data.url) {
    backWithError(from, error?.message ?? "Could not start Google sign-in.", next);
  }

  redirect(data.url);
}

export async function requestPasswordReset(formData: FormData): Promise<void> {
  if (!isSupabaseConfigured()) {
    backWithError("/forgot-password", SUPABASE_NOT_CONFIGURED_MESSAGE, null);
  }

  const parsed = z
    .email("Enter a valid email address.")
    .safeParse(formData.get("email"));
  if (!parsed.success) {
    backWithError("/forgot-password", parsed.error.issues[0].message, null);
  }

  // FR-033: a reset mail for a shared demo account would let one visitor lock
  // out every other one. Answered before anything is sent, and answered kindly.
  const demoAddresses = new Set(
    Object.values(DEMO_EMAILS).map((email) => email.toLowerCase()),
  );
  if (demoAddresses.has(parsed.data.toLowerCase())) {
    redirect(
      `/forgot-password?message=${encodeURIComponent(DEMO_CREDENTIALS_LOCKED_MESSAGE)}`,
    );
  }

  const supabase = await createClient();
  // The recovery link lands on /auth/callback which forwards to /reset-password.
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${getSiteUrl()}/auth/callback?type=recovery`,
  });
  if (error) {
    backWithError("/forgot-password", error.message, null);
  }

  redirect(
    "/forgot-password?message=" +
      encodeURIComponent(
        "If that email has an account, a reset link is on its way.",
      ),
  );
}

export async function updatePassword(formData: FormData): Promise<void> {
  if (!isSupabaseConfigured()) {
    backWithError("/reset-password", SUPABASE_NOT_CONFIGURED_MESSAGE, null);
  }

  const parsed = z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .safeParse(formData.get("password"));
  if (!parsed.success) {
    backWithError("/reset-password", parsed.error.issues[0].message, null);
  }
  if (formData.get("confirm") !== parsed.data) {
    backWithError("/reset-password", "Passwords do not match.", null);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(
      "/login?error=" +
        encodeURIComponent(
          "Your reset link has expired — request a new one below.",
        ),
    );
  }

  // FR-033 again, from the other direction: a demo visitor who somehow reached
  // a recovery session must not be able to change the shared password.
  if (await isDemoProfile(supabase, user.id)) {
    redirect(
      `/reset-password?message=${encodeURIComponent(DEMO_CREDENTIALS_LOCKED_MESSAGE)}`,
    );
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data });
  if (error) {
    backWithError("/reset-password", error.message, null);
  }

  redirect(await destinationFor(user.id));
}

export async function signOut(): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect("/login");
}
