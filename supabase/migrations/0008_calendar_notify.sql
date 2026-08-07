-- 0008_calendar_notify.sql — HomeOS US5 calendar + notifications (T058)
-- notifications, push_subscriptions, the bounded rent projection and the
-- calendar_events SECURITY INVOKER view built on it, the emergency fan-out
-- function the maintenance triage calls, the provenance column recurring
-- expenses need to be materialized exactly once, and the indexes the daily
-- cron's due-item scans read (T059).
--
-- Conventions (data-model.md): UUID PKs via gen_random_uuid(), created_at
-- timestamptz default now() on every table. Ordering mirrors 0004–0007:
-- tables -> deferred columns -> helper functions -> triggers -> view -> RLS
-- policies -> grants. Enums all exist from 0001.
--
-- The shape of this milestone in one paragraph: everything in HomeOS that has
-- a date is already stored somewhere, so the calendar is a *view* rather than a
-- table — one query over five relations, with the underlying RLS still doing
-- the deciding. The daily cron then reads the same relations directly (it runs
-- as the service role, so RLS does not apply to it) and turns dates into rows:
-- tasks for the recurrences that came due, notifications for the deadlines
-- coming up. `notifications` is the only new fact in the system.

-- ---------------------------------------------------------------------------
-- notifications — the in-app inbox and the single record of a reminder having
-- been sent (data-model.md §Money, tasks, notifications).
--
-- `dedupe_key` is the addition to the spec'd column list, and it is what makes
-- the daily cron safe to run twice: the reminder pass names the *fact* it is
-- announcing ("rent for lease X on 2026-09-01", "lease Y is 60 days out")
-- rather than the moment it ran, so a second sweep on the same day — or a
-- retried invocation, or a manual `curl` while debugging — inserts nothing.
-- Nullable, because a one-off notification that should always land (an
-- emergency raised twice about two different faults) simply omits it.
--
-- `type` is free text on purpose (data-model.md): the vocabulary in use is
-- rent_due, lease_ending, warranty_expiring, appliance_aging, task_due and
-- maintenance_emergency, and a new kind of reminder should not need a
-- migration. lib/db/notifications.ts owns the list.
-- ---------------------------------------------------------------------------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  link_path text,
  read_at timestamptz,
  -- Stamped by the email mirror (T064). Web push (T063) records its own
  -- delivery separately; the channels are independent by contract (FR-027).
  email_sent_at timestamptz,
  dedupe_key text,
  created_at timestamptz not null default now()
);

comment on table public.notifications is
  'In-app notification inbox, one row per user per fact. Insert is the single entry point of the fan-out (contracts/api-routes.md §Notification fan-out contract); email and push are best-effort mirrors of a row that already exists.';

comment on column public.notifications.dedupe_key is
  'Names the fact being announced, not the run that announced it. Unique per user (partial index below), so the daily cron is safe to run twice.';

-- The notification centre and the bell: newest first, per user.
create index notifications_user_created_at_idx
  on public.notifications (user_id, created_at desc);

-- The unread badge — a partial index, because the read half of the table grows
-- forever and is never counted.
create index notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null;

-- Idempotency (T059). Partial so an un-keyed notification is unconstrained.
create unique index notifications_dedupe_key_idx
  on public.notifications (user_id, dedupe_key)
  where dedupe_key is not null;

-- ---------------------------------------------------------------------------
-- push_subscriptions — one row per browser/device that granted permission
-- (data-model.md). The endpoint is the subscription's identity, so it is
-- globally unique: re-subscribing the same browser must replace the row, not
-- accumulate dead endpoints that every send then has to time out against.
-- ---------------------------------------------------------------------------

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

comment on table public.push_subscriptions is
  'Web Push endpoints per user (T063). Strictly user-scoped: nobody can read or write anybody else''s, which is what keeps a subscription from being harvested and pushed to.';

-- "Where do I send this user's push?" — the only read pattern.
create index push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

-- ---------------------------------------------------------------------------
-- expenses.generated_from_id — provenance for a materialized recurrence.
--
-- `tasks` already carries (source, source_id) and a partial unique index over
-- (source, source_id, due_on) from 0005, which is what makes the schedule
-- materializer exactly-once. Recurring expenses had no equivalent, so a cron
-- run that inserted the occurrence and then failed to advance the template
-- would book the same rent twice on the next run. This column plus the index
-- below give recurring money the same guarantee the tasks side already had.
-- ---------------------------------------------------------------------------

alter table public.expenses
  add column generated_from_id uuid references public.expenses (id) on delete set null;

comment on column public.expenses.generated_from_id is
  'The recurring template this occurrence was materialized from (daily cron, T059). Null for anything a human entered.';

create unique index expenses_generated_idempotency_idx
  on public.expenses (generated_from_id, incurred_on)
  where generated_from_id is not null;

-- ---------------------------------------------------------------------------
-- Indexes for the daily cron's due-item scans (T059).
--
-- The cron runs as the service role, so RLS does not filter it and every duty
-- is a plain range scan over one table. These are the four that had no index
-- shaped for the predicate; maintenance_schedules (next_due_on) and warranties
-- (expires_on) already got theirs in 0005.
-- ---------------------------------------------------------------------------

-- "Recurring templates whose next occurrence has arrived."
create index expenses_recurring_next_occurs_idx
  on public.expenses (next_occurs_on)
  where recurrence <> 'none' and next_occurs_on is not null;

-- "Active leases" — the rent projection and the 90/60/30 renewal milestones.
create index leases_status_end_date_idx
  on public.leases (status, end_date);

-- "Appliances with enough information to be old." The age itself
-- (purchase_date + expected_lifespan_years) cannot be indexed without an
-- immutable expression, so the predicate narrows the scan to the rows that
-- could possibly qualify and the cron does the arithmetic.
create index appliances_lifespan_idx
  on public.appliances (purchase_date)
  where purchase_date is not null and expected_lifespan_years is not null;

-- "Tasks due today that are still open."
create index tasks_open_due_on_idx
  on public.tasks (due_on)
  where completed_at is null and due_on is not null;

-- ---------------------------------------------------------------------------
-- public.rent_due_dates — THE rent projection, spelled once.
--
-- A lease says "rent is due on the 5th"; a calendar needs dates. A view cannot
-- generate an unbounded series, so the projection is always asked for a window
-- and the caller supplies it (the view's window is documented at its own
-- definition below).
--
-- Two rules matter and both are tested from the TypeScript twin of this
-- function (`rentDueDates` in lib/utils/schedule.ts, tests/unit/materializer):
--
--   1. **Clamping.** A rent_due_day of 31 in February is the 28th (29th in a
--      leap year), never nothing and never the 3rd of March. That is what the
--      `least(p_rent_due_day, days-in-that-month)` does.
--   2. **Truncation to the term.** The series is clipped to the lease's own
--      start and end, so a lease that begins mid-window does not project rent
--      for months before anyone lived there.
--
-- IMMUTABLE: the answer depends only on the arguments. `current_date` belongs
-- to the caller, which is why the window is a parameter rather than baked in.
--
-- The daily cron deliberately does NOT call this over RPC — that would be one
-- round trip per lease — and uses the TypeScript twin instead. The two are one
-- rule with two spellings; change them together.
-- ---------------------------------------------------------------------------

create or replace function public.rent_due_dates(
  p_start_date date,
  p_end_date date,
  p_rent_due_day integer,
  p_from date,
  p_to date
)
returns setof date
language sql
immutable
set search_path = ''
as $$
  with bounds as (
    select
      greatest(p_start_date, p_from) as window_start,
      least(p_end_date, p_to) as window_end
  )
  select due.due_on
  from bounds b
  cross join lateral generate_series(
    date_trunc('month', b.window_start::timestamp),
    date_trunc('month', b.window_end::timestamp),
    interval '1 month'
  ) as m (month_start)
  cross join lateral (
    select
      m.month_start::date
      + (
          least(
            p_rent_due_day,
            extract(day from (m.month_start + interval '1 month' - interval '1 day'))::integer
          ) - 1
        ) as due_on
  ) due
  -- greatest()/least() ignore nulls rather than propagating them, so the null
  -- guard is explicit: a lease missing a term must project nothing, not a
  -- window borrowed from the caller's bounds.
  where p_start_date is not null
    and p_end_date is not null
    and p_rent_due_day is not null
    and p_from is not null
    and p_to is not null
    -- leases.rent_due_day is CHECKed 1..31 (0004), so this only matters when
    -- the function is called directly. Without it a zero would land the "due
    -- date" on the last day of the previous month.
    and p_rent_due_day >= 1
    and b.window_start <= b.window_end
    and due.due_on between b.window_start and b.window_end
  order by due.due_on;
$$;

comment on function public.rent_due_dates(date, date, integer, date, date) is
  'Rent due dates for one lease inside a window, month-end clamped and clipped to the lease term. The TypeScript twin is rentDueDates() in lib/utils/schedule.ts.';

revoke all on function public.rent_due_dates(date, date, integer, date, date) from public;
grant execute on function public.rent_due_dates(date, date, integer, date, date)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- calendar_events — everything in HomeOS that has a date, as one relation
-- (data-model.md §Views).
--
-- SECURITY INVOKER is not a preference here, it is the whole security model.
-- A view is owned by postgres, and a default (definer) view would run its
-- query as postgres — which owns every table underneath and is therefore
-- exempt from their policies. The calendar would then happily hand a tenant
-- the rent dates of the flat next door, and a stranger the entire estate. With
-- `security_invoker = true` each branch is filtered by the caller's own RLS:
-- leases by owner|manager-or-tenant-of-the-unit, warranties through their
-- appliance, schedules and tasks by membership. Constitution P1 — RLS is the
-- security boundary — applies to views or it applies to nothing.
--
-- RENT WINDOW: three months back, twelve months forward, counted from
-- `current_date` at query time. A view cannot generate an infinite series, and
-- an unbounded one would be worse than useless — a ten-year lease would put
-- 120 rows into every month view. Three months of history covers "did I miss
-- one?"; twelve months forward covers a full renewal cycle. A UI that wants
-- more asks the projection function directly.
--
-- WHAT IS DELIBERATELY ABSENT:
--   * non-active leases — a draft or ended term has no rent to collect and no
--     end date worth a reminder;
--   * completed tasks — the contract's column list has no status column, so a
--     ticked-off task would be indistinguishable from outstanding work.
-- Both are one-line changes if the calendar UI (T060) wants them; neither is
-- the sort of thing to decide silently in a view.
--
-- `source` names the relation using the same vocabulary as `tasks.source`
-- ('lease', 'warranty', 'schedule', 'task'); `kind` names the event, because
-- leases produce two kinds. (source, source_id, kind, date) is unique.
-- ---------------------------------------------------------------------------

create view public.calendar_events
with (security_invoker = true)
as
-- Rent due — projected per month across the bounded window above.
select
  'lease'::text as source,
  l.id as source_id,
  l.property_id as property_id,
  ('Rent due' || coalesce(' (' || u.name || ')', ''))::text as title,
  d.due_on as "date",
  'rent'::text as kind
from public.leases l
left join public.units u on u.id = l.unit_id
cross join lateral public.rent_due_dates(
  l.start_date,
  l.end_date,
  l.rent_due_day,
  (current_date - interval '3 months')::date,
  (current_date + interval '12 months')::date
) as d (due_on)
where l.status = 'active'

union all

-- The end of the term.
select
  'lease'::text,
  l.id,
  l.property_id,
  ('Lease ends' || coalesce(' (' || u.name || ')', ''))::text,
  l.end_date,
  'lease_end'::text
from public.leases l
left join public.units u on u.id = l.unit_id
where l.status = 'active'

union all

-- Warranty expiry. The join to appliances is where the property_id comes from
-- (warranties carry none) and cannot drop a row: warranty visibility is
-- already resolved through the appliance (0005).
select
  'warranty'::text,
  w.id,
  a.property_id,
  ('Warranty expires (' || a.name || ')')::text,
  w.expires_on,
  'warranty'::text
from public.warranties w
join public.appliances a on a.id = w.appliance_id
where w.expires_on is not null

union all

-- The next occurrence of a recurring upkeep job. The daily cron materializes
-- this into a real task when it comes due and moves the date on.
select
  'schedule'::text,
  s.id,
  s.property_id,
  s.title,
  s.next_due_on,
  'maintenance'::text
from public.maintenance_schedules s

union all

-- Outstanding tasks, personal ones included (property_id is null for those).
select
  'task'::text,
  t.id,
  t.property_id,
  t.title,
  t.due_on,
  'task'::text
from public.tasks t
where t.due_on is not null
  and t.completed_at is null;

comment on view public.calendar_events is
  'Every dated fact in HomeOS as one relation (source, source_id, property_id, title, date, kind). SECURITY INVOKER: the underlying tables'' RLS decides what each caller sees. Rent is projected 3 months back / 12 months forward from current_date.';

-- ---------------------------------------------------------------------------
-- public.notify_maintenance_emergency — the one cross-user notification an
-- end user can cause, and the reason it needs a function at all.
--
-- `notifications` is strictly user-scoped for every verb (policies below), so
-- a tenant literally cannot insert a row addressed to their landlord — which
-- is exactly what an emergency triage needs to do. The alternatives were to
-- reach for the service role (forbidden outside cron, the seeder, the Edge
-- Function and invitation acceptance — data-model.md §RLS #5) or to widen the
-- INSERT policy to "anyone I share a property with", which would let any
-- member post arbitrary text into anyone else's inbox.
--
-- So: SECURITY DEFINER, and the caller supplies NOTHING but the request id.
--   * Authorization — the caller must already be a participant of the
--     request's thread. You can only raise the alarm about a fault you can see
--     and are already in the conversation about.
--   * Content — the title, body and link are read off the request row, and the
--     body comes from the model's own triage payload. There is no parameter an
--     attacker could put words into.
--   * Precondition — the request must already carry a triage marking it
--     urgent. This function announces a state the database is already in; it
--     cannot be used to invent one.
--   * Recipients — everyone seated in the thread except the reporter, which by
--     construction (0007) is the property's owners and managers plus whoever
--     the work has been handed to. The roster is the recipient list precisely
--     because a tenant can read it and cannot read property_members.
--
-- Idempotent: the dedupe key is the request, so a retried triage announces the
-- same emergency once. Returns the users who were newly notified — the set the
-- email and push mirrors have to deliver to (lib/db/notifications.ts).
-- ---------------------------------------------------------------------------

create or replace function public.notify_maintenance_emergency(p_request_id uuid)
returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.maintenance_requests;
begin
  select * into v_request
  from public.maintenance_requests r
  where r.id = p_request_id;

  if not found then
    return;
  end if;

  -- Service role (no end-user identity) is exempt, as in 0004–0007.
  if (select auth.uid()) is not null
    and not private.is_thread_participant(v_request.thread_id)
  then
    raise exception
      'only a participant of this request''s conversation can raise its emergency'
      using errcode = '42501';
  end if;

  -- Announce a state, never create one.
  if v_request.ai_triage is null or v_request.priority <> 'urgent' then
    return;
  end if;

  return query
  with announced as (
    insert into public.notifications as n (
      user_id, property_id, type, title, body, link_path, dedupe_key
    )
    select
      tp.user_id,
      v_request.property_id,
      'maintenance_emergency',
      'Emergency: ' || v_request.title,
      nullif(btrim(coalesce(v_request.ai_triage ->> 'likely_cause', '')), ''),
      '/properties/' || v_request.property_id || '/maintenance/' || v_request.id,
      'maintenance_emergency:' || v_request.id
    from public.thread_participants tp
    where tp.thread_id = v_request.thread_id
      and tp.user_id <> v_request.created_by
    -- No conflict target on purpose: the dedupe index is partial, and a bare
    -- DO NOTHING is the only form that does not have to infer an arbiter.
    on conflict do nothing
    returning n.user_id
  )
  select announced.user_id from announced;
end;
$$;

comment on function public.notify_maintenance_emergency(uuid) is
  'Notify a maintenance request''s thread (except the reporter) that its triage came back as an emergency, and return who was newly notified. Caller supplies only the request id; everything else is read off the row.';

revoke all on function public.notify_maintenance_emergency(uuid) from public;
grant execute on function public.notify_maintenance_emergency(uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Column protection: a notification is a record (data-model.md §RLS #3).
--
-- The UPDATE policy below lets a user touch their own rows; this narrows that
-- to the one column the notification centre actually changes. Without it a
-- user could rewrite the title of a reminder, move it to another property, or
-- forge `email_sent_at` and silence the digest that has not been sent yet.
--
-- BEFORE UPDATE only — OLD is meaningless in an INSERT trigger, and there is
-- nothing to guard on insert anyway (the INSERT policy already pins user_id to
-- the caller). Callers with no end-user identity (service role: the cron's
-- fan-out, the email mirror) are exempt, as in 0005/0006/0007.
-- ---------------------------------------------------------------------------

create or replace function public.guard_notification_self_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.property_id is distinct from old.property_id
    or new.type is distinct from old.type
    or new.title is distinct from old.title
    or new.body is distinct from old.body
    or new.link_path is distinct from old.link_path
    or new.email_sent_at is distinct from old.email_sent_at
    or new.dedupe_key is distinct from old.dedupe_key
    or new.created_at is distinct from old.created_at
  then
    raise exception
      'a notification is a record: only read_at may be changed'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists notifications_guard_self_update on public.notifications;
create trigger notifications_guard_self_update
  before update on public.notifications
  for each row execute function public.guard_notification_self_update();

-- ---------------------------------------------------------------------------
-- RLS: notifications — strictly the caller's own, every verb
-- (data-model.md §RLS #2). There is deliberately no "shared property" widening
-- and no owner|manager path: an inbox belongs to one person. The service role
-- bypasses RLS entirely and is how the cron and notify_maintenance_emergency
-- write rows addressed to somebody else.
-- ---------------------------------------------------------------------------

alter table public.notifications enable row level security;

-- Rule: you read your own notifications, and nobody else's.
create policy "notifications_select_self"
  on public.notifications
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Rule: you may only ever address a notification to yourself. The honest cost
-- of allowing self-insert at all: a user could pre-write a row carrying a
-- dedupe_key the cron is about to use and thereby suppress their own reminder.
-- That is silencing your own alarm clock — it reaches nobody else's inbox, and
-- the alternative (no INSERT policy) would stop the notification centre from
-- ever writing anything on the client's behalf.
create policy "notifications_insert_self"
  on public.notifications
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

-- Rule: you may mark your own notifications read (narrowed to read_at by
-- notifications_guard_self_update).
create policy "notifications_update_self"
  on public.notifications
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Rule: you may clear your own notifications.
create policy "notifications_delete_self"
  on public.notifications
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- RLS: push_subscriptions — same rule, and it matters more. A leaked endpoint
-- plus the VAPID keys is the ability to push to somebody else's phone, so
-- there is no read path for anyone but the owner of the subscription.
-- ---------------------------------------------------------------------------

alter table public.push_subscriptions enable row level security;

-- Rule: you see your own devices.
create policy "push_subscriptions_select_self"
  on public.push_subscriptions
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Rule: you register a device under your own name.
create policy "push_subscriptions_insert_self"
  on public.push_subscriptions
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

-- Rule: you refresh your own subscription (endpoints rotate).
create policy "push_subscriptions_update_self"
  on public.push_subscriptions
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Rule: you unsubscribe your own device.
create policy "push_subscriptions_delete_self"
  on public.push_subscriptions
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Grants — explicit, mirroring 0001/0004/0005/0006/0007. anon gets nothing.
--
-- The view needs its own grant (config.toml leaves auto-exposure off), and
-- SELECT is all it gets: `calendar_events` is a union, so it is not updatable
-- and nothing should try.
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.notifications to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select on public.calendar_events to authenticated;

grant all on public.notifications to service_role;
grant all on public.push_subscriptions to service_role;
grant select on public.calendar_events to service_role;
