/**
 * Small collection helpers shared by the server-side batch paths (T059).
 *
 * `chunk` exists for one concrete reason: PostgREST reads are GET requests, so
 * every `.in(...)` filter travels in the URL. A thousand UUIDs is roughly 38 kB
 * of query string and the failure mode past the limit is a truncated request,
 * not a slow one — so any filter list built from a batch is sent in pieces.
 */

/** Default `.in(...)` list size — about 4 kB of UUIDs per request. */
export const IN_CHUNK = 100;

export function chunk<T>(values: T[], size: number = IN_CHUNK): T[][] {
  if (size < 1) return values.length > 0 ? [values] : [];
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

/** Distinct values, order preserved. */
export function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
