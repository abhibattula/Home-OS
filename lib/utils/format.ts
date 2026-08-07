/** Small display formatters shared across US1 screens. */

/** "41 Maple St, Portland, OR 97201" from nullable address parts. */
export function formatAddress(parts: {
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
}): string | null {
  const line = [parts.address_line1, parts.address_line2]
    .filter(Boolean)
    .join(", ");
  const region = [parts.state, parts.postal_code].filter(Boolean).join(" ");
  const locality = [parts.city, region].filter(Boolean).join(", ");
  const full = [line, locality].filter(Boolean).join(", ");
  return full || null;
}

/** Initials for avatar fallbacks: "Alex Marlow" → "AM". */
export function initials(name?: string | null, fallback = "?"): string {
  if (!name) return fallback;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  return parts
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

/** Capitalized role label: "owner" → "Owner". */
export function roleLabel(role: string): string {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

/**
 * "2026-03-01" → "Mar 1, 2026". Formatted in UTC so a `date` column never
 * drifts a day backwards for viewers west of Greenwich.
 */
export function formatIsoDate(iso: string, locale = "en-US"): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** Rent-due day as an ordinal: 1 → "1st", 22 → "22nd". */
export function ordinalDay(day: number): string {
  const remainderTen = day % 10;
  const remainderHundred = day % 100;
  if (remainderTen === 1 && remainderHundred !== 11) return `${day}st`;
  if (remainderTen === 2 && remainderHundred !== 12) return `${day}nd`;
  if (remainderTen === 3 && remainderHundred !== 13) return `${day}rd`;
  return `${day}th`;
}
