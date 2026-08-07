"use server";
/**
 * Unit + room server actions (T031, FR-008) — all through the caller's
 * RLS-scoped client. Reads are open to any active member
 * (`units_select_member` / `rooms_select_member`); writes are owner|manager
 * only, so a denial surfaces as "no rows affected" rather than an error, and
 * is reported as a permissions message.
 */
import { revalidatePath } from "next/cache";

import type { Tables } from "@/lib/db";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import {
  formOptionalCents,
  formOptionalNumber,
  formOptionalString,
  formString,
  withFormErrors,
  type ActionState,
} from "@/lib/utils/form";
import {
  roomCreate,
  roomUpdate,
  unitCreate,
  unitUpdate,
} from "@/lib/validators/structure";

const NO_ACCESS = "You need owner or manager access to change the structure.";

/** Structure changes ripple into the leases list and the invite unit picker. */
function revalidateStructure(propertyId: string): void {
  revalidatePath(`/properties/${propertyId}`);
  revalidatePath(`/properties/${propertyId}/units`);
  revalidatePath(`/properties/${propertyId}/rooms`);
  revalidatePath(`/properties/${propertyId}/leases`);
  revalidatePath(`/properties/${propertyId}/settings`);
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** Units of a property, name-ordered. Any active member may read them. */
export async function listUnits(
  propertyId: string,
): Promise<Tables<"units">[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("units")
    .select("*")
    .eq("property_id", propertyId)
    .order("name", { ascending: true });
  if (error || !data) return [];
  return data;
}

/** Rooms of a property, name-ordered. */
export async function listRooms(
  propertyId: string,
): Promise<Tables<"rooms">[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("rooms")
    .select("*")
    .eq("property_id", propertyId)
    .order("name", { ascending: true });
  if (error || !data) return [];
  return data;
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

export async function createUnit(formData: FormData): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const propertyId = formString(formData, "propertyId");
    const parsed = unitCreate.safeParse({
      propertyId,
      name: formData.get("name"),
      bedrooms: formOptionalNumber(formData, "bedrooms", "Bedrooms"),
      bathrooms: formOptionalNumber(formData, "bathrooms", "Bathrooms"),
      sqft: formOptionalNumber(formData, "sqft", "Square footage"),
      market_rent_cents: formOptionalCents(
        formData,
        "market_rent",
        "Market rent",
      ),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const { propertyId: property_id, ...unit } = parsed.data;
    const supabase = await createClient();
    const { error } = await supabase
      .from("units")
      .insert({ ...unit, property_id });
    if (error) {
      return { error: error.code === "42501" ? NO_ACCESS : error.message };
    }

    revalidateStructure(property_id);
    return { ok: true };
  });
}

export async function updateUnit(formData: FormData): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const propertyId = formString(formData, "propertyId");
    const parsed = unitUpdate.safeParse({
      id: formString(formData, "id"),
      name: formData.get("name"),
      bedrooms: formOptionalNumber(formData, "bedrooms", "Bedrooms"),
      bathrooms: formOptionalNumber(formData, "bathrooms", "Bathrooms"),
      sqft: formOptionalNumber(formData, "sqft", "Square footage"),
      market_rent_cents: formOptionalCents(
        formData,
        "market_rent",
        "Market rent",
      ),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const { id, ...changes } = parsed.data;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("units")
      .update(changes)
      .eq("id", id)
      .select("id");
    if (error || !data || data.length === 0) {
      return { error: error?.message ?? NO_ACCESS };
    }

    revalidateStructure(propertyId);
    return { ok: true };
  });
}

/** Deleting a unit cascades its leases; memberships fall back to unscoped. */
export async function deleteUnit(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("units")
    .delete()
    .eq("id", formString(formData, "id"))
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? NO_ACCESS };
  }

  revalidateStructure(propertyId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

export async function createRoom(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const parsed = roomCreate.safeParse({
    propertyId,
    name: formData.get("name"),
    room_type: formOptionalString(formData, "room_type"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const { propertyId: property_id, ...room } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("rooms").insert({ ...room, property_id });
  if (error) {
    return { error: error.code === "42501" ? NO_ACCESS : error.message };
  }

  revalidateStructure(property_id);
  return { ok: true };
}

export async function updateRoom(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const parsed = roomUpdate.safeParse({
    id: formString(formData, "id"),
    name: formData.get("name"),
    room_type: formOptionalString(formData, "room_type"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const { id, ...changes } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("rooms")
    .update(changes)
    .eq("id", id)
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? NO_ACCESS };
  }

  revalidateStructure(propertyId);
  return { ok: true };
}

export async function deleteRoom(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("rooms")
    .delete()
    .eq("id", formString(formData, "id"))
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? NO_ACCESS };
  }

  revalidateStructure(propertyId);
  return { ok: true };
}
