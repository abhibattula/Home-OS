/**
 * Environment presence checks + site URL helper.
 *
 * The app must degrade in dev: auth pages render without any Supabase env,
 * and server actions surface a friendly error instead of crashing when the
 * stack is not configured (no Docker / no `supabase start`).
 */

/** True when the public Supabase env (URL + anon key) is present. */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

/** True when the service-role key is also present (admin client usable). */
export function isSupabaseAdminConfigured(): boolean {
  return Boolean(
    isSupabaseConfigured() && process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

/** Absolute site origin for redirect URLs and invite links (no trailing slash). */
export function getSiteUrl(): string {
  const url = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  return url.replace(/\/+$/, "");
}

export const SUPABASE_NOT_CONFIGURED_MESSAGE =
  "Supabase is not configured. Copy .env.example to .env.local and run `supabase start` (see README).";
