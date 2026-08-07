import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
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
    // tests/rls stays empty until the M1 harness lands (T016).
    passWithNoTests: true,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
});
