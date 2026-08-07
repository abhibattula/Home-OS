import {
  Bell,
  Building2,
  CalendarDays,
  Ellipsis,
  House,
  ListChecks,
  MessageSquare,
  Sparkles,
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

/**
 * Destinations that exist but do not earn a thumb-sized slot (T060/T062/T071).
 * The mobile bar is deliberately five wide — a sixth tab makes every tab worse
 * — so these live in the desktop sidebar, and on a phone they are reached from
 * the bell, from the tasks page, and from Settings.
 */
export const DASHBOARD_SECONDARY_NAV: NavItem[] = [
  { label: "Calendar", href: "/calendar", icon: CalendarDays },
  { label: "Assistant", href: "/assistant", icon: Sparkles },
  { label: "Notifications", href: "/notifications", icon: Bell },
];

export function isNavItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
