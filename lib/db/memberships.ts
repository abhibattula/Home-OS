/**
 * Membership loaders + role-aware routing shared by the auth callback (T019),
 * the dashboard shell guard (T021), and the portal shell guard (T022).
 *
 * Server-only module (imported by server components, route handlers, and
 * server actions). All queries run through the caller's RLS-scoped client —
 * a user can always read their own membership rows.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/database.types";
import type { Enums, Tables } from "@/lib/db";

export type MemberRole = Enums<"member_role">;

/** Roles that use the full management dashboard. */
export const MANAGEMENT_ROLES: readonly MemberRole[] = ["owner", "manager"];

/** Roles that use the simplified portal. */
export const PORTAL_ROLES: readonly MemberRole[] = [
  "tenant",
  "family",
  "contractor",
];

export interface MembershipWithProperty {
  id: string;
  role: MemberRole;
  unit_id: string | null;
  property: Pick<
    Tables<"properties">,
    "id" | "name" | "mode" | "address_line1" | "address_line2" | "city" | "state" | "postal_code"
  >;
}

/** All ACTIVE memberships of a user, with the joined property. */
export async function getActiveMemberships(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<MembershipWithProperty[]> {
  const { data, error } = await supabase
    .from("property_members")
    .select(
      "id, role, unit_id, property:properties(id, name, mode, address_line1, address_line2, city, state, postal_code)",
    )
    .eq("user_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: true });

  if (error || !data) return [];

  // The nested property can be null only if the join row raced a property
  // delete; filter defensively.
  return data.filter(
    (row): row is MembershipWithProperty => row.property !== null,
  );
}

export function managedMemberships(
  memberships: MembershipWithProperty[],
): MembershipWithProperty[] {
  return memberships.filter((m) => MANAGEMENT_ROLES.includes(m.role));
}

export function portalMemberships(
  memberships: MembershipWithProperty[],
): MembershipWithProperty[] {
  return memberships.filter((m) => PORTAL_ROLES.includes(m.role));
}

/**
 * Role-aware landing destination (contracts/api-routes.md):
 * any owner|manager membership → /dashboard; otherwise any portal
 * membership → that property's portal; otherwise /dashboard (empty state).
 */
export function resolvePostAuthDestination(
  memberships: MembershipWithProperty[],
): string {
  if (managedMemberships(memberships).length > 0) return "/dashboard";
  const portal = portalMemberships(memberships);
  if (portal.length > 0) return `/portal/${portal[0].property.id}`;
  return "/dashboard";
}

/**
 * The caller's active membership in one property (or null). Used by the
 * portal guard and per-property dashboard pages.
 */
export async function getMembershipForProperty(
  supabase: SupabaseClient<Database>,
  userId: string,
  propertyId: string,
): Promise<MembershipWithProperty | null> {
  const { data, error } = await supabase
    .from("property_members")
    .select(
      "id, role, unit_id, property:properties(id, name, mode, address_line1, address_line2, city, state, postal_code)",
    )
    .eq("user_id", userId)
    .eq("property_id", propertyId)
    .eq("status", "active")
    .maybeSingle();

  if (error || !data || !data.property) return null;
  return data as MembershipWithProperty;
}
