import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
    // Deno, not Node: `npm:` specifiers and the Deno global are invalid here
    // but correct there. Deno's own tooling lints and type-checks it.
    "supabase/functions/**",
  ]),
]);

export default eslintConfig;
