#!/usr/bin/env node
/**
 * Parse every migration with PostgreSQL's own grammar (libpg-query — the
 * server's C parser compiled to WebAssembly). Run it with `npm run check:sql`.
 *
 * Why this exists: HomeOS is developed in an environment where Docker is not
 * always available, so `supabase db reset` — the thing that would normally
 * catch a stray comma at 2am — cannot be relied on as the first line of
 * defence. This script gives the migrations a real parse without a server.
 *
 * What it proves: Postgres can parse the file. Every statement is
 * grammatically valid SQL.
 *
 * What it does NOT prove: that a referenced table or column exists, that a
 * policy expresses the rule you meant, that a trigger fires when you expect,
 * or that the ordering between files is right. Those need a live database and
 * the RLS matrix (`npm run test:rls`). A green run here is necessary, not
 * sufficient — do not let it stand in for the security suite.
 */
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = process.argv[2] ?? join(root, "supabase", "migrations");

const require = createRequire(pathToFileURL(join(root, "package.json")));
let parse;
try {
  const pg = await import(pathToFileURL(require.resolve("libpg-query")).href);
  parse = pg.parse ?? pg.default?.parse;
} catch {
  console.error(
    "check:sql needs libpg-query. Install it with `npm install -D libpg-query`.",
  );
  process.exit(2);
}

const files = readdirSync(dir)
  .filter((file) => file.endsWith(".sql"))
  .sort();

if (files.length === 0) {
  console.error(`No .sql files found in ${dir}`);
  process.exit(2);
}

let failed = 0;
let statements = 0;

for (const file of files) {
  const sql = readFileSync(join(dir, file), "utf8");
  try {
    const result = await parse(sql);
    const count = result?.stmts?.length ?? result?.parse_tree?.stmts?.length ?? 0;
    statements += count;
    console.log(`  PASS  ${file}  (${count} statements)`);
  } catch (error) {
    failed++;
    console.log(`  FAIL  ${file}`);
    console.log(`        ${error.message}`);
    if (error.cursorPosition) {
      const position = Number(error.cursorPosition);
      const before = sql.slice(0, position);
      const line = before.split("\n").length;
      const column = position - before.lastIndexOf("\n");
      console.log(`        at line ${line}, column ${column}`);
      console.log(`        > ${sql.split("\n")[line - 1]?.trim().slice(0, 100)}`);
    }
  }
}

if (failed === 0) {
  console.log(
    `\nAll ${files.length} migrations parse cleanly (${statements} statements).`,
  );
  console.log("Semantics still need `npm run test:rls` against a live database.");
} else {
  console.log(`\n${failed} of ${files.length} migrations FAILED to parse.`);
}

process.exit(failed === 0 ? 0 : 1);
