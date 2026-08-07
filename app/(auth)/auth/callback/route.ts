/**
 * OAuth / email code exchange (T019, contracts/api-routes.md).
 *
 * Handles: OAuth PKCE `?code=`, email OTP links (`?token_hash=&type=`), and
 * provider errors. After a session exists, redirects role-aware: any
 * owner|manager membership → /dashboard; otherwise first portal membership →
 * /portal/[propertyId]; otherwise /dashboard (empty state). Password
 * recovery (`type=recovery`) forwards to /reset-password instead.
 */
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";

import {
  getActiveMemberships,
  resolvePostAuthDestination,
} from "@/lib/db/memberships";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

function safeInternalPath(value: string | null): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

function redirectTo(request: NextRequest, path: string): NextResponse {
  return NextResponse.redirect(new URL(path, request.url));
}

function loginWithError(request: NextRequest, message: string): NextResponse {
  return redirectTo(
    request,
    `/login?error=${encodeURIComponent(message)}`,
  );
}

const OTP_TYPES: readonly EmailOtpType[] = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
];

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const next = safeInternalPath(searchParams.get("next"));
  const providerError =
    searchParams.get("error_description") ?? searchParams.get("error");

  if (!isSupabaseConfigured()) {
    return loginWithError(request, SUPABASE_NOT_CONFIGURED_MESSAGE);
  }

  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return loginWithError(request, error.message);
    }
  } else if (tokenHash && type && OTP_TYPES.includes(type as EmailOtpType)) {
    const { error } = await supabase.auth.verifyOtp({
      type: type as EmailOtpType,
      token_hash: tokenHash,
    });
    if (error) {
      return loginWithError(request, error.message);
    }
  } else {
    return loginWithError(
      request,
      providerError ?? "Sign-in link was missing its code — try again.",
    );
  }

  // Password recovery: land on the small reset form, not the app.
  if (type === "recovery") {
    return redirectTo(request, "/reset-password");
  }

  // Explicit post-auth destination (e.g. an invite acceptance page).
  if (next) {
    return redirectTo(request, next);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return loginWithError(request, "Could not establish a session.");
  }

  const memberships = await getActiveMemberships(supabase, user.id);
  return redirectTo(request, resolvePostAuthDestination(memberships));
}
