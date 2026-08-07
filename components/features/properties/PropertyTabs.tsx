"use client";
/**
 * Property tab bar (T020). Mode-aware: rentals get Units + Leases, homes get
 * Rooms. Most tabs are stubs until US2–US4 — the bar renders now so the
 * information architecture is visible; Settings works today (T023).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

import type { Enums } from "@/lib/db";
import { cn } from "@/lib/utils";

function tabsFor(propertyId: string, mode: Enums<"property_mode">) {
  const base = `/properties/${propertyId}`;
  const structure =
    mode === "rental"
      ? [
          { label: "Units", href: `${base}/units` },
          { label: "Leases", href: `${base}/leases` },
        ]
      : [{ label: "Rooms", href: `${base}/rooms` }];
  return [
    { label: "Overview", href: base },
    ...structure,
    { label: "Maintenance", href: `${base}/maintenance` },
    { label: "Appliances", href: `${base}/appliances` },
    { label: "Documents", href: `${base}/documents` },
    { label: "Expenses", href: `${base}/expenses` },
    { label: "Messages", href: `${base}/messages` },
    { label: "Settings", href: `${base}/settings` },
  ];
}

export function PropertyTabs({
  propertyId,
  mode,
}: {
  propertyId: string;
  mode: Enums<"property_mode">;
}) {
  const pathname = usePathname();
  const tabs = tabsFor(propertyId, mode);

  return (
    <nav
      aria-label="Property sections"
      className="scrollbar-none -mx-4 overflow-x-auto px-4"
    >
      <div className="flex w-max gap-1 border-b border-border">
        {tabs.map((tab) => {
          const active =
            tab.href === `/properties/${propertyId}`
              ? pathname === tab.href
              : pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors",
                active
                  ? "border-cedar font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
