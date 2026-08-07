/**
 * Member + invitation read helpers (T020/T023) — server-only, RLS-scoped.
 * Owner|manager see the full member list and invitations; everyone else sees
 * only their own membership row (policy-enforced).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/database.types";
import type { Enums, Tables } from "@/lib/db";

export interface PropertyMemberWithProfile {
  id: string;
  role: Enums<"member_role">;
  status: Enums<"member_status">;
  unit_id: string | null;
  user_id: string;
  created_at: string;
  profile: Pick<
    Tables<"profiles">,
    "id" | "full_name" | "email" | "avatar_url"
  > | null;
}

export async function listPropertyMembers(
  supabase: SupabaseClient<Database>,
  propertyId: string,
): Promise<PropertyMemberWithProfile[]> {
  const { data, error } = await supabase
    .from("property_members")
    .select(
      "id, role, status, unit_id, user_id, created_at, profile:profiles!user_id(id, full_name, email, avatar_url)",
    )
    .eq("property_id", propertyId)
    .neq("status", "removed")
    .order("created_at", { ascending: true });
  if (error || !data) return [];
  return data;
}

export type PendingInvitation = Pick<
  Tables<"invitations">,
  "id" | "email" | "role" | "unit_id" | "token" | "expires_at" | "created_at"
> & {
  /** Computed here (data layer) so render stays pure. */
  expired: boolean;
};

/** Open (un-accepted) invitations, newest first. Includes expired ones so the UI can label + revoke them. */
export async function listPendingInvitations(
  supabase: SupabaseClient<Database>,
  propertyId: string,
): Promise<PendingInvitation[]> {
  const { data, error } = await supabase
    .from("invitations")
    .select("id, email, role, unit_id, token, expires_at, created_at")
    .eq("property_id", propertyId)
    .is("accepted_at", null)
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  const now = Date.now();
  return data.map((invitation) => ({
    ...invitation,
    expired: new Date(invitation.expires_at).getTime() <= now,
  }));
}
