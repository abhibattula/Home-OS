import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * The demo seeder uploads supabase/seed/fixtures/sample-lease.pdf and
   * sample-warranty.pdf — the two documents lib/ai/mock.ts quotes verbatim —
   * into Storage, and it reads them off disk with `fs`. Nothing statically
   * imports them, so file tracing has no way to know they are needed, and a
   * deployed POST /api/demo/reset (or the nightly cron that calls the same
   * routine) would fail with ENOENT on the first upload.
   */
  outputFileTracingIncludes: {
    "/api/demo/reset": ["./supabase/seed/fixtures/*.pdf"],
    "/api/cron/daily": ["./supabase/seed/fixtures/*.pdf"],
  },
};

export default nextConfig;
