import { notFound, redirect } from "next/navigation";
import { CircleAlert, Check } from "lucide-react";

import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import {
  listPendingInvitations,
  listPropertyMembers,
} from "@/lib/db/members";
import { revokeInvitation } from "@/lib/db/invitations";
import { updateProperty } from "@/lib/db/properties";
import { listUnits } from "@/lib/db/structure";
import { getSiteUrl } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { initials, roleLabel } from "@/lib/utils/format";
import { CopyButton } from "@/components/features/members/CopyButton";
import { InviteMemberDialog } from "@/components/features/members/InviteMemberDialog";
import { RemoveMemberDialog } from "@/components/features/members/RemoveMemberDialog";
import { DeletePropertyDialog } from "@/components/features/properties/DeletePropertyDialog";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Property settings (T023): member list, invite dialog, pending invitations
 * with copyable links + revoke, remove member, property details edit, and
 * the delete danger zone. Owner|manager only.
 */
export default async function PropertySettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ propertyId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ propertyId }, query] = await Promise.all([params, searchParams]);
  const error = typeof query.error === "string" ? query.error : undefined;
  const saved = query.saved === "1";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const membership = await getMembershipForProperty(supabase, user.id, propertyId);
  if (!membership) notFound();
  if (!MANAGEMENT_ROLES.includes(membership.role)) {
    redirect(`/portal/${propertyId}`);
  }

  const property = membership.property;
  const [members, invitations, units] = await Promise.all([
    listPropertyMembers(supabase, propertyId),
    listPendingInvitations(supabase, propertyId),
    // Rentals only: the invite dialog needs units to scope a tenant to.
    property.mode === "rental" ? listUnits(propertyId) : Promise.resolve([]),
  ]);
  const siteUrl = getSiteUrl();
  const unitNames = new Map(units.map((unit) => [unit.id, unit.name]));

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {property.name}
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        <p className="text-sm text-muted-foreground">Settings</p>
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      {error ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {saved ? (
        <Alert>
          <Check />
          <AlertDescription>Property details saved.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div className="grid gap-1.5">
              <CardTitle>Members</CardTitle>
              <CardDescription>
                Who can see this property, and as what. Removal cuts access
                immediately.
              </CardDescription>
            </div>
            <InviteMemberDialog propertyId={propertyId} units={units} />
          </div>
        </CardHeader>
        <CardContent className="grid gap-3">
          {members.map((member) => {
            const name =
              member.profile?.full_name ??
              member.profile?.email ??
              "Unknown member";
            return (
              <div key={member.id} className="flex items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-cedar/10 text-xs font-medium text-cedar">
                  {initials(name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{name}</p>
                  {member.profile?.email && member.profile.full_name ? (
                    <p className="truncate text-xs text-muted-foreground">
                      {member.profile.email}
                    </p>
                  ) : null}
                </div>
                {member.unit_id && unitNames.has(member.unit_id) ? (
                  <Badge variant="outline">
                    {unitNames.get(member.unit_id)}
                  </Badge>
                ) : null}
                <Badge variant="secondary">{roleLabel(member.role)}</Badge>
                {member.role !== "owner" ? (
                  <RemoveMemberDialog
                    memberId={member.id}
                    propertyId={propertyId}
                    memberName={name}
                  />
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending invitations</CardTitle>
          <CardDescription>
            Single-use links, valid for 14 days. Copy a link to deliver it
            yourself — handy when email isn&apos;t configured.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {invitations.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No pending invitations.
            </p>
          ) : (
            invitations.map((invitation) => {
              const expired = invitation.expired;
              return (
                <div
                  key={invitation.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {invitation.email}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {roleLabel(invitation.role)}
                      {invitation.unit_id && unitNames.has(invitation.unit_id)
                        ? ` · ${unitNames.get(invitation.unit_id)}`
                        : ""}{" "}
                      ·{" "}
                      {expired
                        ? "Expired"
                        : `Expires ${new Date(invitation.expires_at).toLocaleDateString()}`}
                    </p>
                  </div>
                  {expired ? (
                    <Badge variant="destructive">Expired</Badge>
                  ) : (
                    <CopyButton
                      value={`${siteUrl}/invite/${invitation.token}`}
                      label="Copy link"
                    />
                  )}
                  <form action={revokeInvitation}>
                    <input
                      type="hidden"
                      name="invitationId"
                      value={invitation.id}
                    />
                    <input type="hidden" name="propertyId" value={propertyId} />
                    <Button type="submit" variant="ghost" size="sm">
                      Revoke
                    </Button>
                  </form>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Property details</CardTitle>
          <CardDescription>Name and address.</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={updateProperty} className="grid max-w-lg gap-4">
            <input type="hidden" name="id" value={propertyId} />
            <div className="grid gap-2">
              <Label htmlFor="settings-name">Name</Label>
              <Input
                id="settings-name"
                name="name"
                defaultValue={property.name}
                maxLength={120}
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="settings-address1">Street address</Label>
              <Input
                id="settings-address1"
                name="address_line1"
                defaultValue={property.address_line1 ?? ""}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="settings-address2">Address line 2</Label>
              <Input
                id="settings-address2"
                name="address_line2"
                defaultValue={property.address_line2 ?? ""}
              />
            </div>
            <div className="grid grid-cols-[1fr_5rem_6rem] gap-2">
              <div className="grid gap-2">
                <Label htmlFor="settings-city">City</Label>
                <Input
                  id="settings-city"
                  name="city"
                  defaultValue={property.city ?? ""}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="settings-state">State</Label>
                <Input
                  id="settings-state"
                  name="state"
                  defaultValue={property.state ?? ""}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="settings-postal">ZIP</Label>
                <Input
                  id="settings-postal"
                  name="postal_code"
                  defaultValue={property.postal_code ?? ""}
                />
              </div>
            </div>
            <div>
              <Button type="submit">Save changes</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="border-destructive/30">
        <CardHeader>
          <CardTitle>Danger zone</CardTitle>
          <CardDescription>
            Deleting a property removes it for every member.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <DeletePropertyDialog
            propertyId={propertyId}
            propertyName={property.name}
          />
        </CardFooter>
      </Card>
    </div>
  );
}
