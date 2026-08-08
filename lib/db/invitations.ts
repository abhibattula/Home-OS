"use server";
/**
 * Invitation + member-management server actions (T023, FR-003/FR-005).
 *
 * Creation/revocation/member management run through the caller's RLS-scoped
 * client (owner|manager policies). Acceptance alone needs the admin client —
 * the invitee has no membership yet — and reaches it through
 * `acceptInvitationByToken`, which lives in lib/db/invitation-accept.ts.
 * That module is the invitation path's single admin-client import site, so
 * this file has none (sanctioned use, Constitution P1).
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { acceptInvitationByToken } from "@/lib/db/invitation-accept";
import {
  listPropertyMembers,
  type PropertyMemberWithProfile,
} from "@/lib/db/members";
import { sendInviteEmail } from "@/lib/email/invite";
import {
  getSiteUrl,
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { roleLabel } from "@/lib/utils/format";
import {
  invitationCreate,
  invitationExpiryDate,
} from "@/lib/validators/invitation";

export interface InviteFormState {
  ok?: boolean;
  error?: string;
  /** Always returned on success so dev (no RESEND_API_KEY) can share it by hand. */
  inviteUrl?: string;
  emailSent?: boolean;
  invitedEmail?: string;
}

/** Create an invitation and email it — or hand back a copyable dev link. */
export async function createInvitation(
  _prev: InviteFormState,
  formData: FormData,
): Promise<InviteFormState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  // Only a tenant invitation carries a unit — the picker is hidden for every
  // other role, and the schema rejects a tenant without one.
  const role = formData.get("role");
  const parsed = invitationCreate.safeParse({
    propertyId: formData.get("propertyId"),
    email: formData.get("email"),
    role,
    unitId: role === "tenant" ? formData.get("unitId") || null : null,
  });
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

  const token = crypto.randomUUID();
  const { error: insertError } = await supabase.from("invitations").insert({
    property_id: parsed.data.propertyId,
    email: parsed.data.email,
    role: parsed.data.role,
    unit_id: parsed.data.unitId,
    token,
    expires_at: invitationExpiryDate(parsed.data.expiresInDays),
  });
  if (insertError) {
    return {
      error:
        insertError.code === "42501"
          ? "You need owner or manager access to invite people."
          : insertError.message,
    };
  }

  const inviteUrl = `${getSiteUrl()}/invite/${token}`;

  // Property name + inviter for the email — both readable under RLS.
  const [{ data: property }, { data: profile }] = await Promise.all([
    supabase
      .from("properties")
      .select("name")
      .eq("id", parsed.data.propertyId)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  const emailResult = await sendInviteEmail({
    to: parsed.data.email,
    propertyName: property?.name ?? "a property",
    role: roleLabel(parsed.data.role),
    invitedByName: profile?.full_name ?? profile?.email ?? null,
    inviteUrl,
  });

  revalidatePath(`/properties/${parsed.data.propertyId}/settings`);
  return {
    ok: true,
    inviteUrl,
    emailSent: emailResult.sent,
    invitedEmail: parsed.data.email,
  };
}

/** Delete a pending invitation (RLS: owner|manager). */
export async function revokeInvitation(formData: FormData): Promise<void> {
  const invitationId = String(formData.get("invitationId") ?? "");
  const propertyId = String(formData.get("propertyId") ?? "");
  const settingsPath = `/properties/${propertyId}/settings`;

  if (!isSupabaseConfigured()) {
    redirect(`${settingsPath}?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`);
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("invitations")
    .delete()
    .eq("id", invitationId)
    .select("id");
  if (error || !data || data.length === 0) {
    redirect(
      `${settingsPath}?error=${encodeURIComponent(
        error?.message ?? "Could not revoke that invitation.",
      )}`,
    );
  }

  revalidatePath(settingsPath);
}

/**
 * Remove a member (FR-005): status → 'removed', which every policy treats
 * as no membership — access dies immediately at the data layer.
 */
export async function removeMember(formData: FormData): Promise<void> {
  const memberId = String(formData.get("memberId") ?? "");
  const propertyId = String(formData.get("propertyId") ?? "");
  const settingsPath = `/properties/${propertyId}/settings`;

  if (!isSupabaseConfigured()) {
    redirect(`${settingsPath}?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`);
  }

  const supabase = await createClient();

  const { data: target } = await supabase
    .from("property_members")
    .select("role")
    .eq("id", memberId)
    .maybeSingle();
  if (target?.role === "owner") {
    redirect(
      `${settingsPath}?error=${encodeURIComponent("Owners cannot be removed from their own property.")}`,
    );
  }

  const { data, error } = await supabase
    .from("property_members")
    .update({ status: "removed" })
    .eq("id", memberId)
    .neq("role", "owner")
    .select("id");
  if (error || !data || data.length === 0) {
    redirect(
      `${settingsPath}?error=${encodeURIComponent(
        error?.message ?? "Could not remove that member.",
      )}`,
    );
  }

  revalidatePath(settingsPath);
  revalidatePath(`/properties/${propertyId}`);
}

/** Member list for a property (RLS-scoped read, exposed as an action). */
export async function listMembers(
  propertyId: string,
): Promise<PropertyMemberWithProfile[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  return listPropertyMembers(supabase, propertyId);
}

/** Accept an invitation (invite page form). Admin client — sanctioned use,
 * reached through lib/db/invitation-accept.ts rather than imported here. */
export async function acceptInvitation(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  const invitePath = `/invite/${token}`;

  if (!isSupabaseAdminConfigured()) {
    redirect(`${invitePath}?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(invitePath)}`);
  }

  const result = await acceptInvitationByToken(token, user.id);
  if (!result.ok) {
    redirect(`${invitePath}?state=${result.reason}`);
  }

  redirect(
    result.role === "owner" || result.role === "manager"
      ? "/dashboard"
      : `/portal/${result.propertyId}`,
  );
}
