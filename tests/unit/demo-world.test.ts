/**
 * The seeded world, checked without a database (T077).
 *
 * `buildDemoWorld()` is pure, which is what makes this possible and what makes
 * it worth doing: the seeder itself cannot be run in CI (no Supabase), so these
 * are the assertions that would otherwise only be made by a human reading a
 * thousand rows. They deliberately check the things that go wrong silently —
 * a jsonb payload the UI cannot parse, a storage path RLS will refuse, two
 * active leases that trip the exclusion constraint, a lease date that will look
 * stale in a year.
 */
import { describe, expect, it } from "vitest";

import { LeaseExtraction } from "@/lib/ai/schemas/lease-extraction";
import { WarrantyExtraction } from "@/lib/ai/schemas/warranty-extraction";
import { TriageResult } from "@/lib/ai/schemas/triage";
import { parseLeasePolicies } from "@/lib/validators/lease";
import { demoClock } from "@/supabase/seed/demo-dates";
import { buildDemoWorld } from "@/supabase/seed/demo-world";

const AT = new Date("2026-08-19T14:30:00.000Z");
const USERS = {
  owner: "11111111-1111-4111-8111-111111111111",
  tenant: "22222222-2222-4222-8222-222222222222",
};

const clock = demoClock(AT);
const world = buildDemoWorld(clock, USERS);

const propertyIds = new Set(world.properties.map((property) => property.id!));

describe("shape", () => {
  it("builds exactly the two properties the plan names", () => {
    expect(world.properties.map((property) => property.name).sort()).toEqual([
      "Birchwood Duplex",
      "Maple Craftsman",
    ]);
    expect(world.properties.map((property) => property.mode).sort()).toEqual([
      "home",
      "rental",
    ]);
  });

  it("marks every property as demo data", () => {
    // The reset routine hunts by exactly this flag. A property without it
    // would survive the nightly purge and accumulate forever.
    for (const property of world.properties) {
      expect(property.is_demo).toBe(true);
    }
  });

  it("gives the home six rooms and the rental two units", () => {
    expect(world.rooms).toHaveLength(6);
    expect(world.units.map((unit) => unit.name)).toEqual(["Unit A", "Unit B"]);
  });

  it("stocks the home with appliances including one past its life", () => {
    const home = world.properties.find((p) => p.mode === "home")!;
    const homeAppliances = world.appliances.filter(
      (appliance) => appliance.property_id === home.id,
    );
    expect(homeAppliances.length).toBeGreaterThanOrEqual(8);

    const aged = world.appliances.filter((appliance) => {
      if (!appliance.purchase_date || !appliance.expected_lifespan_years) {
        return false;
      }
      const yearsOwned =
        (AT.getTime() - Date.parse(appliance.purchase_date)) /
        (365.25 * 24 * 3600 * 1000);
      return yearsOwned > appliance.expected_lifespan_years;
    });
    expect(aged.length).toBeGreaterThan(0);
  });

  it("scopes the demo tenant to the unit their lease is on", () => {
    const tenantMembership = world.members.find(
      (member) => member.user_id === USERS.tenant,
    )!;
    expect(tenantMembership.role).toBe("tenant");
    expect(tenantMembership.unit_id).toBeTruthy();

    // The portal's lease and "report an issue" screens both key off this: a
    // mismatch here is an empty portal with no error to explain it.
    const lease = world.leases.find(
      (candidate) =>
        candidate.unit_id === tenantMembership.unit_id &&
        candidate.status === "active",
    );
    expect(lease).toBeDefined();
    expect(
      world.leaseTenants.some(
        (occupant) =>
          occupant.lease_id === lease!.id && occupant.profile_id === USERS.tenant,
      ),
    ).toBe(true);
  });
});

describe("dates are relative to the clock", () => {
  it("has a live lease ending about six weeks out", () => {
    const ending = world.leases.find(
      (lease) => lease.status === "active" && lease.end_date === "2026-10-03",
    );
    expect(ending).toBeDefined();
  });

  it("never writes a date outside a plausible window around the clock", () => {
    // The failure this catches is a hard-coded year sneaking back in: every
    // date in the world should sit within a few decades of the seed instant
    // (appliances bought 22 years ago; warranties running a few years out).
    const dates = [
      ...world.leases.flatMap((lease) => [lease.start_date, lease.end_date]),
      ...world.expenses.map((expense) => expense.incurred_on),
      ...world.schedules.map((schedule) => schedule.next_due_on),
    ];
    for (const date of dates) {
      expect(date >= "2000-01-01").toBe(true);
      expect(date <= "2032-01-01").toBe(true);
    }
  });

  it("puts transactions in the current month and across the year", () => {
    const thisMonth = clock.today.slice(0, 7);
    const months = new Set(
      world.expenses.map((expense) => expense.incurred_on.slice(0, 7)),
    );
    // Month-to-date is the report screen's default range.
    expect(months.has(thisMonth)).toBe(true);
    expect(months.size).toBeGreaterThanOrEqual(12);
  });

  it("books both directions of money, with several categories each way", () => {
    const income = world.expenses.filter((row) => row.kind === "income");
    const expense = world.expenses.filter((row) => row.kind === "expense");
    expect(income.length).toBeGreaterThan(0);
    expect(expense.length).toBeGreaterThan(0);
    expect(new Set(income.map((row) => row.category)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(expense.map((row) => row.category)).size).toBeGreaterThanOrEqual(3);
  });

  it("keeps every amount a positive integer number of cents", () => {
    for (const row of world.expenses) {
      expect(Number.isInteger(row.amount_cents)).toBe(true);
      expect(row.amount_cents).toBeGreaterThan(0);
    }
  });
});

describe("constraints the database will enforce", () => {
  it("never puts two active leases on one unit at overlapping dates", () => {
    // leases_no_overlapping_active (0004_structure.sql) is an EXCLUDE
    // constraint with inclusive bounds — a lease ending the day another starts
    // is already an overlap.
    const active = world.leases.filter((lease) => lease.status === "active");
    for (const left of active) {
      for (const right of active) {
        if (left === right || left.unit_id !== right.unit_id) continue;
        const overlaps =
          left.start_date <= right.end_date && right.start_date <= left.end_date;
        expect(overlaps).toBe(false);
      }
    }
  });

  it("orders every lease term correctly", () => {
    for (const lease of world.leases) {
      expect(lease.end_date >= lease.start_date).toBe(true);
      expect(lease.rent_due_day).toBeGreaterThanOrEqual(1);
      expect(lease.rent_due_day).toBeLessThanOrEqual(31);
    }
  });

  it("gives each recurring transaction its next date", () => {
    // Not a database constraint but a Zod one (validators/expense.ts), and the
    // materializer reads exactly this column.
    for (const row of world.expenses) {
      if (row.recurrence && row.recurrence !== "none") {
        expect(row.next_occurs_on).toBeTruthy();
        expect(row.next_occurs_on! > clock.today).toBe(true);
      }
    }
  });

  it("keeps the tasks idempotency key unique", () => {
    // tasks_source_idempotency_idx: (source, source_id, due_on) where
    // source_id is not null.
    const keys = world.tasks
      .filter((task) => task.source_id)
      .map((task) => `${task.source}|${task.source_id}|${task.due_on}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("keeps notification dedupe keys unique per user", () => {
    // notifications_dedupe_key_idx: (user_id, dedupe_key) where dedupe_key is
    // not null. Two rows with the same key would abort the whole insert.
    const keys = world.notifications
      .filter((notification) => notification.dedupe_key)
      .map((notification) => `${notification.user_id}|${notification.dedupe_key}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("caps maintenance photos at ten per request", () => {
    for (const request of world.requests) {
      expect((request.photos ?? []).length).toBeLessThanOrEqual(10);
    }
  });
});

describe("storage", () => {
  it("writes every object under its own property's prefix", () => {
    // storage.objects policies read (storage.foldername(name))[1] as the
    // property id; a path that does not start with one is unreadable by
    // anybody, including the owner.
    for (const file of world.files) {
      const [first, second] = file.path.split("/");
      expect(propertyIds.has(first)).toBe(true);
      expect(["documents", "maintenance"]).toContain(second);
    }
  });

  it("backs every document row with an object, and vice versa", () => {
    const paths = new Set(world.files.map((file) => file.path));
    for (const document of world.documents) {
      expect(paths.has(document.storage_path)).toBe(true);
    }
    const documentPaths = new Set(
      world.documents.map((document) => document.storage_path),
    );
    const photoPaths = new Set(world.requests.flatMap((r) => r.photos ?? []));
    for (const file of world.files) {
      expect(documentPaths.has(file.path) || photoPaths.has(file.path)).toBe(true);
    }
  });

  it("generates a real PDF and a real PNG", () => {
    const pdf = world.files.find(
      (file) => file.contentType === "application/pdf" && file.body.kind === "bytes",
    );
    expect(pdf).toBeDefined();
    const pdfBytes = (pdf!.body as { kind: "bytes"; bytes: Uint8Array }).bytes;
    expect(Buffer.from(pdfBytes.subarray(0, 5)).toString("latin1")).toBe("%PDF-");
    expect(Buffer.from(pdfBytes).toString("latin1")).toContain("%%EOF");
    // The cross-reference table is what most readers reject a hand-rolled PDF
    // over: every entry has to be exactly twenty bytes.
    const text = Buffer.from(pdfBytes).toString("latin1");
    // indexOf, not lastIndexOf: the trailer's `startxref` keyword contains
    // "xref" too, and slicing from there would find no entries at all.
    const xref = text.slice(text.indexOf("xref"));
    // Split on the two-byte EOL each entry must end with, built from char
    // codes so no literal carriage return has to survive this source file.
    const entries = xref
      .split(String.fromCharCode(13, 10))
      .filter((line) => /^\d{10} \d{5} [nf]$/.test(line));
    // Six objects; the free entry shares its chunk with the `xref\n0 7\n`
    // header, so it is checked on its own.
    expect(entries).toHaveLength(6);
    expect(xref).toContain("0000000000 65535 f");
    for (const entry of entries) expect(entry).toHaveLength(18);

    const png = world.files.find((file) => file.contentType === "image/png");
    expect(png).toBeDefined();
    const pngBytes = (png!.body as { kind: "bytes"; bytes: Uint8Array }).bytes;
    expect([...pngBytes.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(Buffer.from(pngBytes).toString("latin1")).toContain("IHDR");
    expect(Buffer.from(pngBytes).toString("latin1")).toContain("IEND");
  });

  it("uploads both AI fixtures", () => {
    const fixtures = world.files
      .filter((file) => file.body.kind === "fixture")
      .map((file) => (file.body as { fixture: string }).fixture)
      .sort();
    expect(fixtures).toEqual(["sample-lease.pdf", "sample-warranty.pdf"]);
  });
});

describe("payloads the UI parses back out of jsonb", () => {
  it("stores a triage the schema accepts on every triaged request", () => {
    const triaged = world.requests.filter((request) => request.ai_triage);
    expect(triaged.length).toBeGreaterThanOrEqual(6);
    for (const request of triaged) {
      const parsed = TriageResult.safeParse(request.ai_triage);
      expect(parsed.success, `${request.title}: ${parsed.error?.message}`).toBe(
        true,
      );
    }
  });

  it("stores extraction results the review screens can read", () => {
    const lease = world.extractionJobs.find(
      (job) => job.job_type === "lease_extraction",
    );
    const warranty = world.extractionJobs.find(
      (job) => job.job_type === "warranty_extraction",
    );
    expect(LeaseExtraction.safeParse(lease?.result).success).toBe(true);
    expect(WarrantyExtraction.safeParse(warranty?.result).success).toBe(true);

    // Both are succeeded, so the review screen has something to show the
    // moment somebody opens it.
    expect(lease?.status).toBe("succeeded");
    expect(warranty?.status).toBe("succeeded");
    expect(lease?.model).toBe("mock");
  });

  it("stores lease policies in the four keys the lease pages read", () => {
    for (const lease of world.leases) {
      const policies = parseLeasePolicies(lease.policies);
      expect(typeof policies.pets_allowed).toBe("boolean");
      expect(typeof policies.smoking_allowed).toBe("boolean");
      expect(policies.utilities_included).toBeTruthy();
    }
  });

  it("stores warranty coverage under the one key the appliance page reads", () => {
    for (const warranty of world.warranties) {
      const coverage = warranty.coverage as { notes?: unknown };
      expect(typeof coverage.notes).toBe("string");
    }
  });

  it("stores assistant messages as a UIMessage part array", () => {
    expect(world.assistantMessages.length).toBeGreaterThan(0);
    for (const message of world.assistantMessages) {
      expect(Array.isArray(message.parts)).toBe(true);
      const [part] = message.parts as Array<{ type?: string; text?: string }>;
      expect(part.type).toBe("text");
      expect(typeof part.text).toBe("string");
    }
  });
});

describe("conversations", () => {
  it("hangs every request off a thread that exists", () => {
    const threadIds = new Set(world.threads.map((thread) => thread.id));
    for (const request of world.requests) {
      expect(threadIds.has(request.thread_id!)).toBe(true);
    }
  });

  it("seats a participant for every message sender", () => {
    const seats = new Set(
      world.threadParticipants.map((seat) => `${seat.thread_id}|${seat.user_id}`),
    );
    for (const message of world.messages) {
      expect(seats.has(`${message.thread_id}|${message.sender_id}`)).toBe(true);
    }
  });

  it("leaves the owner something unread", () => {
    // The unread rule (lib/db/messages.ts): a message from somebody else,
    // newer than my last_read_at. If nothing satisfies it the badge never
    // appears and the demo looks inert.
    const lastRead = new Map(
      world.threadParticipants
        .filter((seat) => seat.user_id === USERS.owner)
        .map((seat) => [seat.thread_id, seat.last_read_at ?? null]),
    );
    const unread = world.messages.filter((message) => {
      if (message.sender_id === USERS.owner) return false;
      if (!lastRead.has(message.thread_id)) return false;
      const readAt = lastRead.get(message.thread_id) ?? null;
      return readAt === null || message.created_at! > readAt;
    });
    expect(unread.length).toBeGreaterThan(0);
  });

  it("leaves the tenant something unread too", () => {
    const lastRead = new Map(
      world.threadParticipants
        .filter((seat) => seat.user_id === USERS.tenant)
        .map((seat) => [seat.thread_id, seat.last_read_at ?? null]),
    );
    const unread = world.messages.filter((message) => {
      if (message.sender_id === USERS.tenant) return false;
      if (!lastRead.has(message.thread_id)) return false;
      const readAt = lastRead.get(message.thread_id) ?? null;
      return readAt === null || message.created_at! > readAt;
    });
    expect(unread.length).toBeGreaterThan(0);
  });

  it("keeps messages in chronological order within a thread", () => {
    const byThread = new Map<string, string[]>();
    for (const message of world.messages) {
      const existing = byThread.get(message.thread_id) ?? [];
      existing.push(message.created_at!);
      byThread.set(message.thread_id, existing);
    }
    for (const stamps of byThread.values()) {
      expect([...stamps].sort()).toEqual(stamps);
    }
  });
});

describe("nothing renders an empty state", () => {
  it("spreads maintenance across statuses and priorities", () => {
    const statuses = new Set(world.requests.map((request) => request.status));
    for (const status of ["open", "assigned", "in_progress", "completed", "cancelled"]) {
      expect(statuses.has(status as never)).toBe(true);
    }
    const priorities = new Set(world.requests.map((request) => request.priority));
    expect(priorities.size).toBeGreaterThanOrEqual(3);
    expect(priorities.has("urgent")).toBe(true);
  });

  it("has exactly two open requests on the rental", () => {
    const rental = world.properties.find((p) => p.mode === "rental")!;
    const open = world.requests.filter(
      (request) => request.property_id === rental.id && request.status === "open",
    );
    expect(open).toHaveLength(2);
  });

  it("assigns a contractor from the owner's directory to a request", () => {
    const contractorIds = new Set(
      world.contractors.map((contractor) => contractor.id),
    );
    expect(world.contractors.length).toBeGreaterThan(0);
    const assigned = world.requests.filter(
      (request) => request.assigned_contractor_id,
    );
    expect(assigned.length).toBeGreaterThan(0);
    for (const request of assigned) {
      expect(contractorIds.has(request.assigned_contractor_id!)).toBe(true);
    }
  });

  it("covers every task bucket the task screen groups by", () => {
    const today = clock.today;
    const buckets = new Set<string>();
    for (const task of world.tasks) {
      if (task.completed_at) buckets.add("done");
      else if (!task.due_on) buckets.add("undated");
      else if (task.due_on < today) buckets.add("overdue");
      else if (task.due_on === today) buckets.add("today");
      else buckets.add("upcoming");
    }
    expect([...buckets].sort()).toEqual([
      "done",
      "overdue",
      "today",
      "undated",
      "upcoming",
    ]);
  });

  it("includes a personal task, which is what shows the task filters", () => {
    expect(world.tasks.some((task) => !task.property_id)).toBe(true);
  });

  it("gives both personas notifications, some unread", () => {
    for (const userId of [USERS.owner, USERS.tenant]) {
      const mine = world.notifications.filter(
        (notification) => notification.user_id === userId,
      );
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.some((notification) => !notification.read_at)).toBe(true);
    }
  });

  it("leaves a pending invitation that has not expired", () => {
    expect(world.invitations.length).toBeGreaterThan(0);
    for (const invitation of world.invitations) {
      expect(invitation.accepted_at ?? null).toBeNull();
      expect(Date.parse(invitation.expires_at)).toBeGreaterThan(AT.getTime());
    }
  });

  it("shares at least one document with tenants and files several categories", () => {
    expect(
      world.documents.some((document) => document.shared_with_tenants),
    ).toBe(true);
    expect(
      new Set(world.documents.map((document) => document.category)).size,
    ).toBeGreaterThanOrEqual(4);
  });

  it("gives the calendar something in every band it draws", () => {
    // calendar_events (0008) unions active leases, warranties with an expiry,
    // schedules and incomplete dated tasks.
    expect(world.leases.some((lease) => lease.status === "active")).toBe(true);
    expect(world.warranties.some((warranty) => warranty.expires_on)).toBe(true);
    expect(world.schedules.length).toBeGreaterThan(0);
    expect(
      world.tasks.some((task) => task.due_on && !task.completed_at),
    ).toBe(true);
  });
});

describe("nothing is dated in the future", () => {
  /**
   * Rebuilt on the 2nd at 06:00 — the awkward clock. `monthStarts()` includes
   * the current month, so anything that pins "the water bill lands on the 9th"
   * would land a week ahead; and the nightly cron resets at 06:00, so a
   * notification stamped at 08:00 "this morning" would be in the future.
   *
   * A future `incurred_on` is not cosmetic: the expense report's default range
   * is the 1st to *today*, so the row is filtered back out and the report reads
   * empty — the exact thing seeding the current month was for.
   */
  const earlyClock = demoClock(new Date("2026-08-02T06:00:00.000Z"));
  const early = buildDemoWorld(earlyClock, USERS);

  it("books no transaction after today", () => {
    for (const row of early.expenses) {
      expect(
        row.incurred_on <= earlyClock.today,
        `${row.category} on ${row.incurred_on}`,
      ).toBe(true);
    }
  });

  it("still books something inside the current month", () => {
    const thisMonth = earlyClock.today.slice(0, 7);
    expect(
      early.expenses.some((row) => row.incurred_on.startsWith(thisMonth)),
    ).toBe(true);
  });

  it("stamps no row as created or read in the future", () => {
    const stamps = [
      ...early.notifications.flatMap((row) => [row.created_at, row.read_at]),
      ...early.messages.map((row) => row.created_at),
      ...early.threads.map((row) => row.created_at),
      ...early.requests.flatMap((row) => [row.created_at, row.completed_at]),
      ...early.tasks.map((row) => row.completed_at),
    ].filter((stamp): stamp is string => typeof stamp === "string");

    for (const stamp of stamps) {
      expect(stamp <= earlyClock.now, stamp).toBe(true);
    }
  });

  it("never lets a conversation predate the thread it happens in", () => {
    const threadCreated = new Map(
      early.threads.map((thread) => [thread.id!, thread.created_at!]),
    );
    for (const message of early.messages) {
      expect(
        message.created_at! >= threadCreated.get(message.thread_id)!,
        `message in ${message.thread_id}`,
      ).toBe(true);
    }
  });

  it("never lets a conversation predate the request it is about", () => {
    const requestCreated = new Map(
      early.requests.map((request) => [request.thread_id!, request.created_at!]),
    );
    for (const message of early.messages) {
      const created = requestCreated.get(message.thread_id);
      if (!created) continue; // a property thread, not a maintenance one
      expect(message.created_at! >= created, message.body.slice(0, 40)).toBe(
        true,
      );
    }
  });

  it("closes a request only after its last message", () => {
    const lastMessage = new Map<string, string>();
    for (const message of early.messages) {
      const current = lastMessage.get(message.thread_id);
      if (!current || message.created_at! > current) {
        lastMessage.set(message.thread_id, message.created_at!);
      }
    }
    for (const request of early.requests) {
      if (!request.completed_at) continue;
      const last = lastMessage.get(request.thread_id!);
      if (!last) continue;
      expect(request.completed_at >= last, request.title).toBe(true);
    }
  });
});

describe("holds at every awkward clock", () => {
  // The seeder runs whenever somebody types the command and every night at
  // 06:00 UTC. These are the dates that break naive arithmetic: the first of a
  // month before the reminder hour, the 31st, the day after a leap day, and
  // the last day of a year.
  const clocks = [
    "2026-09-01T00:30:00.000Z",
    "2026-09-01T06:00:00.000Z",
    "2026-01-31T23:15:00.000Z",
    "2028-02-29T12:00:00.000Z",
    "2028-03-01T05:00:00.000Z",
    "2026-12-31T18:00:00.000Z",
  ];

  for (const iso of clocks) {
    it(`is coherent when seeded at ${iso}`, () => {
      const at = demoClock(new Date(iso));
      const built = buildDemoWorld(at, USERS);

      for (const row of built.expenses) {
        expect(row.incurred_on <= at.today, `${row.category} ${row.incurred_on}`).toBe(true);
        expect(row.amount_cents).toBeGreaterThan(0);
      }
      expect(
        built.expenses.some((row) =>
          row.incurred_on.startsWith(at.today.slice(0, 7)),
        ),
        "nothing in the current month",
      ).toBe(true);

      for (const lease of built.leases) {
        expect(lease.end_date >= lease.start_date).toBe(true);
      }
      const active = built.leases.filter((lease) => lease.status === "active");
      for (const left of active) {
        for (const right of active) {
          if (left === right || left.unit_id !== right.unit_id) continue;
          expect(
            left.start_date <= right.end_date && right.start_date <= left.end_date,
          ).toBe(false);
        }
      }

      const dedupe = built.notifications
        .filter((row) => row.dedupe_key)
        .map((row) => `${row.user_id}|${row.dedupe_key}`);
      expect(new Set(dedupe).size).toBe(dedupe.length);

      const notifiedAt = built.notifications.flatMap((row) => [
        row.created_at,
        row.read_at,
      ]);
      for (const stamp of notifiedAt) {
        if (typeof stamp === "string") expect(stamp <= at.now).toBe(true);
      }

      const threadCreated = new Map(
        built.threads.map((thread) => [thread.id!, thread.created_at!]),
      );
      for (const message of built.messages) {
        expect(message.created_at! >= threadCreated.get(message.thread_id)!).toBe(
          true,
        );
      }
    });
  }
});

describe("determinism", () => {
  it("builds the same world twice for the same clock, bar the ids", () => {
    const again = buildDemoWorld(clock, USERS);
    const strip = (value: unknown) =>
      JSON.stringify(value, (key, entry) =>
        key.endsWith("_id") || key === "id" || key === "storage_path" || key === "path" || key === "photos" || key === "token"
          ? undefined
          : entry,
      );
    expect(strip(again.leases)).toBe(strip(world.leases));
    expect(strip(again.expenses)).toBe(strip(world.expenses));
    expect(strip(again.messages)).toBe(strip(world.messages));
  });
});
