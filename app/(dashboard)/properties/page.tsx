import Link from "next/link";
import { House, Users } from "lucide-react";

import { listManagedProperties } from "@/lib/db/properties";
import { formatAddress } from "@/lib/utils/format";
import { NewPropertyDialog } from "@/components/features/properties/NewPropertyDialog";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

// Properties list + create dialog (T020, FR-002).
export default async function PropertiesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [params, properties] = await Promise.all([
    searchParams,
    listManagedProperties(),
  ]);
  const openNewDialog = params.new === "1";

  return (
    <div className="grid gap-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Properties
          </h1>
          <p className="text-sm text-muted-foreground">
            Every home and rental you manage.
          </p>
        </div>
        <NewPropertyDialog defaultOpen={openNewDialog} />
      </div>

      {properties.length === 0 ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <House className="mx-auto size-8 text-muted-foreground" />
            <CardTitle>No properties yet</CardTitle>
            <CardDescription>
              Create your first Home or Rental to get started — everything else
              hangs off a property.
            </CardDescription>
          </CardHeader>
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
                    <CardDescription className="flex items-center gap-1.5">
                      <Users className="size-3.5" />
                      {property.member_count}{" "}
                      {property.member_count === 1 ? "member" : "members"}
                    </CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
