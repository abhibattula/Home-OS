import Link from "next/link";

import type { CalendarEvent } from "@/lib/db/calendar";
import {
  CALENDAR_KIND_COLORS,
  groupByDate,
  WEEKDAY_LABELS,
  type CalendarMonthGrid,
} from "@/lib/utils/calendar";
import { cn } from "@/lib/utils";
import { KindDot } from "@/components/features/calendar/KindDot";

/** Events shown in a cell before the rest are rolled into a "+N more" link. */
const PER_CELL = 3;

/**
 * The month grid (T060) — a table, because that is what it is.
 *
 * A calendar month is a two-dimensional grid of dates with row and column
 * meaning, so it is marked up as a `<table>` with real `<th>` weekday headers
 * rather than as a pile of divs: a screen reader then announces "Tuesday, 12"
 * for the cell instead of a bare number, and keyboard users get the browser's
 * own table semantics for free.
 *
 * Every event is a link straight to the record it came from — a calendar is a
 * lens over other people's data, not a place things live.
 */
export function CalendarGrid({
  grid,
  events,
  today,
  agendaHref,
}: {
  grid: CalendarMonthGrid;
  events: CalendarEvent[];
  /** `YYYY-MM-DD`, resolved on the server so the ring never hydrates wrong. */
  today: string;
  /** Where "+N more" goes — the same month, read as a list. */
  agendaHref: string;
}) {
  const byDate = groupByDate(events);

  return (
    <div className="scrollbar-none -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <table className="w-full min-w-[44rem] table-fixed border-collapse">
        <caption className="sr-only">{grid.label}</caption>
        <thead>
          <tr>
            {WEEKDAY_LABELS.map((weekday) => (
              <th
                key={weekday}
                scope="col"
                className="pb-2 text-xs font-medium text-muted-foreground"
              >
                {weekday}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.weeks.map((week) => (
            <tr key={week[0].date}>
              {week.map((day) => {
                const dayEvents = byDate.get(day.date) ?? [];
                const isToday = day.date === today;
                const shown = dayEvents.slice(0, PER_CELL);
                const hidden = dayEvents.length - shown.length;

                return (
                  <td
                    key={day.date}
                    className={cn(
                      "h-24 border border-border align-top",
                      day.inMonth ? "bg-background" : "bg-muted/40",
                    )}
                  >
                    <div className="flex h-full flex-col gap-1 p-1.5">
                      <span
                        className={cn(
                          "grid size-5 shrink-0 place-items-center rounded-full text-xs tabular-nums",
                          isToday
                            ? "bg-cedar font-semibold text-plaster"
                            : day.inMonth
                              ? "text-foreground"
                              : "text-muted-foreground",
                        )}
                      >
                        {Number(day.date.slice(8, 10))}
                      </span>

                      <div className="grid gap-0.5">
                        {shown.map((event) => (
                          <Link
                            key={`${event.source}-${event.sourceId}-${event.kind}-${event.date}`}
                            href={event.href}
                            title={`${event.title}${event.propertyName ? ` — ${event.propertyName}` : ""}`}
                            className="flex items-center gap-1 rounded-sm border-l-[2px] bg-muted/70 px-1 py-0.5 text-[11px] leading-tight transition-colors hover:bg-muted"
                            style={{
                              borderLeftColor: CALENDAR_KIND_COLORS[event.kind],
                            }}
                          >
                            <KindDot kind={event.kind} className="size-1.5" />
                            <span className="truncate">{event.title}</span>
                          </Link>
                        ))}
                        {hidden > 0 ? (
                          <Link
                            href={agendaHref}
                            className="px-1 text-[11px] text-muted-foreground hover:text-cedar"
                          >
                            +{hidden} more
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
