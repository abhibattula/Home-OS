import {
  Building2,
  Ellipsis,
  House,
  ListChecks,
  MessageSquare,
  type LucideIcon,
} from "lucide-react";

/** The five primary dashboard destinations (plan.md: Home/Properties/Tasks/Messages/More). */
export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export const DASHBOARD_NAV: NavItem[] = [
  { label: "Home", href: "/dashboard", icon: House },
  { label: "Properties", href: "/properties", icon: Building2 },
  { label: "Tasks", href: "/tasks", icon: ListChecks },
  { label: "Messages", href: "/messages", icon: MessageSquare },
  { label: "More", href: "/settings", icon: Ellipsis },
];

export function isNavItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
