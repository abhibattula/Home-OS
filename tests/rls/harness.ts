/**
 * RLS test harness (T016).
 *
 * Creates real auth users via the service-role admin API, gives each a
 * per-user client signed in through the anon key + password (so queries run
 * as `authenticated` with that user's auth.uid()), and cleans everything up.
 *
 * The suite NEVER fakes green: when the env vars are missing or the database
 * is unreachable it must SKIP with a loud warning (see rlsPreflight), not
 * pass silently and not fail the run.
 *
 * Required env (either the server-side names or the NEXT_PUBLIC_ ones):
 *   SUPABASE_URL              | NEXT_PUBLIC_SUPABASE_URL
 *   SUPABASE_ANON_KEY         | NEXT_PUBLIC_SUPABASE_ANON_KEY
 *   SUPABASE_SERVICE_ROLE_KEY
 */
import {
  createClient,
  type SupabaseClient,
} from "@supabase/supabase-js";

import type { Database } from "@/lib/db/database.types";

export type TypedClient = SupabaseClient<Database>;

export interface RlsEnv {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

export function readRlsEnv(): RlsEnv | null {
  const url =
    process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey =
    process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceRoleKey) return null;
  return { url, anonKey, serviceRoleKey };
}

export async function isDbReachable(
  url: string,
  timeoutMs = 4000,
): Promise<boolean> {
  try {
    const res = await fetch(`${url}/auth/v1/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Decide once, loudly. Returns true when the matrix can run; otherwise prints
 * the mandatory warning and returns false so the suite skips.
 */
export async function rlsPreflight(): Promise<{
  ready: boolean;
  env: RlsEnv | null;
}> {
  const env = readRlsEnv();
  if (!env) {
    warnRlsSkipped(
      "Supabase env vars missing (need SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL, " +
        "SUPABASE_ANON_KEY/NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY)",
    );
    return { ready: false, env: null };
  }
  const reachable = await isDbReachable(env.url);
  if (!reachable) {
    warnRlsSkipped(`Supabase not reachable at ${env.url}`);
    return { ready: false, env: null };
  }
  return { ready: true, env };
}

export function warnRlsSkipped(reason: string): void {
  const line = "!".repeat(76);
  const banner = [
    line,
    "!!  RLS MATRIX NOT VERIFIED — requires running Supabase",
    `!!  Reason: ${reason}`,
    "!!  The RLS matrix is the mandatory security suite (Constitution P5).",
    "!!  Start the stack (`supabase start`, needs Docker), apply migrations,",
    "!!  set the env vars in .env.local, then re-run `npm run test:rls`.",
    line,
  ].join("\n");
  // Write straight to stderr — Vitest's console interception can swallow
  // module-level console.warn when every test in the file is skipped, and
  // this warning must never be silent.
  process.stderr.write(`\n${banner}\n\n`);
  console.warn(banner);
}

export function createAdminTestClient(env: RlsEnv): TypedClient {
  return createClient<Database>(env.url, env.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  /** Client signed in as this user — every query runs under their RLS. */
  client: TypedClient;
}

/** Create a confirmed auth user and a signed-in per-user client. */
export async function createTestUser(
  env: RlsEnv,
  admin: TypedClient,
  label: string,
): Promise<TestUser> {
  const email = `rls-${label}-${crypto.randomUUID()}@homeos-rls.test`;
  const password = `Pw!${crypto.randomUUID()}`;

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `RLS ${label}` },
  });
  if (error || !data.user) {
    throw new Error(`createTestUser(${label}) failed: ${error?.message}`);
  }

  const client = createClient<Database>(env.url, env.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signInError } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (signInError) {
    throw new Error(
      `createTestUser(${label}) sign-in failed: ${signInError.message}`,
    );
  }

  return { id: data.user.id, email, password, client };
}

/** Delete test users (cascades to profiles via FK). Best effort, never throws. */
export async function deleteTestUsers(
  admin: TypedClient,
  users: Array<TestUser | undefined>,
): Promise<void> {
  for (const user of users) {
    if (!user) continue;
    try {
      await admin.auth.admin.deleteUser(user.id);
    } catch {
      // Cleanup is best effort — leftover rls-*@homeos-rls.test users are
      // harmless in a local stack and are recreated fresh on each run.
    }
  }
}
