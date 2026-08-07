-- 0004_structure.sql — HomeOS US2 structure layer (T028)
-- units, rooms, leases (+ overlapping-active-lease exclusion constraint),
-- lease_tenants, contractors; the membership helpers those policies need; RLS
-- policies (incl. tenant unit-scoping); BEFORE UPDATE trigger guarding the
-- lease financial columns.
--
-- Conventions (data-model.md): UUID PKs via gen_random_uuid(), created_at
-- timestamptz default now() on every table, money in integer cents.
-- Ordering: extension -> tables -> deferred FKs from 0001 -> helper functions
-- -> triggers -> RLS policies -> grants. Enums all exist from 0001.

-- ---------------------------------------------------------------------------
-- btree_gist — lets a GiST exclusion constraint mix an equality column
-- (unit_id uuid) with a range overlap operator (daterange &&). Required by the
-- no-overlapping-active-leases constraint below (FR-009).
--
-- Created in the default schema on purpose: the Supabase-preferred
-- `with schema extensions` form is a no-op when the extension already exists
-- elsewhere, and a bare CREATE EXTENSION also works on a vanilla Postgres used
-- for hand-verifying these migrations. It only adds operator classes.
-- ---------------------------------------------------------------------------

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------------
-- units (rental mode) — the tenant-scoping anchor: property_members.unit_id
-- points here, and every tenant-visible row is filtered through it.
-- ---------------------------------------------------------------------------

create table public.units (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  bedrooms integer check (bedrooms >= 0),
  bathrooms numeric(4, 1) check (bathrooms >= 0),
  sqft integer check (sqft >= 0),
  market_rent_cents integer check (market_rent_cents >= 0),
  created_at timestamptz not null default now()
);

comment on table public.units is
  'Rentable units of a property. property_members.unit_id references a unit to scope a tenant to it.';

create index units_property_id_idx on public.units (property_id);

-- ---------------------------------------------------------------------------
-- rooms (home mode)
-- ---------------------------------------------------------------------------

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  room_type text,
  created_at timestamptz not null default now()
);

create index rooms_property_id_idx on public.rooms (property_id);

-- ---------------------------------------------------------------------------
-- Deferred foreign keys from 0001 — units did not exist yet when
-- property_members and invitations were created. Both are ON DELETE SET NULL:
-- deleting a unit must not delete a membership or an invitation, it only drops
-- the scoping (the row then behaves as an unscoped member/invite).
-- ---------------------------------------------------------------------------

alter table public.property_members
  add constraint property_members_unit_id_fkey
  foreign key (unit_id) references public.units (id) on delete set null;

alter table public.invitations
  add constraint invitations_unit_id_fkey
  foreign key (unit_id) references public.units (id) on delete set null;

-- ---------------------------------------------------------------------------
-- leases
--
-- document_id / extraction_job_id are declared here (data-model.md §Structure
-- & leases) but stay FK-less until their tables exist: documents arrives in
-- 0005 (FK added there), extraction_jobs with the AI phase.
-- ---------------------------------------------------------------------------

create table public.leases (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  status public.lease_status not null default 'draft',
  start_date date not null,
  end_date date not null,
  rent_amount_cents integer not null check (rent_amount_cents >= 0),
  rent_due_day integer not null default 1 check (rent_due_day between 1 and 31),
  deposit_cents integer not null default 0 check (deposit_cents >= 0),
  late_fee_cents integer not null default 0 check (late_fee_cents >= 0),
  late_fee_grace_days integer not null default 0 check (late_fee_grace_days >= 0),
  notice_period_days integer not null default 30 check (notice_period_days >= 0),
  policies jsonb not null default '{}'::jsonb,
  -- FK to documents is added in 0005_assets_docs_money.sql.
  document_id uuid,
  -- FK to extraction_jobs is added with the AI-jobs migration.
  extraction_job_id uuid,
  created_at timestamptz not null default now(),
  constraint leases_dates_ordered check (end_date >= start_date),
  -- FR-009: a unit can never have two ACTIVE leases whose terms overlap.
  -- Inclusive bounds ('[]') so a lease ending on the day another starts is an
  -- overlap. Drafts, ended, and renewed leases are exempt (partial predicate).
  constraint leases_no_overlapping_active
    exclude using gist (
      unit_id with =,
      daterange(start_date, end_date, '[]') with &&
    ) where (status = 'active')
);

comment on constraint leases_no_overlapping_active on public.leases is
  'FR-009: no two active leases may overlap on the same unit (inclusive date bounds).';

create index leases_property_id_idx on public.leases (property_id);
create index leases_unit_id_idx on public.leases (unit_id);

-- ---------------------------------------------------------------------------
-- lease_tenants — occupants, who may have no account at all (profile_id null)
-- ---------------------------------------------------------------------------

create table public.lease_tenants (
  id uuid primary key default gen_random_uuid(),
  lease_id uuid not null references public.leases (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,
  display_name text not null,
  email text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);

create index lease_tenants_lease_id_idx on public.lease_tenants (lease_id);
create index lease_tenants_profile_id_idx on public.lease_tenants (profile_id);

-- ---------------------------------------------------------------------------
-- contractors — the owner''s private phonebook, assignable without an account.
-- Scoped to owner_id = auth.uid() (data-model.md §RLS #2), NOT to a property.
-- ---------------------------------------------------------------------------

create table public.contractors (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  trade text,
  phone text,
  email text,
  notes text,
  linked_user_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index contractors_owner_id_idx on public.contractors (owner_id);

-- ---------------------------------------------------------------------------
-- Membership helpers (private schema — not reachable over the Data API).
-- All SECURITY DEFINER + STABLE with an empty search_path, like 0002: they
-- read property_members/leases without tripping those tables'' own policies.
-- ---------------------------------------------------------------------------

-- "Any active member, any role" — the SELECT predicate shared by units, rooms,
-- appliances, warranties, schedules and shared documents. Spelled once so the
-- role list cannot drift between a dozen policies.
create or replace function private.is_property_member(p_property_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select private.has_property_role(
    p_property_id,
    array['owner', 'manager', 'tenant', 'family', 'contractor']::public.member_role[]
  );
$$;

comment on function private.is_property_member(uuid) is
  'True when the caller is an ACTIVE member of the property in any role.';

revoke all on function private.is_property_member(uuid) from public;
grant execute on function private.is_property_member(uuid)
  to anon, authenticated, service_role;

-- Tenant unit-scoping: the caller is an active TENANT of this property whose
-- membership is pinned to this exact unit (data-model.md §RLS #2).
create or replace function private.is_unit_tenant(p_property_id uuid, p_unit_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.property_members pm
    where pm.property_id = p_property_id
      and pm.user_id = (select auth.uid())
      and pm.status = 'active'
      and pm.role = 'tenant'
      and pm.unit_id is not null
      and pm.unit_id = p_unit_id
  );
$$;

comment on function private.is_unit_tenant(uuid, uuid) is
  'True when the caller is an active tenant scoped to exactly this unit — the tenant half of lease visibility.';

revoke all on function private.is_unit_tenant(uuid, uuid) from public;
grant execute on function private.is_unit_tenant(uuid, uuid)
  to anon, authenticated, service_role;

-- Lease visibility, reused verbatim by lease_tenants ("follows its parent
-- lease"). Owner|manager see every lease; a tenant sees only their own unit''s.
create or replace function private.lease_is_visible(p_lease_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.leases l
    where l.id = p_lease_id
      and (
        private.has_property_role(
          l.property_id,
          array['owner', 'manager']::public.member_role[]
        )
        or private.is_unit_tenant(l.property_id, l.unit_id)
      )
  );
$$;

comment on function private.lease_is_visible(uuid) is
  'True when the caller may read this lease: owner|manager of its property, or the tenant of its unit.';

revoke all on function private.lease_is_visible(uuid) from public;
grant execute on function private.lease_is_visible(uuid)
  to anon, authenticated, service_role;

-- Write side of the same relationship: owner|manager of the lease''s property.
create or replace function private.lease_is_manageable(p_lease_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.leases l
    where l.id = p_lease_id
      and private.has_property_role(
        l.property_id,
        array['owner', 'manager']::public.member_role[]
      )
  );
$$;

revoke all on function private.lease_is_manageable(uuid) from public;
grant execute on function private.lease_is_manageable(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Column protection: lease financial terms (data-model.md §RLS #3 — column
-- GRANTs are per-DB-role and cannot distinguish app roles, so the guard is a
-- trigger). Today only owner|manager hold an UPDATE policy on leases, so this
-- is defence in depth; it is what keeps the rent, deposit, fees and term dates
-- immutable if a narrower tenant/contractor UPDATE policy is ever added.
--
-- Callers with no end-user identity (service role: cron, seeder, Edge
-- Function, invitation acceptance — data-model.md §RLS #5) are exempt: they
-- bypass RLS by design and would otherwise be blocked by their own guard.
-- ---------------------------------------------------------------------------

create or replace function public.guard_lease_financial_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if (
    new.rent_amount_cents is distinct from old.rent_amount_cents
    or new.deposit_cents is distinct from old.deposit_cents
    or new.late_fee_cents is distinct from old.late_fee_cents
    or new.late_fee_grace_days is distinct from old.late_fee_grace_days
    or new.start_date is distinct from old.start_date
    or new.end_date is distinct from old.end_date
    or new.rent_due_day is distinct from old.rent_due_day
  ) and not private.has_property_role(
    new.property_id,
    array['owner', 'manager']::public.member_role[]
  ) then
    raise exception
      'lease financial terms (rent, deposit, fees, term dates, due day) may only be changed by an owner or manager'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists leases_guard_financial_columns on public.leases;
create trigger leases_guard_financial_columns
  before update on public.leases
  for each row execute function public.guard_lease_financial_columns();

-- ---------------------------------------------------------------------------
-- RLS: units — read by any active member, written by owner|manager
-- ---------------------------------------------------------------------------

alter table public.units enable row level security;

-- Rule: any active member (any role) may read the unit list.
create policy "units_select_member"
  on public.units
  for select
  to authenticated
  using (private.is_property_member(property_id));

-- Rule: owner|manager may create units.
create policy "units_insert_owner_manager"
  on public.units
  for insert
  to authenticated
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may update units.
create policy "units_update_owner_manager"
  on public.units
  for update
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may delete units.
create policy "units_delete_owner_manager"
  on public.units
  for delete
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- RLS: rooms — same shape as units
-- ---------------------------------------------------------------------------

alter table public.rooms enable row level security;

-- Rule: any active member (any role) may read the room list.
create policy "rooms_select_member"
  on public.rooms
  for select
  to authenticated
  using (private.is_property_member(property_id));

-- Rule: owner|manager may create rooms.
create policy "rooms_insert_owner_manager"
  on public.rooms
  for insert
  to authenticated
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may update rooms.
create policy "rooms_update_owner_manager"
  on public.rooms
  for update
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may delete rooms.
create policy "rooms_delete_owner_manager"
  on public.rooms
  for delete
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- RLS: leases — owner|manager full; tenants read their own unit''s lease only.
--
-- Deliberately tighter than the generic "SELECT: any active member" pattern of
-- data-model.md §RLS #2: a lease carries rent, deposit and fee amounts, so
-- family and contractor members get no read access at all (Constitution P1 —
-- money is owner|manager territory, same rationale as expenses).
-- ---------------------------------------------------------------------------

alter table public.leases enable row level security;

-- Rule: owner|manager read every lease of the property; a tenant reads only
-- leases on the unit their membership is scoped to.
create policy "leases_select_owner_manager_or_unit_tenant"
  on public.leases
  for select
  to authenticated
  using (
    private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
    or private.is_unit_tenant(property_id, unit_id)
  );

-- Rule: owner|manager may create leases.
create policy "leases_insert_owner_manager"
  on public.leases
  for insert
  to authenticated
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may update leases (financial columns additionally
-- guarded by leases_guard_financial_columns above).
create policy "leases_update_owner_manager"
  on public.leases
  for update
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may delete leases.
create policy "leases_delete_owner_manager"
  on public.leases
  for delete
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- RLS: lease_tenants — visibility follows the parent lease exactly
-- ---------------------------------------------------------------------------

alter table public.lease_tenants enable row level security;

-- Rule: readable by whoever may read the parent lease (owner|manager, or the
-- tenant of that lease''s unit).
create policy "lease_tenants_select_follows_lease"
  on public.lease_tenants
  for select
  to authenticated
  using (private.lease_is_visible(lease_id));

-- Rule: owner|manager of the parent lease''s property may add occupants.
create policy "lease_tenants_insert_owner_manager"
  on public.lease_tenants
  for insert
  to authenticated
  with check (private.lease_is_manageable(lease_id));

-- Rule: owner|manager of the parent lease''s property may edit occupants.
create policy "lease_tenants_update_owner_manager"
  on public.lease_tenants
  for update
  to authenticated
  using (private.lease_is_manageable(lease_id))
  with check (private.lease_is_manageable(lease_id));

-- Rule: owner|manager of the parent lease''s property may remove occupants.
create policy "lease_tenants_delete_owner_manager"
  on public.lease_tenants
  for delete
  to authenticated
  using (private.lease_is_manageable(lease_id));

-- ---------------------------------------------------------------------------
-- RLS: contractors — a personal phonebook, scoped to its owner for every verb
-- ---------------------------------------------------------------------------

alter table public.contractors enable row level security;

-- Rule: you see only the contractors you entered.
create policy "contractors_select_own"
  on public.contractors
  for select
  to authenticated
  using (owner_id = (select auth.uid()));

-- Rule: you may only create contractors owned by you.
create policy "contractors_insert_own"
  on public.contractors
  for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

-- Rule: you may only edit your own contractors (and cannot hand them off).
create policy "contractors_update_own"
  on public.contractors
  for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Rule: you may only delete your own contractors.
create policy "contractors_delete_own"
  on public.contractors
  for delete
  to authenticated
  using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Grants — explicit, mirroring 0001. RLS above is the row-level boundary;
-- anon gets nothing.
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.units to authenticated;
grant select, insert, update, delete on public.rooms to authenticated;
grant select, insert, update, delete on public.leases to authenticated;
grant select, insert, update, delete on public.lease_tenants to authenticated;
grant select, insert, update, delete on public.contractors to authenticated;

grant all on public.units to service_role;
grant all on public.rooms to service_role;
grant all on public.leases to service_role;
grant all on public.lease_tenants to service_role;
grant all on public.contractors to service_role;
