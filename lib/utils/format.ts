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
 * How a person is named on screen: their name, else their email, else a
 * neutral stand-in. A profile can be null when RLS hides it (a sender who
 * shares no property with the reader), which must never render as "null".
 */
export function personName(
  profile: { full_name?: string | null; email?: string | null } | null,
  fallback = "Someone",
): string {
  return profile?.full_name?.trim() || profile?.email?.trim() || fallback;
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

/**
 * Age of a timestamptz, in the words a person would use: "just now", "4h ago",
 * "3d ago", and a plain date once it stops being news (T054 request rows,
 * T055 thread previews).
 *
 * Rendered on the server, where "now" is the render time — never inside a
 * client component that would re-hydrate to a different answer.
 */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return iso;

  const seconds = Math.round((now.getTime() - then) / 1000);
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)}h ago`;
  if (seconds < 604_800) return `${Math.round(seconds / 86_400)}d ago`;
  return formatIsoDate(iso.slice(0, 10));
}

/** "2:45 PM" — the clock beside a chat message. */
export function formatClockTime(iso: string, locale = "en-US"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** "Today" / "Yesterday" / "Mar 3, 2026" — the separator between message days. */
export function formatDayHeading(
  iso: string,
  now: Date = new Date(),
  locale = "en-US",
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  const startOf = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";

  return new Intl.DateTimeFormat(locale, {
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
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
