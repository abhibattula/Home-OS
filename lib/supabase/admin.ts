/**
 * SERVICE-ROLE CLIENT — the ONLY permitted import site for the service role
 * key (Constitution P1). Allowed consumers: the daily cron route, the demo
 * seeder/reset, Edge Function invocation, and invitation acceptance. Nothing
 * else — including AI assistant tools — may use this; all user-facing reads
 * and writes go through the caller's RLS-scoped client (client.ts/server.ts).
 * Never import this module from client components.
 */
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/database.types";

export function createAdminClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    },
  );
}
