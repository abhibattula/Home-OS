/**
 * Grounded document Q&A (T047) — the mock retriever that `AI_MOCK=1` answers
 * with, and the contract it shares with the live path.
 *
 * The rule under test is the one the contract names: an answer either comes
 * out of this document's own text, or it says the document does not say. A
 * mock that cheerfully invented an answer would make the Playwright run and
 * local development lie about the behaviour that matters most here.
 */
import { describe, expect, it } from "vitest";

import { MOCK_LEASE_EXTRACTION } from "@/lib/ai/mock";
import { NOT_IN_DOCUMENT } from "@/lib/ai/prompts/qa";
import { mockDocumentAnswer } from "@/lib/ai/qa";

/** What the worker writes to `documents.extracted_text` for a mocked lease. */
const EXTRACTED_TEXT = [
  MOCK_LEASE_EXTRACTION.rent_amount_cents.citation!.quote,
  MOCK_LEASE_EXTRACTION.rent_due_day.citation!.quote,
  MOCK_LEASE_EXTRACTION.deposit_cents.citation!.quote,
  MOCK_LEASE_EXTRACTION.late_fee.citation!.quote,
  MOCK_LEASE_EXTRACTION.notice_period_days.citation!.quote,
  MOCK_LEASE_EXTRACTION.policies.smoking.citation!.quote,
].join("\n\n");

const ask = (question: string) =>
  mockDocumentAnswer({
    title: "Birchwood lease 2026",
    extractedText: EXTRACTED_TEXT,
    aiSummary: null,
    question,
  });

describe("mock document Q&A", () => {
  it.each([
    ["What is the rent?", "Monthly rent of $1,850.00"],
    ["What is the late fee?", "$75 late fee after a five (5) day grace period"],
    ["How much notice do I have to give?", "sixty (60) days written notice"],
    ["Can I smoke here?", "Smoking is strictly prohibited"],
  ])("answers %s by quoting the document", (question, quote) => {
    const result = ask(question);
    expect(result.grounded).toBe(true);
    expect(result.answer).toContain(quote);
  });

  it("says so when the document does not answer the question", () => {
    const result = ask("Who is responsible for the swimming pool?");
    expect(result.grounded).toBe(false);
    expect(result.answer).toBe(NOT_IN_DOCUMENT);
  });

  it("never answers from a document with no text", () => {
    const result = mockDocumentAnswer({
      title: "Scan of something",
      extractedText: null,
      aiSummary: null,
      question: "What is the rent?",
    });
    expect(result.grounded).toBe(false);
    expect(result.answer).toBe(NOT_IN_DOCUMENT);
  });

  it("falls back to the summary when that is all there is", () => {
    const result = mockDocumentAnswer({
      title: "Fridge manual",
      extractedText: null,
      aiSummary: "Registration must be completed within 90 days of purchase.",
      question: "When must registration be completed?",
    });
    expect(result.grounded).toBe(true);
    expect(result.answer).toContain("within 90 days");
  });
});
