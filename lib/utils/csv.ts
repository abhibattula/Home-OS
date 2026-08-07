/**
 * CSV serialisation (T036) — RFC 4180, no dependency.
 *
 * The three rules that actually bite, and that the tests pin:
 *   1. A field containing a comma, a double quote, CR or LF must be enclosed
 *      in double quotes.
 *   2. A double quote inside a quoted field is escaped by doubling it.
 *   3. Records are separated by CRLF.
 *
 * A vendor called `Rivera "Reliable" Plumbing, Inc.` or a note with a line
 * break in it is not an edge case in this app — it is Tuesday — so escaping is
 * done properly rather than by joining on commas and hoping.
 */

export type CsvValue = string | number | null | undefined;

/** RFC 4180 record separator. */
export const CSV_LINE_BREAK = "\r\n";

const NEEDS_QUOTING = /[",\r\n]/;

/** One field, quoted only when it has to be. */
export function escapeCsvField(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : String(value);
  if (text === "") return "";
  if (!NEEDS_QUOTING.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

/** One record, without its line break. */
export function toCsvRow(fields: CsvValue[]): string {
  return fields.map(escapeCsvField).join(",");
}

/**
 * A whole document. No trailing line break: RFC 4180 makes it optional and
 * leaving it off means the byte count matches what you can see.
 */
export function toCsv(rows: CsvValue[][]): string {
  return rows.map(toCsvRow).join(CSV_LINE_BREAK);
}
