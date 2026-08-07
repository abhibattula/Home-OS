/**
 * Task bucketing (T061) — lib/utils/tasks.ts.
 *
 * "Overdue" is the only word on the tasks page that can be wrong in a way
 * nobody notices until something is late, so it is pinned here rather than left
 * to a render: a completed task is never overdue, a task due today is not late
 * yet, and "this week" is a rolling seven days rather than "until Sunday".
 */
import { describe, expect, it } from "vitest";

import {
  groupTasks,
  openTaskCount,
  taskBucket,
  TASK_BUCKETS,
  TASK_BUCKET_LABELS,
  WEEK_HORIZON_DAYS,
} from "@/lib/utils/tasks";

const TODAY = "2026-08-07";

function task(due: string | null, completed: string | null = null, title = "t") {
  return { due_on: due, completed_at: completed, title };
}

describe("taskBucket", () => {
  it("puts yesterday's open task in overdue", () => {
    expect(taskBucket(task("2026-08-06"), TODAY)).toBe("overdue");
  });

  it("puts today's task in today, not overdue", () => {
    expect(taskBucket(task(TODAY), TODAY)).toBe("today");
  });

  it("puts the next seven days in this week, and the eighth in later", () => {
    expect(taskBucket(task("2026-08-08"), TODAY)).toBe("week");
    expect(taskBucket(task("2026-08-14"), TODAY)).toBe("week");
    expect(taskBucket(task("2026-08-15"), TODAY)).toBe("later");
  });

  it("respects a different horizon", () => {
    expect(taskBucket(task("2026-08-10"), TODAY, 2)).toBe("later");
    expect(taskBucket(task("2026-08-09"), TODAY, 2)).toBe("week");
    expect(WEEK_HORIZON_DAYS).toBe(7);
  });

  it("puts an undated task in its own bucket", () => {
    expect(taskBucket(task(null), TODAY)).toBe("undated");
  });

  it("lets done win over everything, however late it was", () => {
    expect(taskBucket(task("2020-01-01", "2026-08-07T09:00:00Z"), TODAY)).toBe(
      "done",
    );
    expect(taskBucket(task(null, "2026-08-07T09:00:00Z"), TODAY)).toBe("done");
  });

  it("survives a malformed today rather than throwing", () => {
    // String comparison still answers overdue/today; only the horizon needs
    // real date arithmetic, and that failing must not take the list down.
    expect(() => taskBucket(task("2026-09-01"), "9999-99-99")).not.toThrow();
    expect(TASK_BUCKETS).toContain(
      taskBucket(task("2026-09-01"), "9999-99-99"),
    );
  });
});

describe("groupTasks", () => {
  const tasks = [
    task("2026-08-20", null, "later one"),
    task("2026-08-06", null, "late one"),
    task(TODAY, null, "today one"),
    task("2026-08-09", null, "b this week"),
    task("2026-08-09", null, "a this week"),
    task(null, null, "someday"),
    task("2026-08-01", "2026-08-02T10:00:00Z", "finished"),
  ];

  it("reads late first and finished last", () => {
    expect(groupTasks(tasks, TODAY).map((group) => group.bucket)).toEqual([
      "overdue",
      "today",
      "week",
      "later",
      "undated",
      "done",
    ]);
  });

  it("drops empty buckets rather than heading them", () => {
    const groups = groupTasks([task("2026-08-06")], TODAY);
    expect(groups).toHaveLength(1);
    expect(groups[0].bucket).toBe("overdue");
    expect(groups[0].label).toBe(TASK_BUCKET_LABELS.overdue);
  });

  it("sorts soonest first inside a bucket, then by title", () => {
    const week = groupTasks(tasks, TODAY).find(
      (group) => group.bucket === "week",
    );
    expect(week?.tasks.map((entry) => entry.title)).toEqual([
      "a this week",
      "b this week",
    ]);
  });

  it("sorts the done bucket most recently finished first", () => {
    const groups = groupTasks(
      [
        task("2026-08-01", "2026-08-02T10:00:00Z", "older"),
        task("2026-08-01", "2026-08-05T10:00:00Z", "newer"),
      ],
      TODAY,
    );
    expect(groups[0].tasks.map((entry) => entry.title)).toEqual([
      "newer",
      "older",
    ]);
  });

  it("loses nothing: every task lands in exactly one group", () => {
    const groups = groupTasks(tasks, TODAY);
    expect(groups.reduce((total, group) => total + group.tasks.length, 0)).toBe(
      tasks.length,
    );
  });

  it("has a label for every bucket it can produce", () => {
    for (const bucket of TASK_BUCKETS) {
      expect(TASK_BUCKET_LABELS[bucket]).toBeTruthy();
    }
  });

  it("has nothing to say about no tasks", () => {
    expect(groupTasks([], TODAY)).toEqual([]);
  });
});

describe("openTaskCount", () => {
  it("counts what is still to do", () => {
    expect(
      openTaskCount([
        task("2026-08-06"),
        task(null),
        task("2026-08-01", "2026-08-02T10:00:00Z"),
      ]),
    ).toBe(2);
    expect(openTaskCount([])).toBe(0);
  });
});
