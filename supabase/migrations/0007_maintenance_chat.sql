-- 0007_maintenance_chat.sql — HomeOS US4 maintenance + chat (T051)
-- threads, thread_participants, messages, maintenance_requests + RLS, the
-- thread-membership helpers those policies need, the workflow-column guard and
-- the status state machine, and the Realtime publication chat streams over.
--
-- Conventions (data-model.md): UUID PKs via gen_random_uuid(), created_at
-- timestamptz default now() on every table. Ordering mirrors 0004/0005/0006:
-- tables -> helper functions -> triggers -> RLS policies -> realtime -> grants.
-- Enums (request_status, priority, request_category, thread_kind) all exist
-- from 0001.
--
-- The shape of this milestone in one paragraph: a maintenance request owns a
-- thread, and the thread is what everyone talks in. Creating a request creates
-- that thread and its participants in the same statement (BEFORE/AFTER INSERT
-- triggers below), so there is no window in which a request exists without
-- somewhere to discuss it, and no way for an app-level caller — including the
-- assistant's write tool — to create one without the other.

-- ---------------------------------------------------------------------------
-- threads — one conversation. `kind` says what it hangs off:
--   'maintenance' — created with a request (below), titled after it
--   'property'    — a general thread for the property
--   'direct'      — person to person
-- No created_by column (data-model.md §Maintenance & communication): the
-- participant list is the membership record, and the creator is added to it by
-- trigger the moment the row lands.
-- ---------------------------------------------------------------------------

create table public.threads (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  kind public.thread_kind not null default 'property',
  title text,
  created_at timestamptz not null default now()
);

comment on table public.threads is
  'A conversation scoped to a property. Maintenance threads are created with their request; visibility is participant-scoped, never property-wide.';

create index threads_property_id_idx on public.threads (property_id);

-- ---------------------------------------------------------------------------
-- thread_participants — who is in the conversation, and how far they have
-- read. PK(thread_id, user_id) per data-model.md; last_read_at drives the
-- unread badges (T055), which is why a participant may update their own row.
-- ---------------------------------------------------------------------------

create table public.thread_participants (
  thread_id uuid not null references public.threads (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

comment on column public.thread_participants.last_read_at is
  'Last time this participant opened the thread. Messages newer than this are the unread count.';

-- "Which threads am I in?" — the query every unread badge starts from.
create index thread_participants_user_id_idx on public.thread_participants (user_id);

-- ---------------------------------------------------------------------------
-- messages — the persisted history behind the Realtime stream. Rows are a
-- record: there is deliberately no UPDATE or DELETE policy below, so a message
-- cannot be edited or quietly withdrawn after the other side has read it.
-- ---------------------------------------------------------------------------

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.threads (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (length(btrim(body)) > 0),
  created_at timestamptz not null default now()
);

-- Thread history, in order — the only read pattern this table has.
create index messages_thread_id_created_at_idx
  on public.messages (thread_id, created_at);

-- ---------------------------------------------------------------------------
-- maintenance_requests (data-model.md §Maintenance & communication)
--
-- State machine: open -> assigned -> in_progress -> completed, with cancelled
-- reachable from any pre-completed state. Enforced by
-- validate_request_status_flow() below; who may move it is enforced by
-- guard_request_workflow_columns().
--
-- `photos` holds storage keys in the private `property-files` bucket, written
-- at `{propertyId}/maintenance/{uuid}-{filename}` by lib/utils/upload.ts. A
-- text[] rather than a join table on purpose: photos are attachments of one
-- request, never shared, never queried across requests, and the triage route
-- only ever needs "the first few, as signed URLs".
-- ---------------------------------------------------------------------------

create table public.maintenance_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  room_id uuid references public.rooms (id) on delete set null,
  created_by uuid not null references public.profiles (id) on delete cascade,
  assigned_member_id uuid references public.property_members (id) on delete set null,
  assigned_contractor_id uuid references public.contractors (id) on delete set null,
  -- Populated by ensure_maintenance_request_thread() when the caller does not
  -- supply one, which is every app-level insert. NOT NULL is checked after
  -- BEFORE triggers run, so the column can stay mandatory.
  thread_id uuid not null references public.threads (id) on delete cascade,
  title text not null,
  description text not null default '',
  status public.request_status not null default 'open',
  priority public.priority not null default 'medium',
  category public.request_category not null default 'other',
  ai_triage jsonb,
  photos text[] not null default '{}',
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint maintenance_requests_photos_capped
    check (coalesce(array_length(photos, 1), 0) <= 10)
);

comment on column public.maintenance_requests.ai_triage is
  'TriageResult payload — contracts/ai-schemas.md. Parsed with the Zod schema before it is written; category and priority are copied out as owner-overridable defaults.';

comment on column public.maintenance_requests.photos is
  'Storage keys in the private property-files bucket ({propertyId}/maintenance/...). Read through short-lived signed URLs only (FR-023).';

create index maintenance_requests_property_status_idx
  on public.maintenance_requests (property_id, status);
create index maintenance_requests_unit_id_idx
  on public.maintenance_requests (unit_id);
create index maintenance_requests_thread_id_idx
  on public.maintenance_requests (thread_id);
create index maintenance_requests_assigned_member_id_idx
  on public.maintenance_requests (assigned_member_id);
create index maintenance_requests_assigned_contractor_id_idx
  on public.maintenance_requests (assigned_contractor_id);

-- ---------------------------------------------------------------------------
-- Helpers (private schema — not reachable over the Data API). All SECURITY
-- DEFINER + STABLE with an empty search_path, like 0002/0004/0005/0006.
--
-- private.is_thread_participant is the one that matters: threads, messages and
-- thread_participants all read it, and thread_participants reads it about
-- ITSELF — which is exactly why it must be definer (a self-query under RLS is
-- the recursion trap of data-model.md §RLS #1).
-- ---------------------------------------------------------------------------

create or replace function private.is_thread_participant(p_thread_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.thread_participants tp
    where tp.thread_id = p_thread_id
      and tp.user_id = (select auth.uid())
  );
$$;

comment on function private.is_thread_participant(uuid) is
  'True when the caller is a participant of this thread — the single predicate behind threads, thread_participants and messages visibility.';

revoke all on function private.is_thread_participant(uuid) from public;
grant execute on function private.is_thread_participant(uuid)
  to anon, authenticated, service_role;

-- Owner|manager of the thread's property: who may add and remove participants.
create or replace function private.thread_is_manageable(p_thread_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.threads t
    where t.id = p_thread_id
      and private.has_property_role(
        t.property_id,
        array['owner', 'manager']::public.member_role[]
      )
  );
$$;

revoke all on function private.thread_is_manageable(uuid) from public;
grant execute on function private.thread_is_manageable(uuid)
  to anon, authenticated, service_role;

-- "Is this property_members row mine?" — the member half of an assignment.
-- Null-safe by construction: an unassigned request yields no row, hence false.
create or replace function private.member_is_caller(p_member_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.property_members pm
    where pm.id = p_member_id
      and pm.user_id = (select auth.uid())
      and pm.status = 'active'
  );
$$;

comment on function private.member_is_caller(uuid) is
  'True when the given property_members row is the caller''s own active membership — the "assigned to me" half of maintenance visibility.';

revoke all on function private.member_is_caller(uuid) from public;
grant execute on function private.member_is_caller(uuid)
  to anon, authenticated, service_role;

-- "Is this contractor me?" — a contractor is a phonebook entry that may or may
-- not be linked to an account (contractors.linked_user_id, 0004). Only a
-- linked contractor can see or advance the work assigned to them.
create or replace function private.contractor_is_linked_to_caller(p_contractor_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.contractors c
    where c.id = p_contractor_id
      and c.linked_user_id = (select auth.uid())
  );
$$;

revoke all on function private.contractor_is_linked_to_caller(uuid) from public;
grant execute on function private.contractor_is_linked_to_caller(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Thread creation: whoever creates a thread joins it.
--
-- Without this an owner could create a thread and then be unable to read it —
-- visibility here is participant-scoped, not property-scoped, so membership is
-- the only key. SECURITY DEFINER because the participants INSERT policy is
-- owner|manager-only and this must also work for the maintenance thread a
-- tenant's request creates underneath them.
-- ---------------------------------------------------------------------------

create or replace function public.add_thread_creator_participant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- No end-user identity (service role: seeder, cron): nobody to add.
  if (select auth.uid()) is null then
    return null;
  end if;

  insert into public.thread_participants (thread_id, user_id)
  values (new.id, (select auth.uid()))
  on conflict do nothing;

  return null;
end;
$$;

drop trigger if exists threads_add_creator_participant on public.threads;
create trigger threads_add_creator_participant
  after insert on public.threads
  for each row execute function public.add_thread_creator_participant();

-- ---------------------------------------------------------------------------
-- Request creation, part 1: every request gets a thread, in the same
-- statement. This is what makes "request + thread + participants" atomic
-- without an RPC — a single INSERT from the app, and the database supplies the
-- rest or the whole thing rolls back.
-- ---------------------------------------------------------------------------

create or replace function public.ensure_maintenance_request_thread()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_thread_id uuid;
begin
  -- An end user never chooses the thread: a supplied id is discarded, so a
  -- request can never be hung off somebody else's conversation. Only the
  -- service role (seeder) may attach a request to a thread it already built.
  if (select auth.uid()) is not null then
    new.thread_id := null;
  end if;

  if new.thread_id is not null then
    return new;
  end if;

  insert into public.threads (property_id, kind, title)
  values (
    new.property_id,
    'maintenance',
    left(coalesce(nullif(btrim(new.title), ''), 'Maintenance request'), 200)
  )
  returning id into v_thread_id;

  new.thread_id := v_thread_id;
  return new;
end;
$$;

drop trigger if exists maintenance_requests_ensure_thread on public.maintenance_requests;
create trigger maintenance_requests_ensure_thread
  before insert on public.maintenance_requests
  for each row execute function public.ensure_maintenance_request_thread();

-- ---------------------------------------------------------------------------
-- Request creation, part 2: seat the reporter and every owner|manager of the
-- property in the new thread.
--
-- This is the "auto-add on request creation" carve-out data-model.md allows: a
-- tenant may not manage participants, but reporting a fault has to put the
-- people who can fix it in the room. Whoever the work is handed to afterwards
-- is seated by seat_maintenance_assignee() below.
-- ---------------------------------------------------------------------------

create or replace function public.seed_maintenance_thread_participants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.thread_participants (thread_id, user_id)
  values (new.thread_id, new.created_by)
  on conflict do nothing;

  insert into public.thread_participants (thread_id, user_id)
  select new.thread_id, pm.user_id
  from public.property_members pm
  where pm.property_id = new.property_id
    and pm.status = 'active'
    and pm.role in ('owner', 'manager')
  on conflict do nothing;

  return null;
end;
$$;

drop trigger if exists maintenance_requests_seed_participants on public.maintenance_requests;
create trigger maintenance_requests_seed_participants
  after insert on public.maintenance_requests
  for each row execute function public.seed_maintenance_thread_participants();

-- ---------------------------------------------------------------------------
-- Assignment seats the assignee in the conversation.
--
-- Without this a contractor could be handed a job and have nowhere to ask the
-- one question that would save the visit: `messages` is participant-scoped and
-- nothing else would ever add them. Doing it here rather than in the
-- assignment UI (T054) means it also holds for the assistant's write tools and
-- for anything else that ever sets these two columns.
--
-- A contractor with no account (`linked_user_id` null) is a phonebook entry,
-- not a participant — there is nobody to seat, and the SELECT clause simply
-- finds no row.
-- ---------------------------------------------------------------------------

create or replace function public.seat_maintenance_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_member_id is distinct from old.assigned_member_id
    and new.assigned_member_id is not null
  then
    insert into public.thread_participants (thread_id, user_id)
    select new.thread_id, pm.user_id
    from public.property_members pm
    where pm.id = new.assigned_member_id
      and pm.status = 'active'
    on conflict do nothing;
  end if;

  if new.assigned_contractor_id is distinct from old.assigned_contractor_id
    and new.assigned_contractor_id is not null
  then
    insert into public.thread_participants (thread_id, user_id)
    select new.thread_id, c.linked_user_id
    from public.contractors c
    where c.id = new.assigned_contractor_id
      and c.linked_user_id is not null
    on conflict do nothing;
  end if;

  return null;
end;
$$;

drop trigger if exists maintenance_requests_seat_assignee on public.maintenance_requests;
create trigger maintenance_requests_seat_assignee
  after update of assigned_member_id, assigned_contractor_id
  on public.maintenance_requests
  for each row execute function public.seat_maintenance_assignee();

-- A deleted request takes its conversation with it — otherwise the messages
-- list (T055) fills with threads about nothing. Only maintenance threads: a
-- property or direct thread is never owned by a request.
create or replace function public.drop_maintenance_request_thread()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.threads t
  where t.id = old.thread_id
    and t.kind = 'maintenance';
  return null;
end;
$$;

drop trigger if exists maintenance_requests_drop_thread on public.maintenance_requests;
create trigger maintenance_requests_drop_thread
  after delete on public.maintenance_requests
  for each row execute function public.drop_maintenance_request_thread();

-- ---------------------------------------------------------------------------
-- Column protection: the workflow columns (data-model.md §RLS #3 — column
-- GRANTs are per-DB-role and cannot distinguish app roles, so the guard is a
-- trigger).
--
-- THE headline guarantee of US4: a tenant cannot change `status`. They can
-- report, they can talk, they cannot mark their own leak fixed. Same for
-- `priority` and both assignment columns.
--
-- Two carve-outs, both deliberately narrow:
--
--   1. The assigned party (a linked contractor, or the assigned member) may
--      advance their OWN request along assigned -> in_progress -> completed.
--      No other transition, no reassignment, no priority change.
--   2. The reporter may stamp the AI triage result exactly once, on a request
--      that is still open and unassigned: ai_triage null -> not null, plus the
--      category and priority the model suggested. This is what lets
--      POST /api/ai/triage run under the reporter's own RLS client for a
--      tenant-submitted request (contracts/api-routes.md) instead of reaching
--      for the service role, which this project forbids outside cron, the
--      seeder, the Edge Function and invitation acceptance.
--      The honest cost: a determined reporter could hand-craft a triage
--      payload and set their own request's priority once. That is a *default*
--      an owner overrides, and status and assignment stay untouchable — which
--      is the guarantee the spec actually makes.
--
-- Callers with no end-user identity (service role — data-model.md §RLS #5) are
-- exempt, as in 0004/0005/0006.
-- ---------------------------------------------------------------------------

create or replace function public.guard_request_workflow_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    return new;
  end if;

  -- Owner|manager own the workflow outright (the state machine still applies).
  if private.has_property_role(
    new.property_id,
    array['owner', 'manager']::public.member_role[]
  ) then
    return new;
  end if;

  -- Nothing guarded changed — an edit to the title or description, say.
  if new.status is not distinct from old.status
    and new.priority is not distinct from old.priority
    and new.assigned_member_id is not distinct from old.assigned_member_id
    and new.assigned_contractor_id is not distinct from old.assigned_contractor_id
  then
    return new;
  end if;

  -- Carve-out 1: the reporter's one-time triage stamp.
  if old.ai_triage is null
    and new.ai_triage is not null
    and old.created_by = v_uid
    and new.status is not distinct from old.status
    and new.assigned_member_id is not distinct from old.assigned_member_id
    and new.assigned_contractor_id is not distinct from old.assigned_contractor_id
  then
    return new;
  end if;

  -- Carve-out 2: the assigned party advancing their own work.
  if new.status is distinct from old.status
    and new.priority is not distinct from old.priority
    and new.assigned_member_id is not distinct from old.assigned_member_id
    and new.assigned_contractor_id is not distinct from old.assigned_contractor_id
    and (
      private.member_is_caller(old.assigned_member_id)
      or private.contractor_is_linked_to_caller(old.assigned_contractor_id)
    )
    and (
      (old.status = 'assigned' and new.status = 'in_progress')
      or (old.status = 'in_progress' and new.status = 'completed')
    )
  then
    return new;
  end if;

  raise exception
    'status, priority and assignment on a maintenance request may only be changed by an owner or manager (an assigned contractor may advance their own request: assigned -> in_progress -> completed)'
    using errcode = '42501';
end;
$$;

drop trigger if exists maintenance_requests_guard_workflow_columns on public.maintenance_requests;
create trigger maintenance_requests_guard_workflow_columns
  before update on public.maintenance_requests
  for each row execute function public.guard_request_workflow_columns();

-- ---------------------------------------------------------------------------
-- The state machine itself (data-model.md §Maintenance & communication):
--
--   open        -> assigned | cancelled
--   assigned    -> in_progress | open      | cancelled
--   in_progress -> completed   | assigned  | cancelled
--   completed   -> in_progress                          (reopen)
--   cancelled   -> open                                 (reopen)
--
-- The spec's line is "open -> assigned -> in_progress -> completed, cancelled
-- from any pre-completed state". The two back-steps and the two reopen edges
-- are deliberate additions: a status stepper you cannot walk backwards turns a
-- mis-click into a dead row, and "cancelled from any pre-completed state"
-- already implies a request can leave the happy path. What the spec forbids is
-- forbidden: no skipping straight from open to completed, and no cancelling
-- something already finished.
--
-- completed_at is derived on every status change, never written by hand:
-- stamped on entering completed (an explicit value is respected, so a manager
-- can backdate) and cleared the moment the request leaves it.
--
-- It is deliberately NOT normalised on an INSERT that is not `completed`.
-- RLS WITH CHECK is evaluated *after* BEFORE ROW triggers, so silently
-- nulling the column here would make the INSERT policy's `completed_at is
-- null` clause unfalsifiable — a request could arrive claiming to have been
-- finished last Tuesday and the policy would never see it. Let the policy
-- refuse it instead.
--
-- Runs on INSERT too, so a seeded `completed` request is stamped correctly.
-- Transition validation is skipped for the service role, which owns bulk
-- seeding; the completed_at derivation is not — it is a data rule, not a
-- permission one. OLD is referenced only under `tg_op = 'UPDATE'` and only
-- inside a nested IF: SQL's AND does not short-circuit, and reading OLD in an
-- INSERT trigger is an error, not a null.
-- ---------------------------------------------------------------------------

create or replace function public.validate_request_status_flow()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      if (select auth.uid()) is not null then
        if not (
          (old.status = 'open' and new.status in ('assigned', 'cancelled'))
          or (old.status = 'assigned' and new.status in ('in_progress', 'open', 'cancelled'))
          or (old.status = 'in_progress' and new.status in ('completed', 'assigned', 'cancelled'))
          or (old.status = 'completed' and new.status = 'in_progress')
          or (old.status = 'cancelled' and new.status = 'open')
        ) then
          raise exception
            'a maintenance request cannot go from % to %', old.status, new.status
            using errcode = '23514';
        end if;
      end if;

      if new.status = 'completed' then
        new.completed_at := coalesce(new.completed_at, now());
      else
        new.completed_at := null;
      end if;
    end if;
  elsif new.status = 'completed' then
    new.completed_at := coalesce(new.completed_at, now());
  end if;

  return new;
end;
$$;

-- Fires after maintenance_requests_guard_workflow_columns (BEFORE triggers run
-- in name order, and 'g' < 'v'), so a caller who may not touch the status is
-- told that, rather than being told the transition is illegal.
drop trigger if exists maintenance_requests_validate_status_flow on public.maintenance_requests;
create trigger maintenance_requests_validate_status_flow
  before insert or update on public.maintenance_requests
  for each row execute function public.validate_request_status_flow();

-- ---------------------------------------------------------------------------
-- Column protection: a participant's own thread_participants row. The UPDATE
-- policy below lets someone stamp their own last_read_at; this stops the same
-- statement from moving that row into a thread they were never invited to.
-- ---------------------------------------------------------------------------

create or replace function public.guard_thread_participant_self_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if private.thread_is_manageable(new.thread_id)
    and private.thread_is_manageable(old.thread_id)
  then
    return new;
  end if;

  if new.thread_id is distinct from old.thread_id
    or new.user_id is distinct from old.user_id
    or new.created_at is distinct from old.created_at
  then
    raise exception
      'a participant may only update their own last_read_at'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists thread_participants_guard_self_update on public.thread_participants;
create trigger thread_participants_guard_self_update
  before update on public.thread_participants
  for each row execute function public.guard_thread_participant_self_update();

-- ---------------------------------------------------------------------------
-- RLS: threads — participant-scoped, with one narrow widening.
--
-- The conversation itself is participant-only: `messages` below has no
-- landlord clause, so an owner who is not in a thread cannot read a word of
-- it. The thread ROW — property, kind, title — is additionally visible to
-- owner|manager, for two reasons: it is metadata about their own property, and
-- an INSERT ... RETURNING is checked against the SELECT policy, so without it
-- an owner could not even read back the id of the thread they just opened
-- (the participant row lands in an AFTER trigger, a beat too late).
--
-- Owners and managers are seated automatically in every maintenance thread, so
-- in practice this widening is invisible: they are participants of everything
-- that concerns them anyway.
-- ---------------------------------------------------------------------------

alter table public.threads enable row level security;

-- Rule: you see the threads you are in; owner|manager also see that their
-- property's threads exist (but not what was said in them).
create policy "threads_select_participant_or_owner_manager"
  on public.threads
  for select
  to authenticated
  using (
    private.is_thread_participant(id)
    or private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
  );

-- Rule: owner|manager may open a thread on their property (the creator is
-- seated by trigger). Maintenance threads are created by the request trigger,
-- which is SECURITY DEFINER and bypasses this.
create policy "threads_insert_owner_manager"
  on public.threads
  for insert
  to authenticated
  with check (
    private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
  );

-- Rule: owner|manager may retitle a thread.
create policy "threads_update_owner_manager"
  on public.threads
  for update
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may delete a thread (and with it, its history).
create policy "threads_delete_owner_manager"
  on public.threads
  for delete
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- RLS: thread_participants
-- ---------------------------------------------------------------------------

alter table public.thread_participants enable row level security;

-- Rule: participants see who else is in the thread, and owner|manager see the
-- roster of their own property's threads (which is what makes adding someone
-- with an INSERT ... RETURNING work). `user_id = auth.uid()` is spelled
-- separately so a fresh row is always visible to the person it names.
create policy "thread_participants_select_participant"
  on public.thread_participants
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_thread_participant(thread_id)
    or private.thread_is_manageable(thread_id)
  );

-- Rule: owner|manager of the thread's property may add people.
create policy "thread_participants_insert_owner_manager"
  on public.thread_participants
  for insert
  to authenticated
  with check (private.thread_is_manageable(thread_id));

-- Rule: owner|manager may edit any participant row; anyone may edit their own
-- (narrowed to last_read_at by thread_participants_guard_self_update).
create policy "thread_participants_update_owner_manager_or_self"
  on public.thread_participants
  for update
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.thread_is_manageable(thread_id)
  )
  with check (
    user_id = (select auth.uid())
    or private.thread_is_manageable(thread_id)
  );

-- Rule: owner|manager may remove people; anyone may leave a thread themselves.
create policy "thread_participants_delete_owner_manager_or_self"
  on public.thread_participants
  for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.thread_is_manageable(thread_id)
  );

-- ---------------------------------------------------------------------------
-- RLS: messages — read and write are the same key: participation.
-- ---------------------------------------------------------------------------

alter table public.messages enable row level security;

-- Rule: participants read the history.
create policy "messages_select_participant"
  on public.messages
  for select
  to authenticated
  using (private.is_thread_participant(thread_id));

-- Rule: participants send, under their own name. Both halves matter: the
-- participation check keeps outsiders out, and sender_id = auth.uid() means
-- nobody can post as somebody else.
create policy "messages_insert_participant_self"
  on public.messages
  for insert
  to authenticated
  with check (
    sender_id = (select auth.uid())
    and private.is_thread_participant(thread_id)
  );

-- No UPDATE or DELETE policy on purpose: a sent message is a record.

-- ---------------------------------------------------------------------------
-- RLS: maintenance_requests
-- ---------------------------------------------------------------------------

alter table public.maintenance_requests enable row level security;

-- Rule: owner|manager see every request on the property; a tenant sees only
-- requests for the unit their membership is pinned to; an assigned member or
-- linked contractor sees what is assigned to them; and everybody sees what
-- they themselves reported.
--
-- That last clause is why a family member can follow up on their own report:
-- data-model.md scopes the tenant read to their unit and the contractor read
-- to their assignments, and says nothing about the family member who filed
-- something — without it they would submit into a void.
create policy "maintenance_requests_select_scoped"
  on public.maintenance_requests
  for select
  to authenticated
  using (
    private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
    or created_by = (select auth.uid())
    or (unit_id is not null and private.is_unit_tenant(property_id, unit_id))
    or private.member_is_caller(assigned_member_id)
    or private.contractor_is_linked_to_caller(assigned_contractor_id)
  );

-- Rule: any active member may report a fault on a property they belong to,
-- under their own name — but a tenant may only report against their own unit.
-- A fresh request is always open, unassigned and un-triaged: the workflow
-- columns are the owner's, and ai_triage is the model's.
create policy "maintenance_requests_insert_member"
  on public.maintenance_requests
  for insert
  to authenticated
  with check (
    created_by = (select auth.uid())
    and private.is_property_member(property_id)
    and (
      private.has_property_role(
        property_id,
        array['owner', 'manager', 'family', 'contractor']::public.member_role[]
      )
      or (unit_id is not null and private.is_unit_tenant(property_id, unit_id))
    )
    and status = 'open'
    and assigned_member_id is null
    and assigned_contractor_id is null
    and ai_triage is null
    and completed_at is null
  );

-- Rule: owner|manager may edit a request.
create policy "maintenance_requests_update_owner_manager"
  on public.maintenance_requests
  for update
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: the assigned member or linked contractor may update their own request
-- (narrowed to advancing the status by guard_request_workflow_columns). The
-- WITH CHECK re-runs after the update, so handing the job to somebody else
-- fails here even before the guard speaks.
create policy "maintenance_requests_update_assignee"
  on public.maintenance_requests
  for update
  to authenticated
  using (
    private.member_is_caller(assigned_member_id)
    or private.contractor_is_linked_to_caller(assigned_contractor_id)
  )
  with check (
    private.member_is_caller(assigned_member_id)
    or private.contractor_is_linked_to_caller(assigned_contractor_id)
  );

-- Rule: the reporter may stamp the triage result on their own untouched
-- request, once. See guard_request_workflow_columns for why this exists and
-- what it deliberately does not permit.
create policy "maintenance_requests_update_reporter_triage"
  on public.maintenance_requests
  for update
  to authenticated
  using (
    created_by = (select auth.uid())
    and ai_triage is null
    and status = 'open'
    and assigned_member_id is null
    and assigned_contractor_id is null
  )
  with check (
    created_by = (select auth.uid())
    and ai_triage is not null
    and status = 'open'
    and assigned_member_id is null
    and assigned_contractor_id is null
  );

-- Rule: owner|manager may delete a request (and its thread, by trigger).
create policy "maintenance_requests_delete_owner_manager"
  on public.maintenance_requests
  for delete
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Realtime — chat streams new messages, and the request list streams status
-- changes (contracts/api-routes.md §Realtime channels). RLS still applies to
-- every replicated row, so a subscriber only ever receives what it could have
-- SELECTed.
--
-- Guarded like 0006 so these migrations still apply to a vanilla Postgres with
-- no supabase_realtime publication (used for hand-verifying the SQL).
--
-- SEAM FOR T055: this is publication membership, which is what
-- `postgres_changes` subscriptions need. If the chat client subscribes to a
-- Broadcast topic instead (contracts/api-routes.md §Realtime channels), that
-- path authorizes through RLS policies on `realtime.messages`, which are NOT
-- created here — add them alongside the client, so the policy and the topic
-- name it authorizes are written together.
--
-- SEAM CLOSED (T055): the client took the `postgres_changes` path —
-- components/features/messaging/Thread.tsx subscribes to INSERTs on
-- public.messages filtered by thread_id, and the unread bell subscribes
-- unfiltered. Publication membership above is therefore the whole story: no
-- `realtime.messages` policies exist or are needed, because a subscriber is
-- authorized by the very same SELECT policy that guards the history it is
-- watching, rather than by a second, parallel rule on a topic name that could
-- drift away from it.
-- ---------------------------------------------------------------------------

do $$
declare
  v_table text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;

  foreach v_table in array array[
    'threads',
    'thread_participants',
    'messages',
    'maintenance_requests'
  ]
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Grants — explicit, mirroring 0001/0004/0005/0006. anon gets nothing, and
-- `messages` gets no UPDATE or DELETE (there are no policies to back them).
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.threads to authenticated;
grant select, insert, update, delete on public.thread_participants to authenticated;
grant select, insert on public.messages to authenticated;
grant select, insert, update, delete on public.maintenance_requests to authenticated;

grant all on public.threads to service_role;
grant all on public.thread_participants to service_role;
grant all on public.messages to service_role;
grant all on public.maintenance_requests to service_role;
