/**
 * Installs the seed script's resolution hooks (see resolve-ts.mjs).
 *
 * Loaded with `node --import ./supabase/seed/register.mjs`, which runs it to
 * completion before the entry module is resolved — so the hooks are in place by
 * the time `supabase/seed/run-seed.ts` asks for its first `@/` import.
 */
import { register } from "node:module";

register("./resolve-ts.mjs", import.meta.url);
