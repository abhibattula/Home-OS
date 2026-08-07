"use client";
/**
 * Property switcher (T021): dropdown over the caller's owner/manager
 * properties. Shows the property from the current URL when on a property
 * route, otherwise "All properties".
 */
import { useParams, useRouter } from "next/navigation";
import { Building2, Check, ChevronsUpDown, House, Plus } from "lucide-react";

import type { Enums } from "@/lib/db";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface SwitcherProperty {
  id: string;
  name: string;
  mode: Enums<"property_mode">;
}

export function PropertySwitcher({
  properties,
}: {
  properties: SwitcherProperty[];
}) {
  const router = useRouter();
  const params = useParams<{ propertyId?: string }>();
  const current = properties.find((p) => p.id === params.propertyId);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            className="w-full justify-between font-normal"
          >
            <span className="truncate">
              {current ? current.name : "All properties"}
            </span>
            <ChevronsUpDown className="text-muted-foreground" />
          </Button>
        }
      />
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel>Your properties</DropdownMenuLabel>
        {properties.length === 0 ? (
          <DropdownMenuItem disabled>No properties yet</DropdownMenuItem>
        ) : (
          properties.map((property) => (
            <DropdownMenuItem
              key={property.id}
              onClick={() => router.push(`/properties/${property.id}`)}
            >
              {property.mode === "home" ? <House /> : <Building2 />}
              <span className="flex-1 truncate">{property.name}</span>
              {property.id === current?.id ? <Check /> : null}
            </DropdownMenuItem>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/properties")}>
          <Building2 />
          All properties
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/properties?new=1")}>
          <Plus />
          New property
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
