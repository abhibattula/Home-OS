import Link from "next/link";
import { MailQuestion, ShieldCheck } from "lucide-react";

import { isInvitationExpired } from "@/lib/db/invitation-accept";
import { acceptInvitation } from "@/lib/db/invitations";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  isSupabaseAdminConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { roleLabel } from "@/lib/utils/format";
import { AuthAlerts } from "@/components/features/auth/auth-form-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Invitation landing + accept (T023, FR-003).
 *
 * Token lookup uses the ADMIN client — the invitee has no membership yet, so
 * the RLS client would (correctly) see nothing. This page and the accept
 * action are the sanctioned "invitation acceptance" admin use.
 */

function StatusCard({
  title,
  description,
  showLogin = false,
}: {
  title: string;
  description: string;
  showLogin?: boolean;
}) {
  return (
    <Card className="text-center">
      <CardHeader className="items-center">
        <MailQuestion className="mx-auto size-8 text-muted-foreground" />
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      {showLogin ? (
        <CardFooter className="justify-center">
          <Button render={<Link href="/login" />} variant="outline">
            Go to sign in
          </Button>
        </CardFooter>
      ) : null}
    </Card>
  );
}

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const error = typeof query.error === "string" ? query.error : undefined;
  const state = typeof query.state === "string" ? query.state : undefined;

  if (!isSupabaseAdminConfigured()) {
    return (
      <StatusCard
        title="Invitations unavailable"
        description={SUPABASE_NOT_CONFIGURED_MESSAGE}
      />
    );
  }

  const admin = createAdminClient();
  const { data: invitation } = await admin
    .from("invitations")
    .select("*, property:properties(id, name)")
    .eq("token", token)
    .maybeSingle();

  if (!invitation || !invitation.property || state === "not_found") {
    return (
      <StatusCard
        title="Invitation not found"
        description="This link is not a valid invitation. Ask for a fresh invite from the property's manager."
        showLogin
      />
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (invitation.accepted_at) {
    if (user && invitation.accepted_by === user.id) {
      const destination =
        invitation.role === "owner" || invitation.role === "manager"
          ? "/dashboard"
          : `/portal/${invitation.property.id}`;
      return (
        <Card className="text-center">
          <CardHeader className="items-center">
            <ShieldCheck className="mx-auto size-8 text-cedar" />
            <CardTitle>You&apos;ve already joined</CardTitle>
            <CardDescription>
              You accepted this invitation to {invitation.property.name}.
            </CardDescription>
          </CardHeader>
          <CardFooter className="justify-center">
            <Button render={<Link href={destination} />}>Continue</Button>
          </CardFooter>
        </Card>
      );
    }
    return (
      <StatusCard
        title="Invitation already used"
        description="Invitations are single-use, and this one has already been accepted. Ask the property's manager for a new one."
        showLogin
      />
    );
  }

  if (isInvitationExpired(invitation) || state === "expired") {
    return (
      <StatusCard
        title="Invitation expired"
        description="This invitation has expired. Ask the property's manager to send a fresh one."
        showLogin
      />
    );
  }

  // Best available "invited by": the property's owner (invitations don't
  // record the individual inviter in the MVP schema).
  const { data: ownerMember } = await admin
    .from("property_members")
    .select("profile:profiles!user_id(full_name, email)")
    .eq("property_id", invitation.property.id)
    .eq("role", "owner")
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  const ownerName =
    ownerMember?.profile?.full_name ?? ownerMember?.profile?.email ?? null;

  const invitePath = `/invite/${token}`;
  const signedInEmail = user?.email ?? null;
  const emailMismatch =
    signedInEmail !== null &&
    signedInEmail.toLowerCase() !== invitation.email.toLowerCase();

  return (
    <Card>
      <CardHeader className="text-center">
        <CardTitle className="font-heading text-xl">
          Join {invitation.property.name}
        </CardTitle>
        <CardDescription>
          {ownerName ? (
            <>
              <span className="font-medium text-foreground">{ownerName}</span>{" "}
              invited you
            </>
          ) : (
            "You've been invited"
          )}{" "}
          to join as{" "}
          <Badge variant="secondary" className="align-middle">
            {roleLabel(invitation.role)}
          </Badge>
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <AuthAlerts
          error={
            error ??
            (state === "membership_failed"
              ? "Something went wrong while joining — try again."
              : undefined)
          }
        />
        {user ? (
          <>
            {emailMismatch ? (
              <p className="text-center text-xs text-muted-foreground">
                This invitation was sent to{" "}
                <span className="font-medium">{invitation.email}</span> —
                you&apos;re signed in as{" "}
                <span className="font-medium">{signedInEmail}</span>. You can
                still accept it with this account.
              </p>
            ) : null}
            <form action={acceptInvitation}>
              <input type="hidden" name="token" value={token} />
              <Button type="submit" className="w-full">
                Accept invitation
              </Button>
            </form>
          </>
        ) : (
          <div className="grid gap-2">
            <p className="text-center text-xs text-muted-foreground">
              Sign in or create an account to accept — you&apos;ll come right
              back here.
            </p>
            <Button
              render={
                <Link
                  href={`/signup?next=${encodeURIComponent(invitePath)}&email=${encodeURIComponent(invitation.email)}`}
                />
              }
              className="w-full"
            >
              Create an account
            </Button>
            <Button
              render={
                <Link href={`/login?next=${encodeURIComponent(invitePath)}`} />
              }
              variant="outline"
              className="w-full"
            >
              I already have an account
            </Button>
          </div>
        )}
      </CardContent>
      <CardFooter className="justify-center text-xs text-muted-foreground">
        Sent to {invitation.email} · single-use · expires{" "}
        {new Date(invitation.expires_at).toLocaleDateString()}
      </CardFooter>
    </Card>
  );
}
