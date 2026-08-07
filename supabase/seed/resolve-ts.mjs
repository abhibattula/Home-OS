/**
 * Module-resolution hooks that let `npm run seed:demo` run the app's own
 * TypeScript straight from Node (T074).
 *
 * Node runs `.ts` files natively — it strips the types and executes the rest —
 * but its ESM resolver is exact: it will not add a `.ts` extension for you, and
 * it knows nothing about the `@/*` path alias that every module in this repo
 * uses. Without these two hooks the seeder could not import
 * `lib/supabase/admin.ts` (the only place the service-role key may live) or
 * anything that reaches `@/lib/utils/dates`.
 *
 * The alternatives were worse: a bundler step for one script, a `tsx`
 * dependency that exists solely for seeding, or a seeder that hand-copies the
 * date arithmetic and the demo constants and then drifts from them. Thirty
 * lines here keep the seeder importing exactly the code the app runs.
 *
 * Only the seed script loads this (`node --import ./supabase/seed/register.mjs`).
 * Next, Vitest and Playwright resolve `@/*` themselves and never see it.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Repo root — `@/x` means `<root>/x`, exactly as tsconfig.json's paths say. */
const ROOT = new URL("../../", import.meta.url);

/** What TypeScript would have tried, in the order it would have tried it. */
const SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx"];

export async function resolve(specifier, context, nextResolve) {
  const mapped = specifier.startsWith("@/")
    ? new URL(specifier.slice(2), ROOT).href
    : specifier;

  try {
    return await nextResolve(mapped, context);
  } catch (error) {
    // Anything other than "no such module" is a real failure: a syntax error in
    // the target, a bad package export map. Re-adding an extension would only
    // bury it.
    if (!error || error.code !== "ERR_MODULE_NOT_FOUND") throw error;

    let base;
    try {
      base = new URL(mapped, context.parentURL).href;
    } catch {
      throw error;
    }

    for (const suffix of SUFFIXES) {
      const candidate = `${base}${suffix}`;
      if (existsSync(fileURLToPath(candidate))) {
        return await nextResolve(candidate, context);
      }
    }

    // Report the original miss, not a fabricated one about `.ts`.
    throw error;
  }
}
