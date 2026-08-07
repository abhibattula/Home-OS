/**
 * Money helpers (T015). All amounts are integer cents (data-model.md).
 * Parsing is string-based — no floating point on the money path.
 */

export interface FormatCentsOptions {
  /** ISO 4217 currency code. Default "USD". */
  currency?: string;
  /** BCP 47 locale. Default "en-US". */
  locale?: string;
}

/** 123456 -> "$1,234.56" (locale/currency aware). */
export function formatCents(
  cents: number,
  options: FormatCentsOptions = {},
): string {
  if (!Number.isSafeInteger(cents)) {
    throw new Error(`formatCents expects integer cents, got: ${cents}`);
  }
  const { currency = "USD", locale = "en-US" } = options;
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(
    cents / 100,
  );
}

/**
 * 123456 -> "1234.56"; -50 -> "-0.50". No symbol, no grouping — the form a
 * spreadsheet will parse as a number (T036 CSV export).
 */
export function centsToDecimalString(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new Error(`centsToDecimalString expects integer cents, got: ${cents}`);
  }
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  const whole = Math.floor(absolute / 100);
  const fraction = (absolute % 100).toString().padStart(2, "0");
  return `${sign}${whole}.${fraction}`;
}

const MONEY_PATTERN = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

/**
 * "$1,234.56" / "1234.5" / "1234" -> integer cents (123456 / 123450 / 123400).
 * Accepts an optional leading currency symbol and thousands separators;
 * throws on anything else (more than 2 decimal places included) — callers
 * surface the error as a form/validation message.
 */
export function parseToCents(input: string): number {
  const cleaned = input
    .trim()
    .replace(/^[^\d\-.]+/, "") // leading currency symbol(s)
    .replace(/,/g, ""); // thousands separators

  const match = MONEY_PATTERN.exec(cleaned);
  if (!match) {
    throw new Error(`Cannot parse money amount: "${input}"`);
  }

  const sign = match[1] === "-" ? -1 : 1;
  const wholeCents = Number.parseInt(match[2], 10) * 100;
  const fractionCents = Number.parseInt((match[3] ?? "0").padEnd(2, "0"), 10);
  const cents = sign * (wholeCents + fractionCents);

  if (!Number.isSafeInteger(cents)) {
    throw new Error(`Money amount out of range: "${input}"`);
  }
  return cents;
}
