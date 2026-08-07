import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Run on all request paths except:
     * - _next/static, _next/image (build assets)
     * - favicon.ico and common static image files
     * - /api/cron (CRON_SECRET-guarded) and /api/demo/login (public)
     */
    "/((?!_next/static|_next/image|favicon.ico|api/cron|api/demo/login|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
