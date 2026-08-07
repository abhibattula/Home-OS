/**
 * "Insert these rows; a row that is already there is not an error" (T059).
 *
 * Every exactly-once guarantee in the daily cron is a partial unique index —
 * `tasks (source, source_id, due_on) where source_id is not null` (0005),
 * `expenses (generated_from_id, incurred_on)` and
 * `notifications (user_id, dedupe_key)` (0008). Partial indexes are the right
 * shape for the data (a hand-written task has no provenance to be unique on),
 * but they cannot be named as an ON CONFLICT target through PostgREST:
 * inferring a partial index requires restating its predicate in the statement,
 * which `?on_conflict=` has no way to express, and an inference that misses
 * raises 42P10 instead of ignoring the duplicate.
 *
 * So this helper never uses ON CONFLICT at all. It inserts the batch, and if
 * the statement is aborted by a unique violation it replays the rows one at a
 * time, keeping the ones that are new and dropping the ones that already
 * existed. The index stays the guarantee; this is just how a caller lives with
 * it. The steady-state path — nothing new, or nothing conflicting — is a
 * single round trip, because callers filter what they already know about
 * first.
 */

/** Postgres `unique_violation`. */
export const UNIQUE_VIOLATION = "23505";

interface InsertResult {
  data: unknown[] | null;
  error: { code?: string; message?: string } | null;
}

export interface InsertOnceOutcome<Row> {
  /** Rows that landed. Duplicates are not counted — nothing was created. */
  created: number;
  /** Rows that failed for a reason that was NOT a duplicate. */
  rejected: Row[];
}

/**
 * @param rows        what to insert
 * @param insertBatch performs one insert and returns the PostgREST result;
 *                    it must request the rows back (`.select(...)`) so a
 *                    successful batch can be counted
 */
export async function insertOnce<Row>(
  rows: Row[],
  insertBatch: (batch: Row[]) => PromiseLike<InsertResult>,
): Promise<InsertOnceOutcome<Row>> {
  if (rows.length === 0) return { created: 0, rejected: [] };

  const batch = await insertBatch(rows);
  if (!batch.error) {
    return { created: batch.data?.length ?? rows.length, rejected: [] };
  }
  if (batch.error.code !== UNIQUE_VIOLATION) {
    return { created: 0, rejected: rows };
  }

  // One duplicate aborts the whole statement, so the rows that are genuinely
  // new have to be offered again individually.
  let created = 0;
  const rejected: Row[] = [];
  for (const row of rows) {
    const single = await insertBatch([row]);
    if (!single.error) {
      created += 1;
    } else if (single.error.code !== UNIQUE_VIOLATION) {
      rejected.push(row);
    }
  }
  return { created, rejected };
}
