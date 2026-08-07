"use client";
/**
 * Desktop sidebar (T021): brand, property switcher, primary nav with active
 * states. Hidden on mobile (BottomTabBar takes over).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import {
  DASHBOARD_NAV,
  DASHBOARD_SECONDARY_NAV,
  isNavItemActive,
  type NavItem,
} from "@/components/layout/nav-items";
import {
  PropertySwitcher,
  type SwitcherProperty,
} from "@/components/layout/PropertySwitcher";

export function AppSidebar({
  properties,
}: {
  properties: SwitcherProperty[];
}) {
  const pathname = usePathname();

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col gap-4 border-r border-border bg-background p-4 md:flex">
      <Link
        href="/dashboard"
        className="px-1 font-heading text-lg font-semibold tracking-tight"
      >
        Home<span className="text-cedar">OS</span>
      </Link>

      <PropertySwitcher properties={properties} />

      <nav aria-label="Primary" className="grid gap-1">
        {DASHBOARD_NAV.map((item) => (
          <SidebarLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>

      <nav aria-label="Secondary" className="grid gap-1 border-t border-border pt-3">
        {DASHBOARD_SECONDARY_NAV.map((item) => (
          <SidebarLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>
    </aside>
  );
}

function SidebarLink({
  item: { label, href, icon: Icon },
  pathname,
}: {
  item: NavItem;
  pathname: string;
}) {
  const active = isNavItemActive(pathname, href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
        active
          ? "bg-cedar/10 font-medium text-cedar"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon className="size-4" />
      {label}
    </Link>
  );
}
