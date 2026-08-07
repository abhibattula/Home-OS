/**
 * CSV tests (T039) for lib/utils/csv.ts and the expense export shape.
 *
 * The escaping cases are taken straight from RFC 4180 §2: commas, embedded
 * double quotes, and line breaks inside a field. The export cases pin the
 * contract from contracts/api-routes.md — one header row, one row per
 * transaction, and a totals row that matches the report screen.
 */
import { describe, expect, it } from "vitest";

import { CSV_LINE_BREAK, escapeCsvField, toCsv, toCsvRow } from "@/lib/utils/csv";
import {
  EXPENSE_CSV_COLUMNS,
  expenseCsvRows,
  summarizeExpenses,
  type ExpenseExportRow,
} from "@/lib/utils/reports";

describe("escapeCsvField", () => {
  it("leaves a plain field alone", () => {
    expect(escapeCsvField("Repairs")).toBe("Repairs");
  });

  it("renders null and undefined as empty", () => {
    expect(escapeCsvField(null)).toBe("");
    expect(escapeCsvField(undefined)).toBe("");
    expect(escapeCsvField("")).toBe("");
  });

  it("quotes a field containing a comma", () => {
    expect(escapeCsvField("Rivera Plumbing, Inc.")).toBe(
      '"Rivera Plumbing, Inc."',
    );
  });

  it("doubles inner quotes and wraps the field (RFC 4180 §2.7)", () => {
    expect(escapeCsvField('Rivera "Reliable" Plumbing')).toBe(
      '"Rivera ""Reliable"" Plumbing"',
    );
  });

  it("quotes a field containing a line break", () => {
    expect(escapeCsvField("Replaced tap.\nInvoice to follow.")).toBe(
      '"Replaced tap.\nInvoice to follow."',
    );
    expect(escapeCsvField("carriage\rreturn")).toBe('"carriage\rreturn"');
  });

  it("quotes a field that is only a quote", () => {
    expect(escapeCsvField('"')).toBe('""""');
  });

  it("stringifies numbers without quoting them", () => {
    expect(escapeCsvField(1234.56)).toBe("1234.56");
    expect(escapeCsvField(0)).toBe("0");
  });
});

describe("toCsvRow / toCsv", () => {
  it("joins fields with commas", () => {
    expect(toCsvRow(["2026-03-04", "expense", "Repairs"])).toBe(
      "2026-03-04,expense,Repairs",
    );
  });

  it("separates records with CRLF and adds no trailing break", () => {
    const csv = toCsv([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(csv).toBe(`a,b${CSV_LINE_BREAK}c,d`);
    expect(csv.endsWith(CSV_LINE_BREAK)).toBe(false);
  });

  it("keeps a field's own newline from being read as a record break", () => {
    const csv = toCsv([["note"], ["line one\nline two"], ["after"]]);
    expect(csv.split(CSV_LINE_BREAK)).toHaveLength(3);
  });
});

describe("expenseCsvRows", () => {
  const rows: ExpenseExportRow[] = [
    {
      kind: "income",
      category: "Rent",
      amount_cents: 185_000,
      incurred_on: "2026-03-01",
      vendor: "Alex Marlow",
      description: null,
      unit: { name: "Unit 2B" },
    },
    {
      kind: "expense",
      category: "Repairs",
      amount_cents: 24_075,
      incurred_on: "2026-03-04",
      vendor: 'Rivera "Reliable" Plumbing, Inc.',
      description: "Kitchen tap.\nParts and labour.",
      unit: null,
    },
    {
      kind: "expense",
      category: "Utilities",
      amount_cents: 8_999,
      incurred_on: "2026-03-18",
      vendor: null,
      description: null,
      unit: null,
    },
  ];
  const summary = summarizeExpenses(rows);

  it("starts with the documented header", () => {
    expect(expenseCsvRows(rows, summary)[0]).toEqual([...EXPENSE_CSV_COLUMNS]);
  });

  it("writes one row per transaction plus a single totals row", () => {
    expect(expenseCsvRows(rows, summary)).toHaveLength(rows.length + 2);
  });

  it("splits each amount into its own direction column with a signed net", () => {
    const csv = expenseCsvRows(rows, summary);
    expect(csv[1].slice(6)).toEqual(["1850.00", "0.00", "1850.00"]);
    expect(csv[2].slice(6)).toEqual(["0.00", "240.75", "-240.75"]);
  });

  it("carries the summary's totals verbatim (1850.00 in, 330.74 out)", () => {
    const csv = expenseCsvRows(rows, summary);
    expect(summary.income_cents).toBe(185_000);
    expect(summary.expense_cents).toBe(33_074);
    expect(csv[csv.length - 1]).toEqual([
      "Totals",
      "",
      "",
      "",
      "",
      "",
      "1850.00",
      "330.74",
      "1519.26",
    ]);
  });

  it("escapes vendor quotes and note line breaks in the rendered document", () => {
    const document = toCsv(expenseCsvRows(rows, summary));
    expect(document).toContain('"Rivera ""Reliable"" Plumbing, Inc."');
    expect(document).toContain('"Kitchen tap.\nParts and labour."');
    // Three transactions + header + totals = 5 records, despite the newline.
    expect(document.split(CSV_LINE_BREAK)).toHaveLength(5);
  });
});
