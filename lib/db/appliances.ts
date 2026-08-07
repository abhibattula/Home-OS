"use server";
/**
 * Appliance, warranty and maintenance-schedule server actions (T033, FR-011)
 * — the caller's RLS-scoped client throughout.
 *
 * Visibility (0005_assets_docs_money.sql): every active member may READ the
 * inventory and the upkeep schedule — a tenant should be able to look up the
 * boiler model without asking — while every WRITE is owner|manager. A denied
 * write surfaces as "no rows affected" rather than an error, so it is reported
 * as a permissions message.
 *
 * Warranties carry no property_id: RLS resolves the property through
 * `private.appliance_property_id(appliance_id)`. The forms therefore pass the
 * property id purely so this module knows which paths to revalidate.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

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
  applianceCreate,
  applianceUpdate,
  maintenanceScheduleCreate,
  maintenanceScheduleUpdate,
  warrantyCreate,
  warrantyUpdate,
} from "@/lib/validators/appliance";

export interface ApplianceWithWarranties extends Tables<"appliances"> {
  warranties: Tables<"warranties">[];
  room: Pick<Tables<"rooms">, "id" | "name"> | null;
  unit: Pick<Tables<"units">, "id" | "name"> | null;
}

export interface ApplianceDetail extends ApplianceWithWarranties {
  maintenance_schedules: Tables<"maintenance_schedules">[];
  manual: Pick<Tables<"documents">, "id" | "title"> | null;
}

const NO_ACCESS = "You need owner or manager access to change appliances.";

const LIST_SELECT =
  "*, warranties(*), room:rooms(id, name), unit:units(id, name)";
const DETAIL_SELECT = `${LIST_SELECT}, maintenance_schedules(*), manual:documents(id, title)`;

function revalidateAppliances(propertyId: string, applianceId?: string): void {
  revalidatePath(`/properties/${propertyId}/appliances`);
  revalidatePath(`/properties/${propertyId}`);
  if (applianceId) {
    revalidatePath(`/properties/${propertyId}/appliances/${applianceId}`);
  }
}

/** Soonest expiry first, open-ended cover last — how every list reads. */
function sortWarranties(
  warranties: Tables<"warranties">[],
): Tables<"warranties">[] {
  return [...warranties].sort((a, b) => {
    if (a.expires_on === b.expires_on) return a.provider.localeCompare(b.provider);
    if (!a.expires_on) return 1;
    if (!b.expires_on) return -1;
    return a.expires_on.localeCompare(b.expires_on);
  });
}

function parseApplianceFields(formData: FormData) {
  return {
    name: formData.get("name"),
    brand: formOptionalString(formData, "brand"),
    model_number: formOptionalString(formData, "model_number"),
    serial_number: formOptionalString(formData, "serial_number"),
    purchase_date: formOptionalString(formData, "purchase_date"),
    purchase_price_cents: formOptionalCents(
      formData,
      "purchase_price",
      "Purchase price",
    ),
    expected_lifespan_years: formOptionalNumber(
      formData,
      "expected_lifespan_years",
      "Expected life",
    ),
    room_id: formOptionalString(formData, "room_id"),
    unit_id: formOptionalString(formData, "unit_id"),
    manual_document_id: formOptionalString(formData, "manual_document_id"),
  };
}

function parseWarrantyFields(formData: FormData) {
  return {
    provider: formData.get("provider"),
    policy_number: formOptionalString(formData, "policy_number"),
    starts_on: formOptionalString(formData, "starts_on"),
    expires_on: formOptionalString(formData, "expires_on"),
    coverage: { notes: formData.get("coverage_notes") },
    document_id: formOptionalString(formData, "document_id"),
  };
}

function parseScheduleFields(formData: FormData) {
  return {
    title: formData.get("title"),
    recurrence: formString(formData, "recurrence") || undefined,
    next_due_on: formString(formData, "next_due_on"),
    appliance_id: formOptionalString(formData, "appliance_id"),
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** Every appliance of the property, newest purchase first, warranties attached. */
export async function listAppliances(
  propertyId: string,
): Promise<ApplianceWithWarranties[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("appliances")
    .select(LIST_SELECT)
    .eq("property_id", propertyId)
    .order("name", { ascending: true });
  if (error || !data) return [];

  return (data as unknown as ApplianceWithWarranties[]).map((appliance) => ({
    ...appliance,
    warranties: sortWarranties(appliance.warranties),
  }));
}

/** One appliance with warranties, schedules and its manual, or null. */
export async function getAppliance(
  applianceId: string,
): Promise<ApplianceDetail | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("appliances")
    .select(DETAIL_SELECT)
    .eq("id", applianceId)
    .maybeSingle();
  if (error || !data) return null;

  const appliance = data as unknown as ApplianceDetail;
  return {
    ...appliance,
    warranties: sortWarranties(appliance.warranties),
    maintenance_schedules: [...appliance.maintenance_schedules].sort((a, b) =>
      a.next_due_on.localeCompare(b.next_due_on),
    ),
  };
}

/** Property-wide upkeep schedule, soonest due first. */
export async function listMaintenanceSchedules(
  propertyId: string,
): Promise<Tables<"maintenance_schedules">[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("maintenance_schedules")
    .select("*")
    .eq("property_id", propertyId)
    .order("next_due_on", { ascending: true });
  if (error || !data) return [];
  return data;
}

// ---------------------------------------------------------------------------
// Appliances
// ---------------------------------------------------------------------------

export async function createAppliance(
  formData: FormData,
): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const parsed = applianceCreate.safeParse({
      propertyId: formString(formData, "propertyId"),
      ...parseApplianceFields(formData),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const { propertyId: property_id, ...appliance } = parsed.data;
    const supabase = await createClient();
    const { error } = await supabase
      .from("appliances")
      .insert({ ...appliance, property_id });
    if (error) {
      return { error: error.code === "42501" ? NO_ACCESS : error.message };
    }

    revalidateAppliances(property_id);
    return { ok: true };
  });
}

export async function updateAppliance(
  formData: FormData,
): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const propertyId = formString(formData, "propertyId");
    const parsed = applianceUpdate.safeParse({
      id: formString(formData, "id"),
      ...parseApplianceFields(formData),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const { id, ...changes } = parsed.data;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("appliances")
      .update(changes)
      .eq("id", id)
      .select("id");
    if (error || !data || data.length === 0) {
      return { error: error?.message ?? NO_ACCESS };
    }

    revalidateAppliances(propertyId, id);
    return { ok: true };
  });
}

/**
 * Delete an appliance. Its warranties and schedules cascade, so this always
 * lands back on the list rather than a detail page that no longer exists.
 */
export async function deleteAppliance(formData: FormData): Promise<void> {
  const propertyId = formString(formData, "propertyId");
  const listPath = `/properties/${propertyId}/appliances`;

  if (!isSupabaseConfigured()) {
    redirect(
      `${listPath}?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`,
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("appliances")
    .delete()
    .eq("id", formString(formData, "id"))
    .select("id");
  if (error || !data || data.length === 0) {
    redirect(
      `${listPath}?error=${encodeURIComponent(error?.message ?? NO_ACCESS)}`,
    );
  }

  revalidateAppliances(propertyId);
  redirect(listPath);
}

// ---------------------------------------------------------------------------
// Warranties
// ---------------------------------------------------------------------------

export async function createWarranty(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const parsed = warrantyCreate.safeParse({
    applianceId: formString(formData, "applianceId"),
    ...parseWarrantyFields(formData),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const { applianceId, ...warranty } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("warranties")
    .insert({ ...warranty, appliance_id: applianceId });
  if (error) {
    return { error: error.code === "42501" ? NO_ACCESS : error.message };
  }

  revalidateAppliances(propertyId, applianceId);
  return { ok: true };
}

export async function updateWarranty(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const applianceId = formString(formData, "applianceId");
  const parsed = warrantyUpdate.safeParse({
    id: formString(formData, "id"),
    ...parseWarrantyFields(formData),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const { id, ...changes } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("warranties")
    .update(changes)
    .eq("id", id)
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? NO_ACCESS };
  }

  revalidateAppliances(propertyId, applianceId);
  return { ok: true };
}

export async function deleteWarranty(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const applianceId = formString(formData, "applianceId");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("warranties")
    .delete()
    .eq("id", formString(formData, "id"))
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? NO_ACCESS };
  }

  revalidateAppliances(propertyId, applianceId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Maintenance schedules
// ---------------------------------------------------------------------------

export async function createMaintenanceSchedule(
  formData: FormData,
): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const parsed = maintenanceScheduleCreate.safeParse({
    propertyId: formString(formData, "propertyId"),
    ...parseScheduleFields(formData),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const { propertyId: property_id, ...schedule } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("maintenance_schedules")
    .insert({ ...schedule, property_id });
  if (error) {
    return { error: error.code === "42501" ? NO_ACCESS : error.message };
  }

  revalidateAppliances(property_id, schedule.appliance_id ?? undefined);
  return { ok: true };
}

export async function updateMaintenanceSchedule(
  formData: FormData,
): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const parsed = maintenanceScheduleUpdate.safeParse({
    id: formString(formData, "id"),
    ...parseScheduleFields(formData),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const { id, ...changes } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("maintenance_schedules")
    .update(changes)
    .eq("id", id)
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? NO_ACCESS };
  }

  revalidateAppliances(propertyId, changes.appliance_id ?? undefined);
  return { ok: true };
}

export async function deleteMaintenanceSchedule(
  formData: FormData,
): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const applianceId = formOptionalString(formData, "applianceId");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("maintenance_schedules")
    .delete()
    .eq("id", formString(formData, "id"))
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? NO_ACCESS };
  }

  revalidateAppliances(propertyId, applianceId ?? undefined);
  return { ok: true };
}
