/**
 * Validator unit tests (T025): property + invitation schemas.
 */
import { describe, expect, it } from "vitest";

import {
  INVITATION_MAX_EXPIRY_DAYS,
  invitationCreate,
  invitationExpiryDate,
} from "@/lib/validators/invitation";
import { propertyCreate, propertyUpdate } from "@/lib/validators/property";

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

  // Tenant invitations are UI-gated until units exist (TODO(T028)/US2), but
  // the schema already enforces the tenant→unit rule from data-model.md.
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
