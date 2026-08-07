-- 0005_assets_docs_money.sql — HomeOS US2 assets / documents / money (T029)
-- documents (with the shared_with_tenants flag), appliances, warranties,
-- maintenance_schedules, expenses, tasks + RLS policies and the task
-- assignee column-protection trigger.
--
-- Ordering: documents first — appliances, expenses and leases all reference it
-- — then the asset tables, then money and tasks. Helper functions and triggers
-- sit next to the tables they guard; grants last, as in 0001/0004.

-- ---------------------------------------------------------------------------
-- documents — the vault. shared_with_tenants is the single switch that turns a
-- landlord-only document into a member-visible one (FR: tenants see only what
-- was shared with them). Files themselves live in the private property-files
-- bucket and are read through short-lived signed URLs (0003).
-- ---------------------------------------------------------------------------

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  uploaded_by uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  category public.doc_category not null default 'other',
  storage_path text not null,
  mime_type text,
  size_bytes integer check (size_bytes >= 0),
  ai_summary text,
  -- Feeds the ILIKE document Q&A; no pgvector in the MVP (data-model.md).
  extracted_text text,
  shared_with_tenants boolean not null default false,
  created_at timestamptz not null default now()
);

comment on column public.documents.shared_with_tenants is
  'When true, any active member of the property may read the row; otherwise it is owner|manager only.';

create index documents_property_id_idx on public.documents (property_id);
create index documents_uploaded_by_idx on public.documents (uploaded_by);

-- Deferred FK from 0004: a lease may point at the PDF it was extracted from.
-- ON DELETE SET NULL — deleting the file must not delete the lease.
alter table public.leases
  add constraint leases_document_id_fkey
  foreign key (document_id) references public.documents (id) on delete set null;

-- ---------------------------------------------------------------------------
-- appliances — age alerts are computed from purchase_date +
-- expected_lifespan_years; room_id/unit_id place the appliance in either mode.
-- ---------------------------------------------------------------------------

create table public.appliances (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  room_id uuid references public.rooms (id) on delete set null,
  unit_id uuid references public.units (id) on delete set null,
  name text not null,
  brand text,
  model_number text,
  serial_number text,
  purchase_date date,
  purchase_price_cents integer check (purchase_price_cents >= 0),
  expected_lifespan_years integer check (expected_lifespan_years > 0),
  manual_document_id uuid references public.documents (id) on delete set null,
  photo_path text,
  created_at timestamptz not null default now()
);

create index appliances_property_id_idx on public.appliances (property_id);
create index appliances_room_id_idx on public.appliances (room_id);
create index appliances_unit_id_idx on public.appliances (unit_id);

-- ---------------------------------------------------------------------------
-- warranties — several per appliance (manufacturer + extended). No
-- property_id: the appliance owns the relationship, so RLS resolves the
-- property through private.appliance_property_id() below.
-- ---------------------------------------------------------------------------

create table public.warranties (
  id uuid primary key default gen_random_uuid(),
  appliance_id uuid not null references public.appliances (id) on delete cascade,
  provider text not null,
  policy_number text,
  starts_on date,
  expires_on date,
  coverage jsonb not null default '{}'::jsonb,
  document_id uuid references public.documents (id) on delete set null,
  -- FK to extraction_jobs is added with the AI-jobs migration.
  extraction_job_id uuid,
  created_at timestamptz not null default now(),
  constraint warranties_dates_ordered check (expires_on is null or starts_on is null or expires_on >= starts_on)
);

create index warranties_appliance_id_idx on public.warranties (appliance_id);
create index warranties_expires_on_idx on public.warranties (expires_on);

-- ---------------------------------------------------------------------------
-- maintenance_schedules — the daily cron materializes tasks when
-- next_due_on <= today and advances next_due_on.
-- ---------------------------------------------------------------------------

create table public.maintenance_schedules (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  appliance_id uuid references public.appliances (id) on delete cascade,
  title text not null,
  recurrence public.recurrence not null default 'monthly',
  next_due_on date not null,
  last_completed_on date,
  created_at timestamptz not null default now()
);

create index maintenance_schedules_property_id_idx on public.maintenance_schedules (property_id);
create index maintenance_schedules_appliance_id_idx on public.maintenance_schedules (appliance_id);
create index maintenance_schedules_next_due_on_idx on public.maintenance_schedules (next_due_on);

-- ---------------------------------------------------------------------------
-- expenses — both directions of money (kind = expense | income).
-- Owner|manager only, for every verb: tenants must never see the books.
-- ---------------------------------------------------------------------------

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  kind public.txn_kind not null default 'expense',
  category text not null,
  amount_cents integer not null check (amount_cents > 0),
  incurred_on date not null,
  vendor text,
  description text,
  receipt_document_id uuid references public.documents (id) on delete set null,
  recurrence public.recurrence not null default 'none',
  -- Recurrence consistency (next_occurs_on required when recurrence <> 'none')
  -- is a Zod rule, not a constraint — data-model.md §Validation rules owns it.
  next_occurs_on date,
  created_at timestamptz not null default now()
);

create index expenses_property_id_idx on public.expenses (property_id);
create index expenses_incurred_on_idx on public.expenses (incurred_on);
create index expenses_unit_id_idx on public.expenses (unit_id);

-- ---------------------------------------------------------------------------
-- tasks — property tasks (owner|manager managed, assignable) and personal
-- tasks (property_id null, owned by their creator). source/source_id record
-- what materialized the task so the cron stays exactly-once.
-- ---------------------------------------------------------------------------

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  assigned_to uuid references public.profiles (id) on delete set null,
  title text not null,
  notes text,
  due_on date,
  completed_at timestamptz,
  recurrence public.recurrence not null default 'none',
  source text not null default 'manual'
    check (source in ('manual', 'schedule', 'lease', 'warranty', 'system')),
  source_id uuid,
  created_at timestamptz not null default now()
);

create index tasks_property_id_idx on public.tasks (property_id);
create index tasks_assigned_to_idx on public.tasks (assigned_to);
create index tasks_due_on_idx on public.tasks (due_on);

-- Exactly-once materialization (data-model.md §maintenance_schedules): the
-- cron upserts on (source, source_id, due_on), so re-running the sweep on the
-- same day can never duplicate a generated task. Manual tasks (source_id null)
-- are unconstrained.
create unique index tasks_source_idempotency_idx
  on public.tasks (source, source_id, due_on)
  where source_id is not null;

-- ---------------------------------------------------------------------------
-- private.appliance_property_id — resolves a warranty''s property through its
-- appliance. SECURITY DEFINER so the lookup is not itself filtered by the
-- appliances policies (which would make warranty visibility circular).
-- ---------------------------------------------------------------------------

create or replace function private.appliance_property_id(p_appliance_id uuid)
returns uuid
language sql
security definer
stable
set search_path = ''
as $$
  select a.property_id
  from public.appliances a
  where a.id = p_appliance_id;
$$;

comment on function private.appliance_property_id(uuid) is
  'Property that owns the given appliance — the join warranties RLS needs (warranties carry no property_id).';

revoke all on function private.appliance_property_id(uuid) from public;
grant execute on function private.appliance_property_id(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Column protection: task assignees (data-model.md §RLS #3). An assignee who
-- is not owner|manager may tick the task off and nothing else — title, notes,
-- due date, assignment and provenance are all immutable for them.
--
-- Owners/managers of the task''s property, and the creator of a personal
-- (property-less) task, pass straight through. Callers with no end-user
-- identity (service role: cron materialization, seeder) are exempt.
-- ---------------------------------------------------------------------------

create or replace function public.guard_task_assignee_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if private.has_property_role(
    old.property_id,
    array['owner', 'manager']::public.member_role[]
  ) then
    return new;
  end if;

  -- Personal task: its creator owns it outright.
  if old.property_id is null and old.created_by = (select auth.uid()) then
    return new;
  end if;

  if new.id is distinct from old.id
    or new.property_id is distinct from old.property_id
    or new.created_by is distinct from old.created_by
    or new.assigned_to is distinct from old.assigned_to
    or new.title is distinct from old.title
    or new.notes is distinct from old.notes
    or new.due_on is distinct from old.due_on
    or new.recurrence is distinct from old.recurrence
    or new.source is distinct from old.source
    or new.source_id is distinct from old.source_id
    or new.created_at is distinct from old.created_at
  then
    raise exception
      'an assignee may only change completed_at on a task; ask an owner or manager to edit it'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_guard_assignee_update on public.tasks;
create trigger tasks_guard_assignee_update
  before update on public.tasks
  for each row execute function public.guard_task_assignee_update();

-- ---------------------------------------------------------------------------
-- RLS: documents — owner|manager always; other members only once shared
-- ---------------------------------------------------------------------------

alter table public.documents enable row level security;

-- Rule: owner|manager read everything; any other active member reads a row
-- only while shared_with_tenants is true.
create policy "documents_select_owner_manager_or_shared"
  on public.documents
  for select
  to authenticated
  using (
    private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
    or (shared_with_tenants and private.is_property_member(property_id))
  );

-- Rule: any active member may upload (tenants attach receipts and photos), but
-- only under their own name.
create policy "documents_insert_member_self_uploaded"
  on public.documents
  for insert
  to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and private.is_property_member(property_id)
  );

-- Rule: owner|manager, or the uploader of the row, may edit it (the
-- shared_with_tenants toggle is therefore landlord-side for landlord uploads).
create policy "documents_update_owner_manager_or_uploader"
  on public.documents
  for update
  to authenticated
  using (
    private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
    or uploaded_by = (select auth.uid())
  )
  with check (
    private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
    or uploaded_by = (select auth.uid())
  );

-- Rule: owner|manager, or the uploader, may delete it.
create policy "documents_delete_owner_manager_or_uploader"
  on public.documents
  for delete
  to authenticated
  using (
    private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
    or uploaded_by = (select auth.uid())
  );

-- ---------------------------------------------------------------------------
-- RLS: appliances — read by any active member, written by owner|manager
-- ---------------------------------------------------------------------------

alter table public.appliances enable row level security;

-- Rule: any active member (any role) may read the appliance list.
create policy "appliances_select_member"
  on public.appliances
  for select
  to authenticated
  using (private.is_property_member(property_id));

-- Rule: owner|manager may create appliances.
create policy "appliances_insert_owner_manager"
  on public.appliances
  for insert
  to authenticated
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may update appliances.
create policy "appliances_update_owner_manager"
  on public.appliances
  for update
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may delete appliances.
create policy "appliances_delete_owner_manager"
  on public.appliances
  for delete
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- RLS: warranties — same rule as appliances, resolved through the appliance
-- ---------------------------------------------------------------------------

alter table public.warranties enable row level security;

-- Rule: any active member of the appliance''s property may read.
create policy "warranties_select_member"
  on public.warranties
  for select
  to authenticated
  using (private.is_property_member(private.appliance_property_id(appliance_id)));

-- Rule: owner|manager of the appliance''s property may create.
create policy "warranties_insert_owner_manager"
  on public.warranties
  for insert
  to authenticated
  with check (
    private.has_property_role(
      private.appliance_property_id(appliance_id),
      array['owner', 'manager']::public.member_role[]
    )
  );

-- Rule: owner|manager of the appliance''s property may update.
create policy "warranties_update_owner_manager"
  on public.warranties
  for update
  to authenticated
  using (
    private.has_property_role(
      private.appliance_property_id(appliance_id),
      array['owner', 'manager']::public.member_role[]
    )
  )
  with check (
    private.has_property_role(
      private.appliance_property_id(appliance_id),
      array['owner', 'manager']::public.member_role[]
    )
  );

-- Rule: owner|manager of the appliance''s property may delete.
create policy "warranties_delete_owner_manager"
  on public.warranties
  for delete
  to authenticated
  using (
    private.has_property_role(
      private.appliance_property_id(appliance_id),
      array['owner', 'manager']::public.member_role[]
    )
  );

-- ---------------------------------------------------------------------------
-- RLS: maintenance_schedules — read by any active member, written by
-- owner|manager (the cron writes as the service role, bypassing RLS)
-- ---------------------------------------------------------------------------

alter table public.maintenance_schedules enable row level security;

-- Rule: any active member (any role) may read the schedule list.
create policy "maintenance_schedules_select_member"
  on public.maintenance_schedules
  for select
  to authenticated
  using (private.is_property_member(property_id));

-- Rule: owner|manager may create schedules.
create policy "maintenance_schedules_insert_owner_manager"
  on public.maintenance_schedules
  for insert
  to authenticated
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may update schedules.
create policy "maintenance_schedules_update_owner_manager"
  on public.maintenance_schedules
  for update
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may delete schedules.
create policy "maintenance_schedules_delete_owner_manager"
  on public.maintenance_schedules
  for delete
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- RLS: expenses — owner|manager only, every verb. There is deliberately NO
-- tenant/family/contractor path: the books are landlord-only (data-model.md
-- §RLS #2), so a tenant selecting expenses sees zero rows, always.
-- ---------------------------------------------------------------------------

alter table public.expenses enable row level security;

-- Rule: owner|manager may read.
create policy "expenses_select_owner_manager"
  on public.expenses
  for select
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may create.
create policy "expenses_insert_owner_manager"
  on public.expenses
  for insert
  to authenticated
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may update.
create policy "expenses_update_owner_manager"
  on public.expenses
  for update
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may delete.
create policy "expenses_delete_owner_manager"
  on public.expenses
  for delete
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- RLS: tasks — property tasks are visible to the property''s members and
-- managed by owner|manager; assignees get a completion path (narrowed to the
-- completed_at column by tasks_guard_assignee_update); personal tasks
-- (property_id null) belong to their creator.
-- ---------------------------------------------------------------------------

alter table public.tasks enable row level security;

-- Rule: any active member of the task''s property may read it; an assignee
-- always sees what is assigned to them; a personal task is visible to its
-- creator.
create policy "tasks_select_member_assignee_or_creator"
  on public.tasks
  for select
  to authenticated
  using (
    private.is_property_member(property_id)
    or assigned_to = (select auth.uid())
    or (property_id is null and created_by = (select auth.uid()))
  );

-- Rule: owner|manager create tasks on a property; anyone may create a personal
-- task. Either way created_by must be the caller.
create policy "tasks_insert_owner_manager_or_personal"
  on public.tasks
  for insert
  to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      property_id is null
      or private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
    )
  );

-- Rule: owner|manager may edit a property task; the assignee may complete it
-- (trigger restricts them to completed_at); the creator owns a personal task.
create policy "tasks_update_owner_manager_assignee_or_creator"
  on public.tasks
  for update
  to authenticated
  using (
    private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
    or assigned_to = (select auth.uid())
    or (property_id is null and created_by = (select auth.uid()))
  )
  with check (
    private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
    or assigned_to = (select auth.uid())
    or (property_id is null and created_by = (select auth.uid()))
  );

-- Rule: owner|manager may delete a property task; the creator may delete their
-- own personal task. An assignee may not delete anything.
create policy "tasks_delete_owner_manager_or_creator"
  on public.tasks
  for delete
  to authenticated
  using (
    private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
    or (property_id is null and created_by = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- Grants — explicit, mirroring 0001/0004. anon gets nothing.
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.documents to authenticated;
grant select, insert, update, delete on public.appliances to authenticated;
grant select, insert, update, delete on public.warranties to authenticated;
grant select, insert, update, delete on public.maintenance_schedules to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;

grant all on public.documents to service_role;
grant all on public.appliances to service_role;
grant all on public.warranties to service_role;
grant all on public.maintenance_schedules to service_role;
grant all on public.expenses to service_role;
grant all on public.tasks to service_role;
