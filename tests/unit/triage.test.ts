/**
 * TriageResult contract (T056) — contracts/ai-schemas.md.
 *
 * Two promises are checked here, and both are load-bearing at runtime:
 *
 *   1. **The parse is the gate.** Whatever the model returns — live or from
 *      the fixtures — reaches `maintenance_requests.ai_triage` only through
 *      `TriageResult.parse`. A shape the schema rejects must throw, so the
 *      route answers 502 and the request is left exactly as it was filed
 *      (Constitution P3). The two array caps matter more than they look:
 *      structured output silently drops `maxItems` (the API rejects the
 *      keyword), so this parse is the *only* thing standing between a chatty
 *      model and a triage card with eleven next steps in it.
 *   2. **Urgency maps to priority, once.** `priorityForUrgency` is what turns
 *      the model's word into the `priority` column every list sorts by, and
 *      three of the four mappings are the same word twice — which is exactly
 *      how a typo would hide.
 */
import { describe, expect, it } from "vitest";

import { mockTriage } from "@/lib/ai/triage";
import { mockTriageResult } from "@/lib/ai/mock";
import {
  isEmergency,
  PRIORITY_FOR_URGENCY,
  priorityForUrgency,
  TriageResult,
} from "@/lib/ai/schemas/triage";
import { Constants } from "@/lib/db/database.types";

/** A minimal valid payload the corruptions below start from. */
const VALID: TriageResult = {
  category: "plumbing",
  urgency: "high",
  likely_cause: "Failed fixture seal or supply-line leak",
  diy_feasible: false,
  suggested_next_steps: ["Shut off the isolation valve", "Book a plumber"],
  questions_for_reporter: ["When did it start?"],
};

function corrupt(mutate: (draft: Record<string, unknown>) => void): unknown {
  const draft = structuredClone(VALID) as unknown as Record<string, unknown>;
  mutate(draft);
  return draft;
}

// ---------------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------------

describe("TriageResult parses a well-formed triage", () => {
  it("accepts the canonical payload", () => {
    const parsed = TriageResult.safeParse(VALID);
    expect(parsed.success).toBe(true);
  });

  it("accepts empty arrays — the model may have nothing to add or ask", () => {
    const quiet = TriageResult.safeParse({
      ...VALID,
      suggested_next_steps: [],
      questions_for_reporter: [],
    });
    expect(quiet.success).toBe(true);
  });

  it("accepts every category the database has, and no others", () => {
    for (const category of Constants.public.Enums.request_category) {
      expect(TriageResult.safeParse({ ...VALID, category }).success).toBe(true);
    }
    expect(
      TriageResult.safeParse({ ...VALID, category: "roofing" }).success,
    ).toBe(false);
  });

  it("accepts exactly the four urgencies", () => {
    for (const urgency of ["emergency", "high", "medium", "low"] as const) {
      expect(TriageResult.safeParse({ ...VALID, urgency }).success).toBe(true);
    }
    expect(
      TriageResult.safeParse({ ...VALID, urgency: "critical" }).success,
    ).toBe(false);
  });

  it("the mocked triage parses — AI_MOCK=1 must promise the same shape", () => {
    const outcome = mockTriage({
      title: "Kitchen tap dripping",
      description: "Water leaking under the sink since Tuesday",
    });
    expect(outcome.model).toBe("mock");
    expect(TriageResult.safeParse(outcome.triage).success).toBe(true);
    // Keyword routing is part of the fixture contract the e2e leans on.
    expect(outcome.triage.category).toBe("plumbing");
    expect(outcome.triage.urgency).toBe("high");
  });

  it("every fixture branch stays inside the caps", () => {
    for (const description of [
      "gas smell in the kitchen",
      "water leaking from the ceiling",
      "outlet sparking in the hallway",
      "no heat from the furnace",
      "the gate latch is loose",
    ]) {
      const fixture = mockTriageResult(description);
      expect(TriageResult.safeParse(fixture).success).toBe(true);
      expect(fixture.suggested_next_steps.length).toBeLessThanOrEqual(4);
      expect(fixture.questions_for_reporter.length).toBeLessThanOrEqual(3);
    }
  });
});

// ---------------------------------------------------------------------------
// Rejection
// ---------------------------------------------------------------------------

describe("malformed triage output is rejected", () => {
  const notObjects = [null, undefined, "{}", 42, [], [VALID], true];

  it.each(notObjects)("rejects %o outright", (input) => {
    expect(TriageResult.safeParse(input).success).toBe(false);
  });

  const corruptions: Array<[string, (draft: Record<string, unknown>) => void]> = [
    [
      "a missing field",
      (draft) => {
        delete draft.likely_cause;
      },
    ],
    [
      "a category outside the enum",
      (draft) => {
        draft.category = "plumbing ";
      },
    ],
    [
      "an urgency the priority map has no answer for",
      (draft) => {
        draft.urgency = "severe";
      },
    ],
    [
      "diy_feasible as a string",
      (draft) => {
        draft.diy_feasible = "yes";
      },
    ],
    [
      "likely_cause as an object",
      (draft) => {
        draft.likely_cause = { text: "leak" };
      },
    ],
    [
      "next steps as one long string",
      (draft) => {
        draft.suggested_next_steps = "Shut off the valve, then call a plumber";
      },
    ],
    [
      "a next step that is not a string",
      (draft) => {
        draft.suggested_next_steps = ["Shut off the valve", 7];
      },
    ],
  ];

  it.each(corruptions)("rejects %s", (_label, mutate) => {
    expect(TriageResult.safeParse(corrupt(mutate)).success).toBe(false);
  });

  it("rejects a fifth next step (the ≤4 cap structured output cannot enforce)", () => {
    const four = ["one", "two", "three", "four"];
    expect(
      TriageResult.safeParse({ ...VALID, suggested_next_steps: four }).success,
    ).toBe(true);
    expect(
      TriageResult.safeParse({
        ...VALID,
        suggested_next_steps: [...four, "five"],
      }).success,
    ).toBe(false);
  });

  it("rejects a fourth question (the ≤3 cap)", () => {
    const three = ["when?", "worse?", "anywhere else?"];
    expect(
      TriageResult.safeParse({ ...VALID, questions_for_reporter: three }).success,
    ).toBe(true);
    expect(
      TriageResult.safeParse({
        ...VALID,
        questions_for_reporter: [...three, "who noticed?"],
      }).success,
    ).toBe(false);
  });

  it("parse (not safeParse) throws, which is what makes a bad read a 502", () => {
    expect(() => TriageResult.parse(corrupt((draft) => delete draft.urgency)))
      .toThrow();
  });
});

// ---------------------------------------------------------------------------
// Urgency → priority
// ---------------------------------------------------------------------------

describe("priorityForUrgency", () => {
  it.each([
    ["emergency", "urgent"],
    ["high", "high"],
    ["medium", "medium"],
    ["low", "low"],
  ] as const)("maps %s to %s", (urgency, expected) => {
    expect(priorityForUrgency(urgency)).toBe(expected);
  });

  it("covers every urgency the schema admits, and nothing else", () => {
    expect(Object.keys(PRIORITY_FOR_URGENCY).sort()).toEqual(
      ["emergency", "high", "low", "medium"],
    );
  });

  it("only ever produces a priority the database has", () => {
    for (const priority of Object.values(PRIORITY_FOR_URGENCY)) {
      expect(Constants.public.Enums.priority).toContain(priority);
    }
  });

  it("emergency is the only urgency that raises the alarm", () => {
    expect(isEmergency("emergency")).toBe(true);
    for (const urgency of ["high", "medium", "low"] as const) {
      expect(isEmergency(urgency)).toBe(false);
    }
  });
});
