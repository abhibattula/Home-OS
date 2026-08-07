/**
 * "Is the caller a demo account?" (T076) — asked by both app shells, so they
 * can show the banner, and by the account-settings actions, so they can refuse
 * a credential change kindly (spec.md §US7 acceptance 3, FR-033).
 *
 * IT READS `profiles.is_demo`, NOT THE JWT CLAIM. The access-token hook injects
 * an `is_demo` claim (0003_claims_storage.sql) and data-model.md §RLS #6 is
 * explicit that it is a UI hint only: a token minted an hour ago says whatever
 * was true an hour ago. A banner can live with that; a rule about what somebody
 * may change cannot. The row is authoritative, and the caller can always read
 * their own profile, so this is one indexed lookup on the caller's own client —
 * no service role, no policy exception.
 *
 * Fails closed in the useful direction: if the profile cannot be read at all,
 * the answer is `false`, so a transient error never locks a real user out of
 * their own account settings. The worst case is a demo visitor briefly being
 * allowed to try something the seed would undo overnight anyway.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/database.types";

export async function isDemoProfile(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("profiles")
    .select("is_demo")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return false;
  return data.is_demo === true;
}
