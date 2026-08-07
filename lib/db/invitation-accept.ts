/**
 * Invitation acceptance core (T023, FR-003) — token validity, expiry,
 * single-use claim, and membership creation.
 *
 * Runs with the SERVICE-ROLE client: the invitee has no membership yet, so
 * RLS would (correctly) show them nothing. This is one of the four
 * sanctioned admin-client uses (Constitution P1). Kept free of Next.js
 * imports so the RLS harness can exercise it directly (T026).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/database.types";
import type { Enums, Tables } from "@/lib/db";

export type AcceptFailureReason =
  | "not_found"
  | "expired"
  | "already_used"
  | "membership_failed";

export type AcceptInvitationResult =
  | {
      ok: true;
      propertyId: string;
      role: Enums<"member_role">;
      alreadyAccepted: boolean;
    }
  | { ok: false; reason: AcceptFailureReason };

export function isInvitationExpired(
  invitation: Pick<Tables<"invitations">, "expires_at">,
  now: Date = new Date(),
): boolean {
  return new Date(invitation.expires_at).getTime() <= now.getTime();
}

/**
 * Accept an invitation for `userId`.
 *
 * Single-use is enforced by an atomic conditional UPDATE claiming the token
 * (`accepted_at IS NULL` guard) — two racing acceptances cannot both win.
 * Accepting the same invitation twice with the SAME user is idempotent
 * (edge case: "invitation accepted twice → single membership").
 */
export async function acceptInvitationCore(
  admin: SupabaseClient<Database>,
  token: string,
  userId: string,
): Promise<AcceptInvitationResult> {
  const { data: invitation } = await admin
    .from("invitations")
    .select("*")
    .eq("token", token)
    .maybeSingle();
  if (!invitation) {
    return { ok: false, reason: "not_found" };
  }

  if (invitation.accepted_at) {
    if (invitation.accepted_by === userId) {
      // Same person clicking the link again — make sure the membership is
      // there and treat it as success.
      const membership = await upsertMembership(admin, invitation, userId);
      if (!membership) return { ok: false, reason: "membership_failed" };
      return {
        ok: true,
        propertyId: invitation.property_id,
        role: invitation.role,
        alreadyAccepted: true,
      };
    }
    return { ok: false, reason: "already_used" };
  }

  if (isInvitationExpired(invitation)) {
    return { ok: false, reason: "expired" };
  }

  // Atomic single-use claim.
  const { data: claimed } = await admin
    .from("invitations")
    .update({ accepted_by: userId, accepted_at: new Date().toISOString() })
    .eq("id", invitation.id)
    .is("accepted_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("id");
  if (!claimed || claimed.length === 0) {
    return { ok: false, reason: "already_used" };
  }

  const membership = await upsertMembership(admin, invitation, userId);
  if (!membership) {
    // Roll the claim back (best effort) so the invite stays usable.
    await admin
      .from("invitations")
      .update({ accepted_by: null, accepted_at: null })
      .eq("id", invitation.id);
    return { ok: false, reason: "membership_failed" };
  }

  return {
    ok: true,
    propertyId: invitation.property_id,
    role: invitation.role,
    alreadyAccepted: false,
  };
}

/**
 * Create (or reactivate) the membership. UNIQUE(property_id, user_id) means
 * an existing row — e.g. a previously removed member or an already-member
 * invitee — is updated in place: single membership, never duplicates.
 */
async function upsertMembership(
  admin: SupabaseClient<Database>,
  invitation: Tables<"invitations">,
  userId: string,
): Promise<boolean> {
  const { error } = await admin.from("property_members").upsert(
    {
      property_id: invitation.property_id,
      user_id: userId,
      role: invitation.role,
      unit_id: invitation.unit_id,
      status: "active",
    },
    { onConflict: "property_id,user_id" },
  );
  return !error;
}
