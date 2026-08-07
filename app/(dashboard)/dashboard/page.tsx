import Link from "next/link";
import { House, Users, Wrench } from "lucide-react";

import { listManagedProperties } from "@/lib/db/properties";
import { formatAddress } from "@/lib/utils/format";
import { NewPropertyDialog } from "@/components/features/properties/NewPropertyDialog";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Cross-property dashboard (T024): one card per managed property.
 * Placeholder visuals only — the floor-plan card signature arrives with the
 * /impeccable pass (T081); markup stays clean for that restyle.
 */
export default async function DashboardPage() {
  const properties = await listManagedProperties();

  return (
    <div className="grid gap-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Your properties
          </h1>
          <p className="text-sm text-muted-foreground">
            Everything with a roof, in one place.
          </p>
        </div>
        {properties.length > 0 ? <NewPropertyDialog /> : null}
      </div>

      {properties.length === 0 ? (
        <Card className="items-center gap-4 py-14 text-center">
          <CardHeader className="items-center">
            <House className="mx-auto size-10 text-cedar" />
            <CardTitle className="font-heading text-xl">
              Welcome to HomeOS
            </CardTitle>
            <CardDescription className="max-w-md">
              Start by creating your first property — your own home or a rental
              you manage. Rooms, units, people, and paperwork all hang off it.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <NewPropertyDialog
              trigger={<Button size="lg">Create your first property</Button>}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {properties.map((property) => {
            const address = formatAddress(property);
            return (
              <Link
                key={property.id}
                href={`/properties/${property.id}`}
                className="group rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Card className="h-full transition-colors group-hover:border-cedar/40">
                  <CardHeader>
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="font-heading text-base">
                        {property.name}
                      </CardTitle>
                      <PropertyModeBadge mode={property.mode} />
                    </div>
                    <CardDescription>
                      {address ?? "No address yet"}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex items-center gap-4 text-sm text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <Users className="size-3.5" />
                      {property.member_count}{" "}
                      {property.member_count === 1 ? "member" : "members"}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Wrench className="size-3.5" />0 open items
                    </span>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
