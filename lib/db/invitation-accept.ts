/**
 * The invitation path (T023, FR-003) — token lookup, validity, expiry,
 * single-use claim, and membership creation.
 *
 * Runs with the SERVICE-ROLE client: the invitee has no membership yet, so
 * RLS would (correctly) show them nothing. "Invitation acceptance" is one of
 * the four sanctioned admin-client uses (Constitution P1), and this module is
 * the whole of it — nothing else on the invitation path, and in particular
 * not the public /invite/[token] page, may import lib/supabase/admin.ts.
 * Everything privileged that page needs is a function here, returning the few
 * fields it renders and nothing else (T087).
 *
 * Still free of Next.js imports so the RLS harness can exercise it directly
 * (T026): `acceptInvitationCore` keeps taking an injected client, and the
 * admin-client wrappers around it are the thin part.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/database.types";
import type { Enums, Tables } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";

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
 * Everything the /invite/[token] page renders, and nothing more.
 *
 * Deliberately not `Tables<"invitations">`: the row also carries the token
 * itself, and a page that has already been handed the token in its URL has no
 * business receiving it back inside a payload it might log, serialize into
 * RSC output, or grow a new field from. `accepted_by` is here only so the page
 * can ask "was that me?" about a used invitation.
 */
export interface InvitationSummary {
  property: { id: string; name: string };
  role: Enums<"member_role">;
  /** The address the invitation was sent to — shown, and compared to the session. */
  email: string;
  expires_at: string;
  accepted_at: string | null;
  accepted_by: string | null;
  /**
   * Who to credit for the invite. Derived, not a column: the MVP schema does
   * not record the individual inviter, so the best available answer is the
   * property's owner, and null when even that cannot be named.
   */
  invitedByName: string | null;
}

/**
 * Look a token up for the public invitation page.
 *
 * SERVICE-ROLE, and it has to be: the person clicking the link has no
 * membership yet — frequently no account yet — so their RLS-scoped client
 * would see nothing at all. The privilege is contained by the return type
 * rather than by a check, which is why the projection is narrow and the token
 * never comes back out.
 *
 * Returns null for an unknown token or an invitation whose property has since
 * been deleted; the page shows the same "not a valid invitation" card for
 * both, because from the visitor's side they are the same thing.
 */
export async function getInvitationForToken(
  token: string,
): Promise<InvitationSummary | null> {
  const admin = createAdminClient();

  const { data: invitation } = await admin
    .from("invitations")
    .select(
      "role, email, expires_at, accepted_at, accepted_by, property:properties(id, name)",
    )
    .eq("token", token)
    .maybeSingle();
  if (!invitation || !invitation.property) return null;

  const summary: InvitationSummary = {
    property: {
      id: invitation.property.id,
      name: invitation.property.name,
    },
    role: invitation.role,
    email: invitation.email,
    expires_at: invitation.expires_at,
    accepted_at: invitation.accepted_at,
    accepted_by: invitation.accepted_by,
    invitedByName: null,
  };

  // Only a live invitation shows a name, so only a live one pays for the
  // second query — the used/expired cards say nothing about who sent it.
  if (summary.accepted_at || isInvitationExpired(summary)) return summary;

  const { data: ownerMember } = await admin
    .from("property_members")
    .select("profile:profiles!user_id(full_name, email)")
    .eq("property_id", summary.property.id)
    .eq("role", "owner")
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  summary.invitedByName =
    ownerMember?.profile?.full_name ?? ownerMember?.profile?.email ?? null;
  return summary;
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
 * `acceptInvitationCore` with the service-role client supplied here rather
 * than by the caller — the shape the server action wants (T087).
 *
 * The split is the point: the core keeps its injected client so the RLS
 * matrix can drive it with a harness client, while every application caller
 * goes through this and none of them has to import lib/supabase/admin.ts.
 */
export async function acceptInvitationByToken(
  token: string,
  userId: string,
): Promise<AcceptInvitationResult> {
  return acceptInvitationCore(createAdminClient(), token, userId);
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
