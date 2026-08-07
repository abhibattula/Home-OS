/**
 * `npm run seed:demo` (T074/T075).
 *
 * A thin CLI over `resetDemoWorld()`: purge whatever demo world is there, build
 * a fresh one anchored to right now, and print what landed. It is the same
 * routine POST /api/demo/reset and the nightly cron call, so a world seeded by
 * hand and a world rebuilt at 3am are the same world.
 *
 * Requires Node 22.18+ or 23.6+ (native TypeScript execution) and the service
 * role, which is why the environment is checked before anything is deleted —
 * finding out halfway through would leave the database empty.
 */
import { resetDemoWorld } from "@/lib/db/demo-reset";
import {
  DEMO_EMAILS,
  DEMO_PERSONAS,
  demoPassword,
} from "@/lib/demo/accounts";

function requireEnvironment(): string | null {
  const missing = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
  ].filter((name) => !process.env[name]);
  if (missing.length === 0) return null;
  return [
    `Missing ${missing.join(" and ")}.`,
    "",
    "The seeder writes with the service role. Copy .env.example to .env.local",
    "and fill in the values `supabase status` prints (or the project's API",
    "settings if you are seeding a hosted database).",
  ].join("\n");
}

async function main(): Promise<void> {
  const problem = requireEnvironment();
  if (problem) {
    console.error(problem);
    process.exitCode = 1;
    return;
  }

  console.log("Rebuilding the HomeOS demo world…");
  const summary = await resetDemoWorld();

  console.log(
    `\nPurged: ${summary.properties} propert${summary.properties === 1 ? "y" : "ies"}, ` +
      `${summary.users} auth user(s), ${summary.objects} stored object(s).`,
  );
  for (const warning of summary.warnings) {
    console.warn(`  warning: ${warning}`);
  }

  console.log(
    `\nSeeded ${summary.seeded.totalRows} rows and ${summary.seeded.files} files ` +
      `in ${(summary.durationMs / 1000).toFixed(1)}s, anchored to ${summary.seeded.seededAt}:`,
  );
  for (const [table, count] of Object.entries(summary.seeded.rows)) {
    if (count) console.log(`  ${table.padEnd(24)} ${count}`);
  }

  console.log("\nSign in with:");
  for (const persona of DEMO_PERSONAS) {
    console.log(
      `  ${persona.padEnd(6)} ${DEMO_EMAILS[persona]}  /  ${demoPassword(persona)}`,
    );
  }
  console.log(
    "\nOr use the “Try the live demo” card on /login for one-click sign-in.",
  );
}

try {
  await main();
} catch (error) {
  // Every throw from the seeder is already prefixed with the step that failed
  // ("demo seed: inserting 14 row(s) into leases — …"), which is the whole
  // point of that convention: the first line of output names the fix.
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
