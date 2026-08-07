import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/** URL prefixes served by the (dashboard) and (portal) route groups. */
const PROTECTED_PREFIXES = [
  "/dashboard",
  "/properties",
  "/calendar",
  "/tasks",
  "/messages",
  "/notifications",
  "/assistant",
  "/settings",
  "/portal",
];

function isProtectedPath(pathname: string) {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function redirectToLogin(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  return NextResponse.redirect(url);
}

/**
 * Refreshes the Supabase auth session on every matched request and redirects
 * unauthenticated users away from protected route groups. Per @supabase/ssr
 * guidance: always call auth.getUser() (never trust getSession() here) and
 * always return the supabaseResponse carrying the refreshed cookies.
 */
export async function updateSession(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    // Supabase env not configured yet (M0 skeleton / fresh clone without
    // .env.local): treat everyone as signed out so public pages still render.
    if (isProtectedPath(request.nextUrl.pathname)) {
      return redirectToLogin(request);
    }
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options),
        );
      },
    },
  });

  // IMPORTANT: do not run code between createServerClient and auth.getUser() —
  // it can cause hard-to-debug random logouts.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && isProtectedPath(request.nextUrl.pathname)) {
    return redirectToLogin(request);
  }

  // The supabaseResponse object MUST be returned as-is (or its cookies copied
  // onto any replacement response) so refreshed tokens reach the browser.
  return supabaseResponse;
}
