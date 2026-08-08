"use server";
/**
 * Property CRUD server actions (T020, FR-002) — all through the caller's
 * RLS-scoped client. Creation relies on the DB trigger to write the owner
 * membership; RLS restricts update/delete to owner|manager.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { Tables } from "@/lib/db";
import { propertyCreate, propertyUpdate } from "@/lib/validators/property";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export interface PropertyFormState {
  error?: string;
}

export interface ManagedProperty extends Tables<"properties"> {
  member_count: number;
  /** Requests that are neither completed nor cancelled. */
  open_request_count: number;
  /**
   * What the property is divided into — room names in Home mode, unit names in
   * Rental mode. The dashboard card's floor plan is drawn from this and nothing
   * else, so an empty array draws an empty envelope rather than an invention.
   */
  part_names: string[];
}

function formText(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  return typeof value === "string" ? value : null;
}

/** Create a property (dialog form; used with useActionState). */
export async function createProperty(
  _prev: PropertyFormState,
  formData: FormData,
): Promise<PropertyFormState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const parsed = propertyCreate.safeParse({
    name: formData.get("name"),
    mode: formData.get("mode"),
    address_line1: formText(formData, "address_line1"),
    address_line2: formText(formData, "address_line2"),
    city: formText(formData, "city"),
    state: formText(formData, "state"),
    postal_code: formText(formData, "postal_code"),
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

  const { data, error } = await supabase
    .from("properties")
    .insert({ ...parsed.data, created_by: user.id })
    .select("id")
    .single();
  if (error || !data) {
    return { error: error?.message ?? "Could not create the property." };
  }

  revalidatePath("/properties");
  revalidatePath("/dashboard");
  redirect(`/properties/${data.id}`);
}

/** Update name/mode/address (settings form; plain form action). */
export async function updateProperty(formData: FormData): Promise<void> {
  const id = formText(formData, "id") ?? "";
  const settingsPath = `/properties/${id}/settings`;

  if (!isSupabaseConfigured()) {
    redirect(
      `${settingsPath}?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`,
    );
  }

  const parsed = propertyUpdate.safeParse({
    id,
    name: formData.get("name"),
    address_line1: formText(formData, "address_line1"),
    address_line2: formText(formData, "address_line2"),
    city: formText(formData, "city"),
    state: formText(formData, "state"),
    postal_code: formText(formData, "postal_code"),
  });
  if (!parsed.success) {
    redirect(
      `${settingsPath}?error=${encodeURIComponent(parsed.error.issues[0].message)}`,
    );
  }

  const { id: propertyId, ...changes } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("properties")
    .update(changes)
    .eq("id", propertyId)
    .select("id");
  if (error || !data || data.length === 0) {
    redirect(
      `${settingsPath}?error=${encodeURIComponent(
        error?.message ?? "Could not save — you need owner or manager access.",
      )}`,
    );
  }

  revalidatePath(`/properties/${propertyId}`);
  revalidatePath("/properties");
  revalidatePath("/dashboard");
  redirect(`${settingsPath}?saved=1`);
}

/** Delete a property (settings danger zone; RLS: owner|manager). */
export async function deleteProperty(formData: FormData): Promise<void> {
  const id = formText(formData, "id") ?? "";

  if (!isSupabaseConfigured()) {
    redirect(
      `/properties/${id}/settings?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`,
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("properties")
    .delete()
    .eq("id", id)
    .select("id");
  if (error || !data || data.length === 0) {
    redirect(
      `/properties/${id}/settings?error=${encodeURIComponent(
        error?.message ?? "Could not delete — you need owner or manager access.",
      )}`,
    );
  }

  revalidatePath("/properties");
  revalidatePath("/dashboard");
  redirect("/properties");
}

/** Anything still needing somebody to do something about it. */
const LIVE_REQUEST_STATUSES = ["open", "assigned", "in_progress"] as const;

/**
 * Properties where the caller is owner|manager, with everything the dashboard
 * card draws: member count, live maintenance count, and the property's own
 * rooms or units — which is what the card's floor plan is generated from.
 *
 * One round trip. The embedded filters narrow the counted rows rather than the
 * properties (PostgREST filters an embedded resource in place), and every
 * embed is still RLS-scoped: an owner|manager can read their own members,
 * rooms, units and requests, and nobody else's.
 */
export async function listManagedProperties(): Promise<ManagedProperty[]> {
  if (!isSupabaseConfigured()) return [];

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data: memberships } = await supabase
    .from("property_members")
    .select("property_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .in("role", ["owner", "manager"]);
  const ids = (memberships ?? []).map((m) => m.property_id);
  if (ids.length === 0) return [];

  const { data, error } = await supabase
    .from("properties")
    .select(
      "*, property_members(count), maintenance_requests(count), rooms(name), units(name)",
    )
    .in("id", ids)
    .eq("property_members.status", "active")
    .in("maintenance_requests.status", LIVE_REQUEST_STATUSES)
    // Name order, so a property's plan is the same drawing on every render.
    .order("name", { referencedTable: "rooms", ascending: true })
    .order("name", { referencedTable: "units", ascending: true })
    .order("created_at", { ascending: true });
  if (error || !data) return [];

  return data.map(
    ({ property_members, maintenance_requests, rooms, units, ...property }) => {
      const named = (rows: unknown): string[] =>
        (rows as Array<{ name: string | null }> | null)
          ?.map((row) => row.name)
          .filter((name): name is string => Boolean(name)) ?? [];

      return {
        ...property,
        member_count:
          (property_members as unknown as Array<{ count: number }>)[0]?.count ??
          0,
        open_request_count:
          (maintenance_requests as unknown as Array<{ count: number }>)[0]
            ?.count ?? 0,
        part_names: property.mode === "rental" ? named(units) : named(rooms),
      };
    },
  );
}
