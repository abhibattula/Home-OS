import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight, List } from "lucide-react";

import {
  listCalendarEvents,
  listCalendarProperties,
} from "@/lib/db/calendar";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import {
  buildMonthGrid,
  CALENDAR_KINDS,
  CALENDAR_KIND_LABELS,
  isCalendarKind,
  isMonth,
  monthOf,
} from "@/lib/utils/calendar";
import { todayIso } from "@/lib/utils/dates";
import { CalendarAgenda } from "@/components/features/calendar/CalendarAgenda";
import { CalendarGrid } from "@/components/features/calendar/CalendarGrid";
import { KindDot } from "@/components/features/calendar/KindDot";
import { Button } from "@/components/ui/button";

/**
 * The calendar (T060, FR-023) — every dated fact in HomeOS, in one place.
 *
 * It reads `public.calendar_events`, the SECURITY INVOKER view that unions
 * rent projections, lease endings, warranty expiries, upkeep schedules and
 * open tasks (0008). Nothing is aggregated here and nothing is filtered for
 * permission: the view runs as the caller, so what comes back is what they were
 * always allowed to see (Constitution P1).
 *
 * TWO VIEWS, ONE WINDOW. The month grid and the agenda render the same query
 * over the same month, so switching between them cannot show different data.
 * With no `view` in the URL, CSS decides: agenda below `md`, grid above it —
 * a seven-column grid on a phone is unreadable, and a fixed default would be
 * wrong for half the people looking at it. Choosing explicitly pins it.
 *
 * FILTERS ARE LINKS, not client state, so a filtered month is a URL you can
 * send to whoever has to deal with it — the same rule the maintenance list
 * follows (T054).
 */
export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const query = await searchParams;
  const today = todayIso();

  const requestedMonth = typeof query.month === "string" ? query.month : null;
  const grid = buildMonthGrid(
    isMonth(requestedMonth) ? requestedMonth : monthOf(today),
  );

  const kindFilter =
    typeof query.kind === "string" && isCalendarKind(query.kind)
      ? query.kind
      : null;
  const propertyFilter =
    typeof query.property === "string" ? query.property : null;
  const view =
    query.view === "month" || query.view === "agenda" ? query.view : null;

  if (!isSupabaseConfigured()) redirect("/login");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [all, properties] = await Promise.all([
    listCalendarEvents(grid.from, grid.to, { propertyId: propertyFilter }),
    listCalendarProperties(),
  ]);

  const events = kindFilter
    ? all.filter((event) => event.kind === kindFilter)
    : all;

  // Counts come from the property-filtered set, not the kind-filtered one, so
  // a chip always says how many it would show rather than how many are showing.
  const countOfKind = (kind: string) =>
    all.filter((event) => event.kind === kind).length;

  const href = (next: {
    month?: string;
    kind?: string | null;
    property?: string | null;
    view?: string | null;
  }) => {
    const search = new URLSearchParams();
    const month = next.month ?? grid.month;
    const kind = next.kind === undefined ? kindFilter : next.kind;
    const property =
      next.property === undefined ? propertyFilter : next.property;
    const nextView = next.view === undefined ? view : next.view;

    if (month !== monthOf(today)) search.set("month", month);
    if (kind) search.set("kind", kind);
    if (property) search.set("property", property);
    if (nextView) search.set("view", nextView);

    const queryString = search.toString();
    return queryString ? `/calendar?${queryString}` : "/calendar";
  };

  const agendaHref = href({ view: "agenda" });

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Calendar
          </h1>
          <p className="text-sm text-muted-foreground">
            Rent, leases, warranties, upkeep and tasks — everything with a date,
            across every property.
          </p>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon-sm"
            render={<Link href={href({ month: grid.previousMonth })} />}
          >
            <ChevronLeft />
            <span className="sr-only">Previous month</span>
          </Button>
          <span className="min-w-36 text-center text-sm font-medium">
            {grid.label}
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            render={<Link href={href({ month: grid.nextMonth })} />}
          >
            <ChevronRight />
            <span className="sr-only">Next month</span>
          </Button>
          {grid.month === monthOf(today) ? null : (
            <Button
              variant="ghost"
              size="sm"
              render={<Link href={href({ month: monthOf(today) })} />}
            >
              Today
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-2">
        <nav
          aria-label="Filter by kind"
          className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4"
        >
          <Chip href={href({ kind: null })} active={!kindFilter}>
            Everything {all.length}
          </Chip>
          {CALENDAR_KINDS.map((kind) => {
            const count = countOfKind(kind);
            return (
              <Chip
                key={kind}
                href={href({ kind })}
                active={kindFilter === kind}
                disabled={count === 0}
              >
                <KindDot kind={kind} />
                {CALENDAR_KIND_LABELS[kind]} {count}
              </Chip>
            );
          })}
        </nav>

        {properties.length > 1 ? (
          <nav
            aria-label="Filter by property"
            className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4"
          >
            <Chip href={href({ property: null })} active={!propertyFilter}>
              All properties
            </Chip>
            {properties.map((property) => (
              <Chip
                key={property.id}
                href={href({ property: property.id })}
                active={propertyFilter === property.id}
              >
                {property.name}
              </Chip>
            ))}
          </nav>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {events.length === 0
            ? "Nothing dated this month."
            : `${events.length} dated ${events.length === 1 ? "thing" : "things"} in ${grid.label}.`}
        </p>
        <div
          role="group"
          aria-label="Calendar view"
          className="flex items-center gap-1"
        >
          <Button
            variant={view === "month" ? "secondary" : "ghost"}
            size="sm"
            render={<Link href={href({ view: "month" })} />}
          >
            <CalendarDays data-icon="inline-start" />
            Month
          </Button>
          <Button
            variant={view === "agenda" ? "secondary" : "ghost"}
            size="sm"
            render={<Link href={href({ view: "agenda" })} />}
          >
            <List data-icon="inline-start" />
            Agenda
          </Button>
        </div>
      </div>

      {/*
        No `view` in the URL means "let the viewport decide": agenda on a phone,
        grid on a desktop. Both are rendered and one is hidden, which costs a
        little markup and buys a correct default with no JavaScript and no
        layout shift after hydration.
      */}
      <div className={cn(view === "agenda" && "hidden", !view && "hidden md:block")}>
        <CalendarGrid
          grid={grid}
          events={events}
          today={today}
          agendaHref={agendaHref}
        />
      </div>
      <div className={cn(view === "month" && "hidden", !view && "md:hidden")}>
        <CalendarAgenda events={events} today={today} />
      </div>
    </div>
  );
}

function Chip({
  href,
  active,
  disabled,
  children,
}: {
  href: string;
  active: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      aria-disabled={disabled ? "true" : undefined}
      className={cn(
        "flex items-center gap-1.5 rounded-4xl border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors",
        active
          ? "border-cedar/40 bg-cedar/10 text-cedar"
          : "border-border text-muted-foreground hover:text-foreground",
        disabled && "opacity-50",
      )}
    >
      {children}
    </Link>
  );
}
