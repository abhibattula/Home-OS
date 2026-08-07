/**
 * Validator unit tests (T025/T031/T032): property, invitation, structure and
 * lease schemas.
 */
import { describe, expect, it } from "vitest";

import {
  INVITATION_MAX_EXPIRY_DAYS,
  invitationCreate,
  invitationExpiryDate,
} from "@/lib/validators/invitation";
import {
  canTransitionLease,
  leaseCreate,
  parseLeasePolicies,
} from "@/lib/validators/lease";
import { propertyCreate, propertyUpdate } from "@/lib/validators/property";
import { roomCreate, unitCreate } from "@/lib/validators/structure";

const PROPERTY_ID = "6f9b6f0a-4a4e-4d3b-9a3e-2f1c8d7e6a5b";
const UNIT_ID = "0d9b2c4e-8f13-47a6-9b1d-3e5a7c9f1b2d";

describe("propertyCreate", () => {
  it("accepts a minimal home property", () => {
    const result = propertyCreate.safeParse({ name: "Maple House", mode: "home" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.mode).toBe("home");
      expect(result.data.address_line1).toBeNull();
    }
  });

  it("accepts a rental with a full address and trims text", () => {
    const result = propertyCreate.safeParse({
      name: "  Birchwood Duplex  ",
      mode: "rental",
      address_line1: "12 Birch Ln",
      address_line2: "",
      city: "Portland",
      state: "OR",
      postal_code: "97201",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("Birchwood Duplex");
      // Empty strings normalize to null so the DB stays clean.
      expect(result.data.address_line2).toBeNull();
    }
  });

  it("rejects a mode outside the enum (FR-002: home | rental only)", () => {
    expect(
      propertyCreate.safeParse({ name: "Barn", mode: "farm" }).success,
    ).toBe(false);
  });

  it("rejects a missing or blank name", () => {
    expect(propertyCreate.safeParse({ mode: "home" }).success).toBe(false);
    expect(
      propertyCreate.safeParse({ name: "   ", mode: "home" }).success,
    ).toBe(false);
  });

  it("rejects names above 120 characters", () => {
    expect(
      propertyCreate.safeParse({ name: "x".repeat(121), mode: "home" }).success,
    ).toBe(false);
  });
});

describe("propertyUpdate", () => {
  it("requires a uuid id and allows partial fields", () => {
    expect(
      propertyUpdate.safeParse({ id: PROPERTY_ID, name: "Renamed" }).success,
    ).toBe(true);
    expect(
      propertyUpdate.safeParse({ id: "not-a-uuid", name: "Renamed" }).success,
    ).toBe(false);
  });
});

describe("invitationCreate", () => {
  const base = {
    propertyId: PROPERTY_ID,
    email: "tenant@example.com",
    role: "family" as const,
  };

  it("accepts manager, family, and contractor invitations without a unit", () => {
    for (const role of ["manager", "family", "contractor"] as const) {
      const result = invitationCreate.safeParse({ ...base, role });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.unitId).toBeNull();
        expect(result.data.expiresInDays).toBe(INVITATION_MAX_EXPIRY_DAYS);
      }
    }
  });

  it("rejects invalid email addresses (FR-003)", () => {
    expect(
      invitationCreate.safeParse({ ...base, email: "not-an-email" }).success,
    ).toBe(false);
    expect(invitationCreate.safeParse({ ...base, email: "" }).success).toBe(
      false,
    );
  });

  it("never allows inviting an owner", () => {
    expect(invitationCreate.safeParse({ ...base, role: "owner" }).success).toBe(
      false,
    );
  });

  // A tenant's entire RLS scope is property_members.unit_id, so the schema
  // refuses a tenant invitation that would leave it null (data-model.md).
  it("rejects a tenant invitation without a unit", () => {
    const result = invitationCreate.safeParse({ ...base, role: "tenant" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(["unitId"]);
    }
  });

  it("accepts a tenant invitation with a unit", () => {
    expect(
      invitationCreate.safeParse({ ...base, role: "tenant", unitId: UNIT_ID })
        .success,
    ).toBe(true);
  });

  it("caps the expiry window at 14 days and floors it at 1", () => {
    expect(
      invitationCreate.safeParse({ ...base, expiresInDays: 14 }).success,
    ).toBe(true);
    expect(
      invitationCreate.safeParse({ ...base, expiresInDays: 15 }).success,
    ).toBe(false);
    expect(
      invitationCreate.safeParse({ ...base, expiresInDays: 0 }).success,
    ).toBe(false);
  });
});

describe("invitationExpiryDate", () => {
  const now = new Date("2026-08-06T12:00:00.000Z");

  it("defaults to 14 days from now", () => {
    expect(invitationExpiryDate(undefined, now)).toBe(
      "2026-08-20T12:00:00.000Z",
    );
  });

  it("honors shorter windows", () => {
    expect(invitationExpiryDate(3, now)).toBe("2026-08-09T12:00:00.000Z");
  });

  it("clamps beyond-cap and below-floor values into the window", () => {
    expect(invitationExpiryDate(45, now)).toBe("2026-08-20T12:00:00.000Z");
    expect(invitationExpiryDate(0, now)).toBe("2026-08-07T12:00:00.000Z");
  });
});

describe("unitCreate", () => {
  const base = { propertyId: PROPERTY_ID, name: "Unit 2B" };

  it("accepts a name-only unit and nulls the optional numbers", () => {
    const result = unitCreate.safeParse(base);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.bedrooms).toBeNull();
      expect(result.data.bathrooms).toBeNull();
      expect(result.data.sqft).toBeNull();
      expect(result.data.market_rent_cents).toBeNull();
    }
  });

  it("accepts half-baths but not finer decimals (numeric(4,1))", () => {
    expect(unitCreate.safeParse({ ...base, bathrooms: 2.5 }).success).toBe(true);
    expect(unitCreate.safeParse({ ...base, bathrooms: 1.25 }).success).toBe(
      false,
    );
  });

  it("rejects fractional bedrooms and negative measurements", () => {
    expect(unitCreate.safeParse({ ...base, bedrooms: 1.5 }).success).toBe(false);
    expect(unitCreate.safeParse({ ...base, sqft: -1 }).success).toBe(false);
    expect(unitCreate.safeParse({ ...base, bathrooms: -1 }).success).toBe(false);
  });

  it("keeps market rent as integer cents and allows zero", () => {
    const result = unitCreate.safeParse({ ...base, market_rent_cents: 0 });
    expect(result.success).toBe(true);
    expect(
      unitCreate.safeParse({ ...base, market_rent_cents: 1850.5 }).success,
    ).toBe(false);
  });
});

describe("roomCreate", () => {
  it("normalizes a blank room type to null", () => {
    const result = roomCreate.safeParse({
      propertyId: PROPERTY_ID,
      name: "  Garage  ",
      room_type: "",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("Garage");
      expect(result.data.room_type).toBeNull();
    }
  });
});

describe("leaseCreate", () => {
  const base = {
    propertyId: PROPERTY_ID,
    unitId: UNIT_ID,
    start_date: "2026-01-01",
    end_date: "2026-12-31",
    rent_amount_cents: 185000,
    rent_due_day: 1,
    deposit_cents: 185000,
    late_fee_cents: 5000,
    late_fee_grace_days: 5,
    notice_period_days: 30,
    policies: { pets_allowed: true, smoking_allowed: false },
    tenants: [{ display_name: "Alex Marlow", is_primary: true }],
  };

  it("accepts a full lease and defaults the status to draft", () => {
    const result = leaseCreate.safeParse(base);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBe("draft");
      expect(result.data.policies.utilities_included).toBeNull();
      expect(result.data.tenants[0].email).toBeNull();
    }
  });

  it("requires the end date to be after the start date (FR-009)", () => {
    expect(
      leaseCreate.safeParse({ ...base, end_date: "2025-12-31" }).success,
    ).toBe(false);
    expect(
      leaseCreate.safeParse({ ...base, end_date: base.start_date }).success,
    ).toBe(false);
  });

  it("keeps rent_due_day inside 1–31", () => {
    expect(leaseCreate.safeParse({ ...base, rent_due_day: 0 }).success).toBe(
      false,
    );
    expect(leaseCreate.safeParse({ ...base, rent_due_day: 32 }).success).toBe(
      false,
    );
    expect(leaseCreate.safeParse({ ...base, rent_due_day: 31 }).success).toBe(
      true,
    );
  });

  it("allows an occupant with no account and no email", () => {
    const result = leaseCreate.safeParse({
      ...base,
      tenants: [{ display_name: "Jordan Pike" }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.tenants[0].is_primary).toBe(false);
    }
  });

  it("refuses two primary occupants", () => {
    expect(
      leaseCreate.safeParse({
        ...base,
        tenants: [
          { display_name: "Alex Marlow", is_primary: true },
          { display_name: "Jordan Pike", is_primary: true },
        ],
      }).success,
    ).toBe(false);
  });

  it("rejects money that is not integer cents", () => {
    expect(
      leaseCreate.safeParse({ ...base, rent_amount_cents: 1850.5 }).success,
    ).toBe(false);
    expect(
      leaseCreate.safeParse({ ...base, deposit_cents: -1 }).success,
    ).toBe(false);
  });
});

describe("parseLeasePolicies", () => {
  it("fills the defaults for a lease stored with empty policies", () => {
    expect(parseLeasePolicies({})).toEqual({
      pets_allowed: false,
      smoking_allowed: false,
      utilities_included: null,
      notes: null,
    });
    expect(parseLeasePolicies(null).pets_allowed).toBe(false);
  });

  it("reads back what was stored", () => {
    expect(
      parseLeasePolicies({
        pets_allowed: true,
        smoking_allowed: false,
        utilities_included: "Water, trash",
        notes: "Quiet hours after 10pm",
      }).utilities_included,
    ).toBe("Water, trash");
  });
});

describe("canTransitionLease", () => {
  it("walks draft → active → ended", () => {
    expect(canTransitionLease("draft", "active")).toBe(true);
    expect(canTransitionLease("active", "ended")).toBe(true);
    expect(canTransitionLease("active", "renewed")).toBe(true);
  });

  it("refuses to skip or reverse the lifecycle", () => {
    expect(canTransitionLease("draft", "ended")).toBe(false);
    expect(canTransitionLease("active", "draft")).toBe(false);
    expect(canTransitionLease("ended", "active")).toBe(false);
    expect(canTransitionLease("renewed", "active")).toBe(false);
  });
});
