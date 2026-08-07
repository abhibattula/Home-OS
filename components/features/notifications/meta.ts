import {
  Banknote,
  Bell,
  CalendarClock,
  ListChecks,
  ShieldCheck,
  TriangleAlert,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import { CALENDAR_KIND_COLORS } from "@/lib/utils/calendar";

/**
 * How each `notifications.type` is drawn (T062).
 *
 * The column is free text on purpose (data-model.md) — a new kind of reminder
 * should not need a migration — so this is a lookup with a fallback rather than
 * an exhaustive record over an enum. An unknown type still renders: a bell, its
 * own words, and the neutral colour.
 *
 * The colours are the calendar's, deliberately: a rent reminder and a rent
 * event are the same fact seen twice, and giving them different colours would
 * be two vocabularies for one thing.
 */
export interface NotificationMeta {
  label: string;
  icon: LucideIcon;
  color: string;
}

const FALLBACK: NotificationMeta = {
  label: "Notification",
  icon: Bell,
  color: CALENDAR_KIND_COLORS.task,
};

const META: Record<string, NotificationMeta> = {
  rent_due: {
    label: "Rent",
    icon: Banknote,
    color: CALENDAR_KIND_COLORS.rent,
  },
  lease_ending: {
    label: "Lease",
    icon: CalendarClock,
    color: CALENDAR_KIND_COLORS.lease_end,
  },
  warranty_expiring: {
    label: "Warranty",
    icon: ShieldCheck,
    color: CALENDAR_KIND_COLORS.warranty,
  },
  appliance_aging: {
    label: "Appliance",
    icon: Wrench,
    color: CALENDAR_KIND_COLORS.maintenance,
  },
  task_due: {
    label: "Task",
    icon: ListChecks,
    color: CALENDAR_KIND_COLORS.task,
  },
  maintenance_emergency: {
    label: "Emergency",
    icon: TriangleAlert,
    color: CALENDAR_KIND_COLORS.lease_end,
  },
};

export function notificationMeta(type: string): NotificationMeta {
  return META[type] ?? FALLBACK;
}
