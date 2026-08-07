import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import {
  DEMO_EMAILS,
  DEMO_NOT_SEEDED_MESSAGE,
  demoPassword,
  isDemoPersona,
  type DemoPersona,
} from "@/lib/demo/accounts";
import {
  getActiveMemberships,
  resolvePostAuthDestination,
} from "@/lib/db/memberships";
import { isSupabaseConfigured } from "@/lib/supabase/config";

/**
 * POST /api/demo/login — public (contracts/api-routes.md §POST /api/demo/login).
 *
 * Signs the shared demo owner (or `persona=tenant`) in server-side, sets the
 * session cookies, and 303s into the app — the dashboard for the owner, their
 * own portal for the tenant, both resolved the same way ordinary sign-in
 * resolves them (`resolvePostAuthDestination`).
 *
 * ANON KEY, NOT THE SERVICE ROLE. This is a real password sign-in against a
 * real account, which is why the demo world is protected by exactly the same
 * RLS as everybody else's. Minting a session with the service role would make
 * the demo the one place in HomeOS where the security boundary is not the
 * security boundary (Constitution P1).
 *
 * COOKIES ARE WRITTEN ONTO THE REDIRECT ITSELF. The response cannot be built
 * until sign-in has told us where this persona belongs, so the cookies Supabase
 * emits are collected first and applied to the redirect afterwards. Handing
 * @supabase/ssr a response that does not exist yet is the usual way this route
 * ends up signing someone in and then forgetting.
 *
 * Runs before the middleware sees it: `middleware.ts` excludes this path
 * precisely so a session refresh cannot race the session being created.
 */
export const runtime = "nodejs";

/** Per-IP throttle. Generous for a demo, mean enough to stop a script. */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 12;

/**
 * In-memory, therefore per-instance and best-effort — on serverless this
 * throttles a burst from one warm instance, not a distributed one. Said out
 * loud rather than dressed up: the thing being protected is a shared account
 * whose password is printed on the login page, so the honest job here is to
 * keep a runaway loop from hammering Supabase Auth, and Auth has its own
 * sign-in rate limit behind us.
 */
const attempts = new Map<string, number[]>();

function rateLimited(ip: string, now: number): boolean {
  const recent = (attempts.get(ip) ?? []).filter(
    (stamp) => now - stamp < WINDOW_MS,
  );
  recent.push(now);
  attempts.set(ip, recent);

  // Opportunistic sweep so a long-lived instance does not accumulate IPs.
  if (attempts.size > 500) {
    for (const [key, stamps] of attempts) {
      if (stamps.every((stamp) => now - stamp >= WINDOW_MS)) attempts.delete(key);
    }
  }

  return recent.length > MAX_ATTEMPTS;
}

function callerIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

function backToLogin(request: NextRequest, message: string): NextResponse {
  const url = new URL("/login", request.url);
  url.searchParams.set("error", message);
  return NextResponse.redirect(url, 303);
}

/** `persona` may arrive as a form field, as JSON, or in the query string. */
async function readPersona(request: NextRequest): Promise<DemoPersona> {
  const fromQuery = request.nextUrl.searchParams.get("persona");
  if (isDemoPersona(fromQuery)) return fromQuery;

  const contentType = request.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("application/json")) {
      const body: unknown = await request.json();
      const value =
        body && typeof body === "object"
          ? (body as { persona?: unknown }).persona
          : undefined;
      if (isDemoPersona(value)) return value;
    } else if (
      contentType.includes("form-data") ||
      contentType.includes("x-www-form-urlencoded")
    ) {
      const form = await request.formData();
      const value = form.get("persona");
      if (isDemoPersona(value)) return value;
    }
  } catch {
    // A malformed body is not worth a different answer from an absent one.
  }

  return "owner";
}

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return backToLogin(
      request,
      "Supabase is not configured on this deployment, so the demo cannot sign you in.",
    );
  }

  if (rateLimited(callerIp(request), Date.now())) {
    return backToLogin(
      request,
      "That is a lot of demo sign-ins from one place. Give it a few minutes and try again.",
    );
  }

  const persona = await readPersona(request);

  const cookieJar: Array<{
    name: string;
    value: string;
    options: CookieOptions;
  }> = [];

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const cookie of cookiesToSet) {
            cookieJar.push({
              name: cookie.name,
              value: cookie.value,
              options: cookie.options ?? {},
            });
          }
        },
      },
    },
  );

  const { data, error } = await supabase.auth.signInWithPassword({
    email: DEMO_EMAILS[persona],
    password: demoPassword(persona),
  });

  if (error || !data.user) {
    // "Invalid login credentials" against a demo address almost always means
    // nobody has seeded this deployment — say that instead of implying the
    // visitor typed something wrong.
    const looksUnseeded =
      !error ||
      error.code === "invalid_credentials" ||
      /invalid login credentials/i.test(error.message);
    return backToLogin(
      request,
      looksUnseeded
        ? DEMO_NOT_SEEDED_MESSAGE
        : `The demo could not sign you in: ${error.message}`,
    );
  }

  const memberships = await getActiveMemberships(supabase, data.user.id);
  const destination = resolvePostAuthDestination(memberships);

  const response = NextResponse.redirect(
    new URL(destination, request.url),
    303,
  );
  for (const cookie of cookieJar) {
    response.cookies.set(cookie.name, cookie.value, cookie.options);
  }
  return response;
}
