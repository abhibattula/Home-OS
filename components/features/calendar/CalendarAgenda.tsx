import Link from "next/link";
import { CalendarDays, ChevronRight } from "lucide-react";

import type { CalendarEvent } from "@/lib/db/calendar";
import {
  agendaDays,
  CALENDAR_KIND_COLORS,
  CALENDAR_KIND_LABELS,
} from "@/lib/utils/calendar";
import { cn } from "@/lib/utils";
import { formatIsoDate } from "@/lib/utils/format";
import { KindDot } from "@/components/features/calendar/KindDot";

/** "2026-08-10" → "Mon 10 Aug" — a heading, not a sentence. */
function dayHeading(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/**
 * The agenda (T060) — the same month, read as a list.
 *
 * This is the default at narrow widths, and it is not a fallback: a month grid
 * on a phone is seven columns of four-pixel text, whereas an agenda answers
 * "what is coming" in the order it is coming. Empty days simply are not there,
 * which is the other half of why it reads better on a small screen.
 */
export function CalendarAgenda({
  events,
  today,
}: {
  events: CalendarEvent[];
  today: string;
}) {
  const days = agendaDays(events);

  if (days.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-12 text-center">
        <CalendarDays className="mx-auto size-7 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium">Nothing dated this month</p>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
          Rent days, lease endings, warranty expiries, upkeep and tasks all land
          here as soon as they exist.
        </p>
      </div>
    );
  }

  return (
    <ol className="grid gap-4">
      {days.map(({ date, events: dayEvents }) => {
        const isToday = date === today;
        const past = date < today;

        return (
          <li key={date} className="grid gap-1.5">
            <h3
              className={cn(
                "flex items-baseline gap-2 text-sm font-medium",
                isToday
                  ? "text-cedar"
                  : past
                    ? "text-muted-foreground"
                    : "text-foreground",
              )}
            >
              {dayHeading(date)}
              {isToday ? (
                <span className="text-xs font-normal text-cedar">Today</span>
              ) : null}
              <span className="sr-only">{formatIsoDate(date)}</span>
            </h3>

            <ul className="grid gap-1">
              {dayEvents.map((event) => (
                <li key={`${event.source}-${event.sourceId}-${event.kind}`}>
                  <Link
                    href={event.href}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg border border-border border-l-[3px] bg-background px-3 py-2.5 transition-colors hover:bg-muted",
                      past && "opacity-70",
                    )}
                    style={{
                      borderLeftColor: CALENDAR_KIND_COLORS[event.kind],
                    }}
                  >
                    <KindDot kind={event.kind} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {event.title}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {CALENDAR_KIND_LABELS[event.kind]}
                        {event.propertyName ? ` · ${event.propertyName}` : ""}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}
