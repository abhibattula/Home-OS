/**
 * Shared Zod primitives (T015) — the base vocabulary for every form AND every
 * assistant tool input (Constitution: validators are shared, never duplicated).
 *
 * Conventions (data-model.md §Validation rules):
 *   - money is positive integer cents
 *   - dates are ISO strings (YYYY-MM-DD / RFC 3339 datetimes)
 *   - enums mirror the DB enums exactly (built from lib/db Constants so drift
 *     is a compile error)
 */
import { z } from "zod";

import { Constants } from "@/lib/db/database.types";

// ---------------------------------------------------------------------------
// Scalars
// ---------------------------------------------------------------------------

/** RFC 4122 UUID (matches Postgres uuid columns). */
export const uuid = z.uuid();

/** Calendar date as `YYYY-MM-DD` (matches Postgres date columns). */
export const isoDate = z.iso.date();

/** Nullable uuid column: blank/absent becomes null rather than "". */
export const optionalUuid = uuid.nullish().transform((value) => value ?? null);

/** Nullable date column: blank/absent becomes null. */
export const optionalIsoDate = isoDate
  .nullish()
  .transform((value) => value ?? null);

/** RFC 3339 datetime with offset (matches Postgres timestamptz columns). */
export const isoDateTime = z.iso.datetime({ offset: true });

/** Money amount in integer cents, strictly positive (amount_cents > 0). */
export const moneyCents = z
  .number()
  .int("money must be integer cents")
  .positive("money must be a positive amount in cents");

/** Money amount in integer cents, zero allowed (deposits, fees). */
export const nonNegativeCents = z
  .number()
  .int("money must be integer cents")
  .nonnegative("money must be zero or a positive amount in cents");

/** Day of month a rent payment is due (1–31, clamped to month length app-side). */
export const dayOfMonth = z.number().int().min(1).max(31);

/** Whole number of days (grace periods, notice periods). */
export const dayCount = z.number().int("days must be a whole number").nonnegative("days cannot be negative");

/**
 * Optional free-text column: trims, treats empty as null, caps length.
 * Every nullable `text` column in the schema goes through this so blanks never
 * reach Postgres as empty strings.
 */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullish()
    .transform((value) => value ?? null);

// ---------------------------------------------------------------------------
// Enums — mirrors of the DB enums (source of truth: migrations 0001+,
// mirrored in lib/db/database.types.ts Constants)
// ---------------------------------------------------------------------------

const dbEnums = Constants.public.Enums;

export const propertyMode = z.enum(dbEnums.property_mode);
export const memberRole = z.enum(dbEnums.member_role);
export const memberStatus = z.enum(dbEnums.member_status);
export const leaseStatus = z.enum(dbEnums.lease_status);
export const requestStatus = z.enum(dbEnums.request_status);
export const priority = z.enum(dbEnums.priority);
export const requestCategory = z.enum(dbEnums.request_category);
export const docCategory = z.enum(dbEnums.doc_category);
export const jobStatus = z.enum(dbEnums.job_status);
export const jobType = z.enum(dbEnums.job_type);
export const txnKind = z.enum(dbEnums.txn_kind);
export const threadKind = z.enum(dbEnums.thread_kind);
export const recurrence = z.enum(dbEnums.recurrence);

export type PropertyMode = z.infer<typeof propertyMode>;
export type MemberRole = z.infer<typeof memberRole>;
export type MemberStatus = z.infer<typeof memberStatus>;
export type LeaseStatus = z.infer<typeof leaseStatus>;
export type RequestStatus = z.infer<typeof requestStatus>;
export type Priority = z.infer<typeof priority>;
export type RequestCategory = z.infer<typeof requestCategory>;
export type DocCategory = z.infer<typeof docCategory>;
export type JobStatus = z.infer<typeof jobStatus>;
export type JobType = z.infer<typeof jobType>;
export type TxnKind = z.infer<typeof txnKind>;
export type ThreadKind = z.infer<typeof threadKind>;
export type Recurrence = z.infer<typeof recurrence>;
