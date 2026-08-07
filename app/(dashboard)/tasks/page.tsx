import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ListChecks } from "lucide-react";

import {
  listAssigneesByProperty,
  listScheduleAppliances,
  listTasks,
} from "@/lib/db/tasks";
import { getActiveMemberships, managedMemberships } from "@/lib/db/memberships";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { todayIso } from "@/lib/utils/dates";
import { unique } from "@/lib/utils/collections";
import { openTaskCount } from "@/lib/utils/tasks";
import { TaskDialog } from "@/components/features/tasks/TaskDialog";
import { TaskList } from "@/components/features/tasks/TaskList";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Tasks (T061, FR-024) — the whole portfolio's to-do list, plus your own.
 *
 * It spans every property rather than sitting inside one, because the question
 * this page answers is "what needs doing", and nobody asks that one building at
 * a time. RLS is what decides which tasks that is: a property's members see its
 * tasks, an assignee always sees theirs, and a personal task belongs to its
 * creator (0005). No membership check is repeated here.
 *
 * Grouping (overdue / today / this week / later / no date / done) is pure and
 * lives in lib/utils/tasks.ts so the page and tests/unit/tasks.test.ts cannot
 * disagree about what "overdue" means.
 */
export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const query = await searchParams;
  const propertyFilter =
    typeof query.property === "string" ? query.property : null;
  const today = todayIso();

  if (!isSupabaseConfigured()) redirect("/login");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const memberships = await getActiveMemberships(supabase, user.id);
  // Only owner|manager may create a task ON a property (the INSERT policy);
  // everyone can make a personal one, which is why an empty list is fine.
  const properties = managedMemberships(memberships).map((membership) => ({
    id: membership.property.id,
    name: membership.property.name,
  }));

  const all = await listTasks();
  const tasks = propertyFilter
    ? all.filter((task) => task.property_id === propertyFilter)
    : all;

  const [assignees, scheduleAppliances] = await Promise.all([
    listAssigneesByProperty(properties.map((property) => property.id)),
    listScheduleAppliances(
      unique(
        tasks
          .filter((task) => task.source === "schedule")
          .map((task) => task.source_id)
          .filter((id): id is string => typeof id === "string"),
      ),
    ),
  ]);

  const open = openTaskCount(tasks);
  const personal = all.filter((task) => task.property_id === null).length;

  const filterHref = (property: string | null) =>
    property ? `/tasks?property=${property}` : "/tasks";

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Tasks
          </h1>
          <p className="text-sm text-muted-foreground">
            {all.length === 0
              ? "Everything that needs doing, across every property and just for you."
              : open === 0
                ? `Nothing open — ${all.length} on the record.`
                : `${open} open of ${all.length}.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" render={<Link href="/calendar" />}>
            <CalendarDays data-icon="inline-start" />
            Calendar
          </Button>
          <TaskDialog properties={properties} assignees={assignees} />
        </div>
      </div>

      {properties.length > 1 || (properties.length > 0 && personal > 0) ? (
        <nav
          aria-label="Filter by property"
          className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4"
        >
          <Chip href={filterHref(null)} active={!propertyFilter}>
            Everything {all.length}
          </Chip>
          {properties.map((property) => (
            <Chip
              key={property.id}
              href={filterHref(property.id)}
              active={propertyFilter === property.id}
            >
              {property.name}{" "}
              {all.filter((task) => task.property_id === property.id).length}
            </Chip>
          ))}
        </nav>
      ) : null}

      {all.length === 0 ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <ListChecks className="mx-auto size-8 text-muted-foreground" />
            <CardTitle>Nothing to do yet</CardTitle>
            <CardDescription className="max-w-sm">
              Add something you keep meaning to get to. Recurring upkeep on your
              appliances turns into tasks here on its own, the morning it falls
              due.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TaskDialog properties={properties} assignees={assignees} />
          </CardContent>
        </Card>
      ) : tasks.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          Nothing matches that filter.
        </p>
      ) : (
        <TaskList
          tasks={tasks}
          today={today}
          properties={properties}
          assignees={assignees}
          scheduleAppliances={scheduleAppliances}
        />
      )}
    </div>
  );
}

function Chip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cn(
        "rounded-4xl border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors",
        active
          ? "border-cedar/40 bg-cedar/10 text-cedar"
          : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}
