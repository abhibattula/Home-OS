"use server";
/**
 * Lease server actions (T032, FR-009/FR-010) — the caller's RLS-scoped client
 * throughout.
 *
 * Visibility (0004_structure.sql, deliberately tighter than the generic member
 * rule): owner|manager see every lease of the property; a tenant sees only the
 * leases on the unit their membership is pinned to; family and contractor see
 * none at all. Writes are owner|manager only, and the financial columns carry
 * an extra BEFORE UPDATE guard in the database.
 *
 * The one error worth translating is 23P01 — `leases_no_overlapping_active`
 * firing because a unit would end up with two overlapping ACTIVE leases. Only
 * the database can know that, so the friendly sentence lives here.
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
  formBoolean,
  formCents,
  formNumber,
  formString,
  withFormErrors,
  type ActionState,
} from "@/lib/utils/form";
import {
  canTransitionLease,
  leaseCreate,
  leaseTransition,
  leaseUpdate,
  type LeaseTenantInput,
} from "@/lib/validators/lease";

export interface LeaseWithTenants extends Tables<"leases"> {
  lease_tenants: Tables<"lease_tenants">[];
}

export interface LeaseDetail extends LeaseWithTenants {
  unit: Pick<Tables<"units">, "id" | "name"> | null;
}

/** One unit and every lease recorded against it, newest term first. */
export interface UnitLeaseGroup {
  unit: Tables<"units">;
  leases: LeaseWithTenants[];
}

const OVERLAP_MESSAGE =
  "This unit already has an active lease covering those dates.";
const NO_ACCESS = "You need owner or manager access to change leases.";

/** Postgres 23P01 = exclusion_violation — the no-overlapping-leases rule. */
function leaseErrorMessage(
  error: { code?: string; message: string } | null,
  fallback: string,
): string {
  if (!error) return fallback;
  if (error.code === "23P01") return OVERLAP_MESSAGE;
  if (error.code === "42501") return NO_ACCESS;
  return error.message || fallback;
}

function revalidateLeases(propertyId: string, leaseId?: string): void {
  revalidatePath(`/properties/${propertyId}/leases`);
  revalidatePath(`/properties/${propertyId}`);
  if (leaseId) {
    revalidatePath(`/properties/${propertyId}/leases/${leaseId}`);
  }
}

/** Primary first, then alphabetical — the order every screen renders in. */
function sortTenants(
  tenants: Tables<"lease_tenants">[],
): Tables<"lease_tenants">[] {
  return [...tenants].sort((a, b) => {
    if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
    return a.display_name.localeCompare(b.display_name);
  });
}

/**
 * Occupant rows out of the repeating dialog fields. Blank names are dropped
 * (the dialog always renders one empty row), and if the chosen primary was one
 * of those blanks the first survivor is promoted so a lease never ends up
 * without a primary tenant.
 */
function parseTenants(formData: FormData): LeaseTenantInput[] {
  const names = formData.getAll("tenant_name").map(String);
  const emails = formData.getAll("tenant_email").map(String);
  const primaryRaw = formData.get("tenant_primary");
  const primaryIndex =
    typeof primaryRaw === "string" ? Number.parseInt(primaryRaw, 10) : -1;

  const tenants = names
    .map((name, index) => ({
      display_name: name.trim(),
      email: (emails[index] ?? "").trim() || null,
      is_primary: index === primaryIndex,
    }))
    .filter((tenant) => tenant.display_name !== "");

  if (tenants.length > 0 && !tenants.some((tenant) => tenant.is_primary)) {
    tenants[0].is_primary = true;
  }
  return tenants;
}

/** The scalar half of the lease form, shared by create and update. */
function parseLeaseFields(formData: FormData) {
  return {
    unitId: formString(formData, "unitId"),
    start_date: formString(formData, "start_date"),
    end_date: formString(formData, "end_date"),
    rent_amount_cents: formCents(formData, "rent_amount", "Rent"),
    rent_due_day: formNumber(formData, "rent_due_day", "Rent due day", 1),
    deposit_cents: formCents(formData, "deposit", "Deposit"),
    late_fee_cents: formCents(formData, "late_fee", "Late fee"),
    late_fee_grace_days: formNumber(
      formData,
      "late_fee_grace_days",
      "Grace period",
      0,
    ),
    notice_period_days: formNumber(
      formData,
      "notice_period_days",
      "Notice period",
      30,
    ),
    policies: {
      pets_allowed: formBoolean(formData, "pets_allowed"),
      smoking_allowed: formBoolean(formData, "smoking_allowed"),
      utilities_included: formData.get("utilities_included"),
      notes: formData.get("policy_notes"),
    },
    tenants: parseTenants(formData),
  };
}

async function replaceTenants(
  leaseId: string,
  tenants: LeaseTenantInput[],
): Promise<string | null> {
  const supabase = await createClient();
  const { error: deleteError } = await supabase
    .from("lease_tenants")
    .delete()
    .eq("lease_id", leaseId);
  if (deleteError) return deleteError.message;

  if (tenants.length === 0) return null;
  const { error: insertError } = await supabase.from("lease_tenants").insert(
    tenants.map((tenant) => ({
      lease_id: leaseId,
      display_name: tenant.display_name,
      email: tenant.email,
      is_primary: tenant.is_primary,
    })),
  );
  return insertError?.message ?? null;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * Every unit of the property with its leases attached. Units with no lease
 * still come back (the list is "what is rented and what is not").
 */
export async function listLeasesByUnit(
  propertyId: string,
): Promise<UnitLeaseGroup[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();

  const [{ data: units }, { data: leases }] = await Promise.all([
    supabase
      .from("units")
      .select("*")
      .eq("property_id", propertyId)
      .order("name", { ascending: true }),
    supabase
      .from("leases")
      .select("*, lease_tenants(*)")
      .eq("property_id", propertyId)
      .order("start_date", { ascending: false }),
  ]);

  const byUnit = new Map<string, LeaseWithTenants[]>();
  for (const lease of (leases ?? []) as LeaseWithTenants[]) {
    const bucket = byUnit.get(lease.unit_id) ?? [];
    bucket.push({ ...lease, lease_tenants: sortTenants(lease.lease_tenants) });
    byUnit.set(lease.unit_id, bucket);
  }

  return (units ?? []).map((unit) => ({
    unit,
    leases: byUnit.get(unit.id) ?? [],
  }));
}

/** One lease with its unit and occupants, or null when RLS hides it. */
export async function getLease(leaseId: string): Promise<LeaseDetail | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leases")
    .select("*, unit:units(id, name), lease_tenants(*)")
    .eq("id", leaseId)
    .maybeSingle();
  if (error || !data) return null;

  const lease = data as unknown as LeaseDetail;
  return { ...lease, lease_tenants: sortTenants(lease.lease_tenants) };
}

/**
 * The leases a portal tenant may see: their own unit's, newest term first.
 * RLS returns nothing for family/contractor, so this is safe to call for any
 * portal role.
 */
export async function listLeasesForUnit(
  propertyId: string,
  unitId: string,
): Promise<LeaseDetail[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leases")
    .select("*, unit:units(id, name), lease_tenants(*)")
    .eq("property_id", propertyId)
    .eq("unit_id", unitId)
    .order("start_date", { ascending: false });
  if (error || !data) return [];

  return (data as unknown as LeaseDetail[]).map((lease) => ({
    ...lease,
    lease_tenants: sortTenants(lease.lease_tenants),
  }));
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export async function createLease(formData: FormData): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const propertyId = formString(formData, "propertyId");
    const parsed = leaseCreate.safeParse({
      propertyId,
      status: formString(formData, "status") || undefined,
      ...parseLeaseFields(formData),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const { propertyId: property_id, unitId, tenants, ...lease } = parsed.data;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("leases")
      .insert({ ...lease, property_id, unit_id: unitId })
      .select("id")
      .single();
    if (error || !data) {
      return { error: leaseErrorMessage(error, "Could not create the lease.") };
    }

    const tenantError = await replaceTenants(data.id, tenants);
    if (tenantError) {
      return { error: tenantError };
    }

    revalidateLeases(property_id, data.id);
    return { ok: true };
  });
}

export async function updateLease(formData: FormData): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const propertyId = formString(formData, "propertyId");
    const parsed = leaseUpdate.safeParse({
      id: formString(formData, "id"),
      ...parseLeaseFields(formData),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const { id, unitId, tenants, ...changes } = parsed.data;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("leases")
      .update({ ...changes, ...(unitId ? { unit_id: unitId } : {}) })
      .eq("id", id)
      .select("id");
    if (error || !data || data.length === 0) {
      return { error: leaseErrorMessage(error, NO_ACCESS) };
    }

    const tenantError = await replaceTenants(id, tenants ?? []);
    if (tenantError) {
      return { error: tenantError };
    }

    revalidateLeases(propertyId, id);
    return { ok: true };
  });
}

/** draft → active → ended (or renewed); anything else is rejected here. */
export async function transitionLease(
  formData: FormData,
): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const parsed = leaseTransition.safeParse({
    id: formString(formData, "id"),
    status: formString(formData, "status"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { data: current } = await supabase
    .from("leases")
    .select("status")
    .eq("id", parsed.data.id)
    .maybeSingle();
  if (!current) {
    return { error: "That lease is no longer available." };
  }

  const from = current.status;
  if (!canTransitionLease(from, parsed.data.status)) {
    return {
      error: `A ${from} lease cannot become ${parsed.data.status}.`,
    };
  }

  const { data, error } = await supabase
    .from("leases")
    .update({ status: parsed.data.status })
    .eq("id", parsed.data.id)
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: leaseErrorMessage(error, NO_ACCESS) };
  }

  revalidateLeases(propertyId, parsed.data.id);
  return { ok: true };
}

/** Delete a lease (its occupants cascade). Redirects back to the list. */
export async function deleteLease(formData: FormData): Promise<void> {
  const propertyId = formString(formData, "propertyId");
  const leasesPath = `/properties/${propertyId}/leases`;

  if (!isSupabaseConfigured()) {
    redirect(
      `${leasesPath}?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`,
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leases")
    .delete()
    .eq("id", formString(formData, "id"))
    .select("id");
  if (error || !data || data.length === 0) {
    redirect(
      `${leasesPath}?error=${encodeURIComponent(
        leaseErrorMessage(error, NO_ACCESS),
      )}`,
    );
  }

  revalidateLeases(propertyId);
  redirect(leasesPath);
}
