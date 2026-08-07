/**
 * Zod -> JSON Schema for Anthropic structured output (T042).
 *
 * Zod 4 ships `z.toJSONSchema()`, and what it emits is already draft 2020-12
 * with `additionalProperties: false` and every property listed in `required`
 * — exactly the two things the API insists on. So there is no hand-rolled
 * converter here; there are two passes over its output instead:
 *
 *   1. `sanitize` drops the keywords structured output does not accept —
 *      numeric bounds (`minimum`/`exclusiveMinimum`/`multipleOf`…), string
 *      bounds (`minLength`/`maxLength`/`pattern`) and array/object bounds.
 *      Zod emits these from `.int()`, `.positive()`, `.min(1)` and
 *      `.string().date()`; leaving them in is a 400. They are not lost — the
 *      same Zod schema parses the model's reply, so the constraints are still
 *      enforced, just client-side (Constitution P3: unparseable output fails
 *      the job and leaves records untouched).
 *   2. `assertModelCompatible` re-checks the two invariants on every object
 *      node, so a future schema edit that breaks them fails here rather than
 *      as an opaque 400 inside the Edge Function.
 *
 * `format` survives on purpose: `date` is a supported string format and is how
 * the model learns `start_date` means an ISO calendar date.
 */
import type { z } from "zod";
import { z as zod } from "zod";

/** A JSON Schema node, as loose as the format itself. */
export type JsonSchema = Record<string, unknown>;

/**
 * Keywords the structured-output validator rejects. Everything else Zod emits
 * (`type`, `properties`, `required`, `additionalProperties`, `items`, `enum`,
 * `const`, `anyOf`, `allOf`, `$ref`, `$defs`, `format`, `description`) is
 * supported and passes through untouched.
 */
const UNSUPPORTED_KEYWORDS = new Set([
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "pattern",
  "minItems",
  "maxItems",
  "uniqueItems",
  "minContains",
  "maxContains",
  "minProperties",
  "maxProperties",
]);

/**
 * Keys whose *values* are maps of arbitrary names to schemas. Their keys are
 * user-chosen field names, so a field legitimately called `pattern` must not
 * be mistaken for the JSON Schema keyword of the same name.
 */
const SCHEMA_MAP_KEYS = new Set([
  "properties",
  "$defs",
  "definitions",
  "patternProperties",
  "dependentSchemas",
]);

function sanitize(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(sanitize);
  if (node === null || typeof node !== "object") return node;

  const out: JsonSchema = {};
  for (const [key, value] of Object.entries(node as JsonSchema)) {
    if (UNSUPPORTED_KEYWORDS.has(key)) continue;

    if (SCHEMA_MAP_KEYS.has(key) && value && typeof value === "object") {
      const map: JsonSchema = {};
      for (const [name, sub] of Object.entries(value as JsonSchema)) {
        map[name] = sanitize(sub);
      }
      out[key] = map;
      continue;
    }

    out[key] = sanitize(value);
  }
  return out;
}

/**
 * Throw unless every object node closes itself off (`additionalProperties:
 * false`) and requires every property it declares. Both are hard API rules;
 * failing loudly here is cheaper than debugging a 400 from a Deno worker.
 */
export function assertModelCompatible(schema: JsonSchema, path = "$"): void {
  const properties = schema.properties;
  if (properties && typeof properties === "object") {
    if (schema.additionalProperties !== false) {
      throw new Error(
        `JSON Schema at ${path} must set "additionalProperties": false.`,
      );
    }
    const names = Object.keys(properties as JsonSchema);
    const required = Array.isArray(schema.required)
      ? (schema.required as string[])
      : [];
    const missing = names.filter((name) => !required.includes(name));
    if (missing.length > 0) {
      throw new Error(
        `JSON Schema at ${path} must list every property in "required" — missing: ${missing.join(", ")}.`,
      );
    }
    for (const [name, sub] of Object.entries(properties as JsonSchema)) {
      if (sub && typeof sub === "object") {
        assertModelCompatible(sub as JsonSchema, `${path}.${name}`);
      }
    }
  }

  for (const key of ["items", "contains", "not"]) {
    const sub = schema[key];
    if (sub && typeof sub === "object" && !Array.isArray(sub)) {
      assertModelCompatible(sub as JsonSchema, `${path}.${key}`);
    }
  }

  for (const key of ["anyOf", "oneOf", "allOf", "prefixItems"]) {
    const branches = schema[key];
    if (Array.isArray(branches)) {
      branches.forEach((branch, index) => {
        if (branch && typeof branch === "object") {
          assertModelCompatible(branch as JsonSchema, `${path}.${key}[${index}]`);
        }
      });
    }
  }

  for (const key of ["$defs", "definitions"]) {
    const defs = schema[key];
    if (defs && typeof defs === "object") {
      for (const [name, sub] of Object.entries(defs as JsonSchema)) {
        if (sub && typeof sub === "object") {
          assertModelCompatible(sub as JsonSchema, `${path}.${key}.${name}`);
        }
      }
    }
  }
}

/**
 * The JSON Schema to hand to `output_config.format` for a Zod schema.
 * Throws if the result would not satisfy the API's object rules.
 */
export function toJsonSchema(schema: z.ZodType): JsonSchema {
  const generated = sanitize(zod.toJSONSchema(schema)) as JsonSchema;
  assertModelCompatible(generated);
  return generated;
}
