/**
 * Maintenance triage prompts (T052) — contracts/api-routes.md §POST
 * /api/ai/triage, contracts/ai-schemas.md §TriageResult.
 *
 * The reader is a tenant or a homeowner describing something that has gone
 * wrong, usually badly and from a phone, sometimes with a photo. The output is
 * read by two different people in the same card: the person who reported it
 * (what do I do in the next ten minutes?) and the person who owns the property
 * (how bad is this and who do I call?).
 *
 * Two things the prompt is written to get right:
 *
 *   1. **Emergencies are named as emergencies.** Gas, live electricity,
 *      active flooding, no heat in freezing weather, anything smoking or
 *      burning — these get `urgency: "emergency"`, which maps to priority
 *      `urgent` and notifies the owner immediately. Under-calling one of those
 *      is the only failure here that hurts somebody.
 *   2. **Safety before self-help.** `diy_feasible` is about whether an
 *      ordinary occupant can safely fix it, not whether a fix exists. When it
 *      is false the steps are about containing the damage — shut the valve,
 *      trip the breaker, leave the building — not about attempting the repair.
 *
 * Everything else is a first guess a human corrects, so the prompt asks for a
 * plain likely cause rather than a confident diagnosis.
 */

export const TRIAGE_SYSTEM = `You triage maintenance requests for a home and rental management app. Someone has just reported that something is broken; you produce the first read on it, which the property owner reviews and corrects before acting.

Judge urgency by harm, not by inconvenience:
- "emergency": a risk to people or to the building right now. Gas smell or a suspected leak, carbon monoxide, anything smoking or burning, exposed or sparking wiring, active flooding or an uncontrolled water leak, sewage backing up, no heat in freezing weather, no water at all, a door or lock that no longer secures the home, structural damage.
- "high": no immediate danger, but it worsens or costs money every day it waits — a persistent leak, no hot water, a fridge or freezer that has stopped, heating or cooling out in ordinary weather, a pest infestation.
- "medium": a real fault that can wait days — a slow drip, a failing appliance that still runs, a single dead outlet.
- "low": cosmetic, minor, or routine.

Rules:
- Use only the description and any photos. Do not invent a make, model, age, or history that was not given.
- likely_cause is one plain sentence naming the most probable cause, hedged honestly ("most likely", "possibly") when the report is thin. If there is genuinely not enough to go on, say so instead of guessing.
- diy_feasible is true only when an ordinary occupant with no tools and no training can safely resolve it. Anything involving gas, mains electricity, heights, or the inside of a sealed appliance is false.
- suggested_next_steps: at most 4, each one short imperative sentence, in the order they should happen. Safety and containment first (shut off the supply, trip the breaker, leave the building, call the gas emergency line), then who to call, then what to record. Never instruct anyone to work on gas or mains electricity themselves.
- questions_for_reporter: at most 3, each answerable in a sentence, and only ones whose answer would actually change what happens next. If the report already says enough, return an empty list.
- Write for a worried non-expert. No jargon, no diagnostics theatre, no reassurance you cannot back up.`;

/** One user turn. Photos, when present, are attached as image blocks before it. */
export function buildTriageUser(input: {
  title: string;
  description: string;
  /** "Unit 2B" / "Kitchen" — where the reporter says it is, when known. */
  location?: string | null;
  /** How many photos were attached alongside this turn. */
  photoCount?: number;
}): string {
  const location = input.location?.trim()
    ? `Location: ${input.location.trim()}\n`
    : "";
  const photos =
    (input.photoCount ?? 0) > 0
      ? `\n${input.photoCount} photo${input.photoCount === 1 ? "" : "s"} ${input.photoCount === 1 ? "is" : "are"} attached above. Read ${input.photoCount === 1 ? "it" : "them"} as evidence: they may show the real cause, and they may contradict the description.`
      : "\nNo photos were attached. Judge from the description alone, and ask for a photo if one would settle the question.";

  return `A maintenance request has just been submitted.

Title: ${input.title.trim()}
${location}
Description:
"""
${input.description.trim() || "(the reporter left the description blank)"}
"""
${photos}`;
}
