#!/usr/bin/env node
/**
 * Verify the database layer without a database. Run with `npm run check:sql`.
 *
 * Two phases:
 *
 *   1. Parse every migration with PostgreSQL's own grammar (libpg-query — the
 *      server's C parser compiled to WebAssembly).
 *   2. Diff `lib/db/database.types.ts` against the schema those migrations
 *      actually create. Those types are hand-authored — `supabase gen types`
 *      needs a running database — so a column added in SQL but forgotten in
 *      TypeScript, or vice versa, is a live risk that otherwise surfaces only
 *      when a query fails in production.
 *
 * Why this exists: HomeOS is developed where Docker is not always available,
 * so `supabase db reset` — the thing that would normally catch a stray comma
 * at 2am — cannot be the first line of defence.
 *
 * What it proves: every statement is grammatically valid SQL, and the schema
 * the app thinks it is talking to is the schema the migrations build.
 *
 * What it does NOT prove: that a policy expresses the rule you meant, that a
 * trigger fires when you expect, that column *types* match, or that the files
 * apply cleanly in order. Those need a live database and the RLS matrix
 * (`npm run test:rls`). A green run here is necessary, not sufficient — do not
 * let it stand in for the security suite.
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

/** table -> Set(column) as the migrations actually build it (public schema). */
const schema = new Map();

function applyToSchema(tree) {
  for (const wrapper of tree.stmts ?? []) {
    const stmt = wrapper.stmt ?? {};

    if (stmt.CreateStmt) {
      const rel = stmt.CreateStmt.relation ?? {};
      if (rel.schemaname && rel.schemaname !== "public") continue;
      const columns = new Set();
      for (const element of stmt.CreateStmt.tableElts ?? []) {
        if (element.ColumnDef?.colname) columns.add(element.ColumnDef.colname);
      }
      schema.set(rel.relname, columns);
    }

    if (stmt.AlterTableStmt) {
      const rel = stmt.AlterTableStmt.relation ?? {};
      if (rel.schemaname && rel.schemaname !== "public") continue;
      const columns = schema.get(rel.relname);
      if (!columns) continue;
      for (const wrapped of stmt.AlterTableStmt.cmds ?? []) {
        const cmd = wrapped.AlterTableCmd;
        if (!cmd) continue;
        if (cmd.subtype === "AT_AddColumn" && cmd.def?.ColumnDef?.colname) {
          columns.add(cmd.def.ColumnDef.colname);
        }
        if (cmd.subtype === "AT_DropColumn" && cmd.name) columns.delete(cmd.name);
      }
    }
  }
}

for (const file of files) {
  const sql = readFileSync(join(dir, file), "utf8");
  try {
    const result = await parse(sql);
    const count = result?.stmts?.length ?? result?.parse_tree?.stmts?.length ?? 0;
    statements += count;
    applyToSchema(result);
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

if (failed > 0) {
  console.log(`\n${failed} of ${files.length} migrations FAILED to parse.`);
  process.exit(1);
}

console.log(
  `\nAll ${files.length} migrations parse cleanly (${statements} statements).`,
);

// ---- phase 2: hand-authored types vs the real schema ---------------------
const typesPath = join(root, "lib", "db", "database.types.ts");
const ts = readFileSync(typesPath, "utf8");

// Narrow to public.Tables so Views/Functions/Enums are not mistaken for tables.
const tablesStart = ts.indexOf("Tables: {");
const viewsStart = ts.indexOf("Views: {", tablesStart);
const block = ts.slice(tablesStart, viewsStart === -1 ? undefined : viewsStart);

const typed = new Map();
for (const match of block.matchAll(/^ {6}(\w+): \{$/gm)) {
  const rowStart = block.indexOf("Row: {", match.index);
  if (rowStart === -1) continue;
  const rowEnd = block.indexOf("\n        }", rowStart);
  const body = block.slice(rowStart, rowEnd);
  typed.set(
    match[1],
    new Set([...body.matchAll(/^\s{10}(\w+)\??:/gm)].map((m) => m[1])),
  );
}

const drift = [];
for (const [table, columns] of schema) {
  const modelled = typed.get(table);
  if (!modelled) {
    drift.push(`table missing from types: ${table}`);
    continue;
  }
  for (const column of columns) {
    if (!modelled.has(column)) drift.push(`column missing from types: ${table}.${column}`);
  }
  for (const column of modelled) {
    if (!columns.has(column)) drift.push(`column in types but not in SQL: ${table}.${column}`);
  }
}
for (const table of typed.keys()) {
  if (!schema.has(table)) drift.push(`table in types but not in SQL: ${table}`);
}

console.log(
  `\nSchema: ${schema.size} public tables in SQL, ${typed.size} modelled in database.types.ts.`,
);

if (drift.length > 0) {
  for (const problem of drift) console.log(`  DRIFT  ${problem}`);
  console.log(`\n${drift.length} drift problem(s). Update lib/db/database.types.ts.`);
  process.exit(1);
}

console.log("No drift: the hand-authored types match the migrations.");
console.log("Semantics still need `npm run test:rls` against a live database.");
