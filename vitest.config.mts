import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    // Playwright owns tests/e2e; Vitest owns unit + RLS suites.
    include: [
      "tests/unit/**/*.test.{ts,tsx}",
      "tests/rls/**/*.test.{ts,tsx}",
    ],
    passWithNoTests: true,
    // Load .env/.env.local so the RLS suite sees SUPABASE_* vars (empty
    // prefix = all keys, not just NEXT_PUBLIC_*).
    env: loadEnv("test", process.cwd(), ""),
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
});
