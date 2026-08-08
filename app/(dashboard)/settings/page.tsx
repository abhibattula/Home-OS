import Link from "next/link";
import { redirect } from "next/navigation";
import { Check, CircleAlert, Info, Pencil, Trash2 } from "lucide-react";

import { deleteContractor, listContractors } from "@/lib/db/contractors";
import { updateProfile } from "@/lib/db/profile";
import { DEMO_CREDENTIALS_LOCKED_MESSAGE } from "@/lib/demo/accounts";
import { pushPublicKey } from "@/lib/push/server";
import { createClient } from "@/lib/supabase/server";
import { ContractorDialog } from "@/components/features/contractors/ContractorDialog";
import { PushToggle } from "@/components/features/settings/PushToggle";
import { ConfirmDeleteDialog } from "@/components/features/shared/ConfirmDeleteDialog";
import { InstallPrompt } from "@/components/layout/InstallPrompt";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Account settings (T037, extended for T063 and T082): your profile,
 * notifications on this device, installing HomeOS on this device, and the
 * contractor phonebook.
 *
 * Contractors are personal, not per-property — every policy on the table is
 * `owner_id = auth.uid()`, so this list follows you across every property you
 * manage.
 *
 * The VAPID public key is read here, on the server, and handed to the toggle as
 * a prop. That keeps the env var named exactly what lib/push/server.ts reads
 * (`VAPID_PUBLIC_KEY`) instead of needing a `NEXT_PUBLIC_` twin that could
 * drift from it — and a null simply renders the card in its "not configured
 * here" state rather than a switch that does nothing.
 */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const query = await searchParams;
  const error = typeof query.error === "string" ? query.error : undefined;
  const notice = typeof query.notice === "string" ? query.notice : undefined;
  const saved = query.saved === "1";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, contractors] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, email, is_demo")
      .eq("id", user.id)
      .maybeSingle(),
    listContractors(),
  ]);

  const isDemo = profile?.is_demo === true;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Settings
        </h1>
        <p className="text-sm text-muted-foreground">
          Your account and the people you call. Per-property members live on
          each property&apos;s Settings tab.
        </p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {notice ? (
        <Alert>
          <Info />
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}
      {saved ? (
        <Alert>
          <Check />
          <AlertDescription>Settings saved.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>
            How you appear to everyone you share a property with.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {/* FR-033: a shared demo account keeps its identity, or the next
              visitor arrives to somebody else's edits. Explained, not enforced
              with a shrug — the server action refuses it too. */}
          {isDemo ? (
            <Alert>
              <Info />
              <AlertDescription>
                {DEMO_CREDENTIALS_LOCKED_MESSAGE}
              </AlertDescription>
            </Alert>
          ) : null}
          <form action={updateProfile} className="grid max-w-lg gap-4">
            <div className="grid gap-2">
              <Label htmlFor="profile-name">Display name</Label>
              <Input
                id="profile-name"
                name="full_name"
                defaultValue={profile?.full_name ?? ""}
                maxLength={120}
                readOnly={isDemo}
                disabled={isDemo}
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="profile-email">Email</Label>
              <Input
                id="profile-email"
                value={profile?.email ?? user.email ?? ""}
                readOnly
                disabled
              />
              <p className="text-xs text-muted-foreground">
                Your sign-in address. Changing it isn&apos;t supported yet.
              </p>
            </div>
            <div>
              <Button type="submit" disabled={isDemo}>
                Save changes
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Notifications</CardTitle>
          <CardDescription>
            Reminders always land in your{" "}
            <Link href="/notifications" className="underline hover:text-cedar">
              notification centre
            </Link>
            . Turn on push and this browser will also raise a banner when rent
            is due, a lease is ending, cover is about to lapse, or something
            urgent is reported.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PushToggle vapidPublicKey={pushPublicKey()} />
        </CardContent>
      </Card>

      {/* Sits beside Notifications because on iPhone the two are the same
          question: Safari only pushes to an installed app. The card draws
          itself only when there is something to install — already installed,
          or a browser that has no install to offer, and it renders nothing
          rather than an empty panel. */}
      <InstallPrompt variant="section" />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <CardTitle>Contractors</CardTitle>
              <CardDescription>
                Your phonebook — the plumber, the roofer, the one who answers on
                a Sunday. Assignable to work without an account.
              </CardDescription>
            </div>
            <ContractorDialog />
          </div>
        </CardHeader>
        <CardContent>
          {contractors.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center">
              <p className="text-sm font-medium">No contractors yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                Add the people you already call. Nobody else can see this list.
              </p>
              <div className="mt-4 flex justify-center">
                <ContractorDialog />
              </div>
            </div>
          ) : (
            <div className="scrollbar-none -mx-4 overflow-x-auto px-4">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <caption className="sr-only">Your contractors</caption>
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Name
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Trade
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Phone
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Email
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Notes
                    </th>
                    <th scope="col" className="py-2">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {contractors.map((contractor) => (
                    <tr
                      key={contractor.id}
                      className="border-b border-border last:border-0"
                    >
                      <th
                        scope="row"
                        className="py-2.5 pr-3 font-medium whitespace-nowrap"
                      >
                        {contractor.name}
                      </th>
                      <td className="py-2.5 pr-3 text-muted-foreground">
                        {contractor.trade ?? "—"}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums">
                        {contractor.phone ? (
                          <a
                            href={`tel:${contractor.phone}`}
                            className="hover:text-cedar"
                          >
                            {contractor.phone}
                          </a>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        {contractor.email ? (
                          <a
                            href={`mailto:${contractor.email}`}
                            className="hover:text-cedar"
                          >
                            {contractor.email}
                          </a>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="max-w-[16rem] py-2.5 pr-3 text-muted-foreground">
                        <span className="line-clamp-2">
                          {contractor.notes ?? "—"}
                        </span>
                      </td>
                      <td className="py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <ContractorDialog
                            contractor={contractor}
                            trigger={
                              <Button variant="ghost" size="icon-sm">
                                <Pencil />
                                <span className="sr-only">
                                  Edit {contractor.name}
                                </span>
                              </Button>
                            }
                          />
                          <ConfirmDeleteDialog
                            action={deleteContractor}
                            fields={{ id: contractor.id }}
                            title={`Remove ${contractor.name}?`}
                            description="They disappear from your phonebook. Work already assigned to them keeps its record."
                            confirmLabel="Remove"
                            trigger={
                              <Button variant="ghost" size="icon-sm">
                                <Trash2 />
                                <span className="sr-only">
                                  Remove {contractor.name}
                                </span>
                              </Button>
                            }
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
