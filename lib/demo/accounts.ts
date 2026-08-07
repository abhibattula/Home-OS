/**
 * Demo account constants (T074–T076) — the single place the demo world's
 * identities are named.
 *
 * Four very different callers read this file: the seeder (a Node CLI running
 * outside Next), the reset routine, the one-click sign-in route, and the login
 * page that prints the credentials for anyone who would rather type them. If
 * any of them held its own copy of "demo.owner@homeos.demo" the demo would
 * break the first time one of them was edited alone.
 *
 * It deliberately imports nothing: that keeps it usable from the CLI without
 * dragging Next, Supabase or the AI stack into a seed script.
 *
 * THE PASSWORDS ARE PUBLIC ON PURPOSE. They are printed on the login page so a
 * visitor can sign in by hand, and the world they unlock is rebuilt nightly.
 * Override them in the environment (`DEMO_OWNER_PASSWORD`,
 * `DEMO_TENANT_PASSWORD`) if the deployment wants different ones — the seeder,
 * the login route and the printed card all read the same function, so they can
 * never disagree.
 */

/** The two sides of the demo: the landlord, and one of their tenants. */
export const DEMO_PERSONAS = ["owner", "tenant"] as const;

export type DemoPersona = (typeof DEMO_PERSONAS)[number];

export function isDemoPersona(value: unknown): value is DemoPersona {
  return (
    typeof value === "string" &&
    (DEMO_PERSONAS as readonly string[]).includes(value)
  );
}

export const DEMO_EMAILS: Record<DemoPersona, string> = {
  owner: "demo.owner@homeos.demo",
  tenant: "demo.tenant@homeos.demo",
};

/**
 * Names, not placeholders. "Jordan Reyes" is the tenant named in
 * supabase/seed/fixtures/sample-lease.pdf and in the warranty fixture, so the
 * seeded world and the document the AI review screen reads tell one story.
 * "M. Halvorsen" signs that lease for Birchwood Property Holdings LLC.
 */
export const DEMO_NAMES: Record<DemoPersona, string> = {
  owner: "Mira Halvorsen",
  tenant: "Jordan Reyes",
};

/**
 * Defaults long enough for the app's own sign-in form (Zod: 8+ characters) and
 * for Supabase's minimum, and readable enough to retype from a screenshot.
 */
const DEMO_DEFAULT_PASSWORDS: Record<DemoPersona, string> = {
  owner: "homeos-demo-owner",
  tenant: "homeos-demo-tenant",
};

const DEMO_PASSWORD_ENV: Record<DemoPersona, string> = {
  owner: "DEMO_OWNER_PASSWORD",
  tenant: "DEMO_TENANT_PASSWORD",
};

/** Server-side only — reads the environment, falls back to the printed default. */
export function demoPassword(persona: DemoPersona): string {
  const override = process.env[DEMO_PASSWORD_ENV[persona]];
  return override && override.length > 0
    ? override
    : DEMO_DEFAULT_PASSWORDS[persona];
}

/**
 * What the visitor is told when the demo accounts do not exist yet. Nobody has
 * run the seeder — that is a setup step, not an error, so it reads like one.
 */
export const DEMO_NOT_SEEDED_MESSAGE =
  "The demo world has not been seeded on this deployment yet. Run `npm run seed:demo` (or POST /api/demo/reset with the cron secret) to build it.";

/** The banner both app shells carry while a demo account is signed in. */
export const DEMO_BANNER_TEXT = "Demo data — resets nightly";

/**
 * The refusal a demo account gets when it tries to change its own sign-in
 * details. Friendly by contract (spec.md §US7 acceptance 3): the demo is
 * shared, so letting one visitor change the password would lock out the next.
 */
export const DEMO_CREDENTIALS_LOCKED_MESSAGE =
  "This is the shared demo account, so its name, email and password stay put — otherwise the next visitor would be locked out. Everything else is yours to play with; it all resets overnight.";
