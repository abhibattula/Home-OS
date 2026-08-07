/**
 * Typed database helpers over the (hand-authored) generated types.
 *
 * Usage:
 *   import type { Tables, TablesInsert, Enums } from "@/lib/db";
 *   type Property = Tables<"properties">;
 *   type NewInvitation = TablesInsert<"invitations">;
 *   type Role = Enums<"member_role">;
 */
import { Constants, type Database } from "./database.types";

export type { Database, Json } from "./database.types";
export { Constants } from "./database.types";

type PublicSchema = Database["public"];

/** Row type of a public table. */
export type Tables<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Row"];

/** Insert type of a public table. */
export type TablesInsert<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Insert"];

/** Update type of a public table. */
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Update"];

/**
 * Row type of a public view (`calendar_events`). Read-only by construction:
 * a view has no Insert/Update shape here because none of ours is updatable.
 */
export type Views<T extends keyof PublicSchema["Views"]> =
  PublicSchema["Views"][T]["Row"];

/** Union type of a public enum. */
export type Enums<T extends keyof PublicSchema["Enums"]> =
  PublicSchema["Enums"][T];

// ---------------------------------------------------------------------------
// Compile-time drift guards for the hand-authored database.types.ts.
// If either assignment errors, `Constants` and `Database["public"]["Enums"]`
// have drifted apart — fix database.types.ts (and the migrations) first.
// ---------------------------------------------------------------------------

type DbEnums = PublicSchema["Enums"];
type ConstantsEnums = (typeof Constants)["public"]["Enums"];

// Guard 1 — every Constants value is a member of the corresponding DB enum.
const constantsMatchDbEnums: { readonly [K in keyof DbEnums]: readonly DbEnums[K][] } =
  Constants.public.Enums;
void constantsMatchDbEnums;

// Guard 2 — every DB enum value appears in Constants (no missing members).
type EnumCompleteness = {
  [K in keyof DbEnums]: [DbEnums[K]] extends [ConstantsEnums[K][number]]
    ? true
    : false;
};
const constantsCoverDbEnums: EnumCompleteness = {} as {
  [K in keyof DbEnums]: true;
};
void constantsCoverDbEnums;
