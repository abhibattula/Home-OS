/**
 * Task bucketing (T061) — "what is late, what is today, what is this week".
 *
 * Pure and clock-free (the caller passes `today`), so the grouping the tasks
 * page renders is something tests/unit/tasks.test.ts can state directly: a task
 * due yesterday is overdue whatever time zone the server is in, and a completed
 * task is never overdue however late it was.
 *
 * Dates are `YYYY-MM-DD` and compare correctly as strings.
 */
import { addDays } from "./dates";

/**
 * "This week" means the next seven days, not "until Sunday". A list that empties
 * itself every Saturday night is a worse answer to "what is coming up" than a
 * rolling horizon, and it is the horizon the reminder pass already uses for
 * everything else (lib/utils/schedule.ts).
 */
export const WEEK_HORIZON_DAYS = 7;

export const TASK_BUCKETS = [
  "overdue",
  "today",
  "week",
  "later",
  "undated",
  "done",
] as const;

export type TaskBucket = (typeof TASK_BUCKETS)[number];

export const TASK_BUCKET_LABELS: Record<TaskBucket, string> = {
  overdue: "Overdue",
  today: "Today",
  week: "This week",
  later: "Later",
  undated: "No date",
  done: "Done",
};

export const TASK_BUCKET_HINTS: Record<TaskBucket, string> = {
  overdue: "Past their date and still open.",
  today: "Due today.",
  week: "Due in the next seven days.",
  later: "Further out.",
  undated: "Things to do, whenever.",
  done: "Recently ticked off.",
};

/** The columns bucketing reads. Anything with these two fields can be sorted. */
export interface BucketableTask {
  due_on: string | null;
  completed_at: string | null;
}

/**
 * Which bucket one task belongs in.
 *
 * `done` wins over everything: a completed task is finished, not late. That
 * ordering is the whole reason this is a function rather than five filters —
 * written as filters, "overdue" and "done" would both claim the same row.
 */
export function taskBucket(
  task: BucketableTask,
  today: string,
  horizonDays: number = WEEK_HORIZON_DAYS,
): TaskBucket {
  if (task.completed_at) return "done";
  if (!task.due_on) return "undated";
  if (task.due_on < today) return "overdue";
  if (task.due_on === today) return "today";

  let horizon: string;
  try {
    horizon = addDays(today, horizonDays);
  } catch {
    // A malformed `today` is a caller bug, not a reason to lose the list.
    return "later";
  }
  return task.due_on <= horizon ? "week" : "later";
}

/** Soonest first; undated by title; done most-recently-finished first. */
function compareWithin(
  bucket: TaskBucket,
  left: BucketableTask & { title?: string },
  right: BucketableTask & { title?: string },
): number {
  if (bucket === "done") {
    return (right.completed_at ?? "").localeCompare(left.completed_at ?? "");
  }
  if (left.due_on && right.due_on && left.due_on !== right.due_on) {
    return left.due_on.localeCompare(right.due_on);
  }
  return (left.title ?? "").localeCompare(right.title ?? "");
}

export interface TaskGroup<T> {
  bucket: TaskBucket;
  label: string;
  hint: string;
  tasks: T[];
}

/**
 * Every non-empty bucket, in the order a list should read them: what is late
 * first, what is finished last. Empty buckets are dropped — a heading over
 * nothing is a heading that has to be scrolled past.
 */
export function groupTasks<T extends BucketableTask & { title?: string }>(
  tasks: T[],
  today: string,
  horizonDays: number = WEEK_HORIZON_DAYS,
): TaskGroup<T>[] {
  const byBucket = new Map<TaskBucket, T[]>();
  for (const task of tasks) {
    const bucket = taskBucket(task, today, horizonDays);
    const existing = byBucket.get(bucket);
    if (existing) existing.push(task);
    else byBucket.set(bucket, [task]);
  }

  return TASK_BUCKETS.flatMap((bucket) => {
    const bucketTasks = byBucket.get(bucket);
    if (!bucketTasks || bucketTasks.length === 0) return [];
    return [
      {
        bucket,
        label: TASK_BUCKET_LABELS[bucket],
        hint: TASK_BUCKET_HINTS[bucket],
        tasks: [...bucketTasks].sort((left, right) =>
          compareWithin(bucket, left, right),
        ),
      },
    ];
  });
}

/** How many tasks still want doing — the number worth putting on a heading. */
export function openTaskCount(tasks: BucketableTask[]): number {
  return tasks.filter((task) => !task.completed_at).length;
}
