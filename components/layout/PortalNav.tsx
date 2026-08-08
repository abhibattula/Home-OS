"use client";
/**
 * Portal bottom nav (T022): Overview / Maintenance / Lease / Messages for
 * one property. Simplified — no property switcher, no management surface.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, FileText, House, MessageSquare, Wrench } from "lucide-react";

import { cn } from "@/lib/utils";

export function PortalNav({ propertyId }: { propertyId: string }) {
  const pathname = usePathname();
  const base = `/portal/${propertyId}`;
  const items = [
    { label: "Overview", href: base, icon: House },
    { label: "Maintenance", href: `${base}/maintenance`, icon: Wrench },
    { label: "Lease", href: `${base}/lease`, icon: FileText },
    { label: "Messages", href: `${base}/messages`, icon: MessageSquare },
    { label: "Alerts", href: `${base}/notifications`, icon: Bell },
  ];

  return (
    <nav
      aria-label="Portal"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto grid max-w-2xl grid-cols-5">
        {items.map(({ label, href, icon: Icon }) => {
          const active =
            href === base ? pathname === base : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-14 flex-col items-center justify-center gap-1 text-xs transition-colors",
                active
                  ? "font-medium text-cedar"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-5" />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
