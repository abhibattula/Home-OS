-- 0002_authz.sql — HomeOS M1 authorization layer (T012)
-- private schema, membership functions, owner-membership trigger, and RLS
-- policies for profiles / properties / property_members / invitations,
-- per data-model.md §RLS strategy.
--
-- Recursion trap (data-model.md §RLS #1): policies on property_members never
-- self-query under RLS. They use auth.uid() = user_id or the SECURITY DEFINER
-- membership function, which bypasses RLS because its owner (postgres) owns
-- the table.

-- ---------------------------------------------------------------------------
-- private schema — not in PostgREST''s exposed schemas or search_path
-- (supabase/config.toml [api]), so nothing here is reachable via the Data API
-- even though `authenticated` can execute it from within policies.
-- ---------------------------------------------------------------------------

create schema if not exists private;

revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- private.has_property_role — THE authorization function (Constitution P1).
-- SECURITY DEFINER + STABLE; reads property_members for the calling user.
-- ---------------------------------------------------------------------------

create or replace function private.has_property_role(
  p_property_id uuid,
  p_roles public.member_role[]
)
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
      and pm.role = any (p_roles)
  );
$$;

comment on function private.has_property_role(uuid, public.member_role[]) is
  'True when the calling user is an ACTIVE member of the property with one of the given roles. The single authorization function all policies build on.';

-- Executable by API roles from inside policies, but never reachable over the
-- Data API (private schema is not exposed). anon is included so storage
-- policies evaluate to a clean false (auth.uid() is null) instead of erroring.
revoke all on function private.has_property_role(uuid, public.member_role[]) from public;
grant execute on function private.has_property_role(uuid, public.member_role[])
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- private.shares_property_with — do the caller and the given user share an
-- active membership in any property? Used by the profiles SELECT policy so it
-- does not depend on property_members'' own policies (definer bypasses RLS).
-- ---------------------------------------------------------------------------

create or replace function private.shares_property_with(p_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.property_members me
    join public.property_members them
      on them.property_id = me.property_id
    where me.user_id = (select auth.uid())
      and me.status = 'active'
      and them.user_id = p_user_id
      and them.status = 'active'
  );
$$;

revoke all on function private.shares_property_with(uuid) from public;
grant execute on function private.shares_property_with(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Owner-membership trigger: creating a property auto-creates the creator''s
-- active owner membership. SECURITY DEFINER so the insert bypasses the
-- property_members policies (at insert time the creator has no membership yet
-- — the exact bootstrap the task calls "allow the initial owner-membership
-- trigger").
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_property()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.property_members (property_id, user_id, role, status)
  values (new.id, new.created_by, 'owner', 'active')
  on conflict (property_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_property_created on public.properties;
create trigger on_property_created
  after insert on public.properties
  for each row execute function public.handle_new_property();

-- ---------------------------------------------------------------------------
-- RLS: profiles
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;

-- Rule: self read; members of shared properties may read basic profile.
create policy "profiles_select_self_or_shared_property"
  on public.profiles
  for select
  to authenticated
  using (
    id = (select auth.uid())
    or private.shares_property_with(id)
  );

-- Rule: self update only. No INSERT/DELETE policies: rows are created by the
-- auth.users trigger and removed by the auth.users cascade (service role
-- bypasses RLS where needed).
create policy "profiles_update_self"
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- RLS: properties
-- ---------------------------------------------------------------------------

alter table public.properties enable row level security;

-- Rule: any active member (any role) may read. created_by is additionally
-- allowed so INSERT ... RETURNING works on creation — the owner membership is
-- written by an AFTER trigger, i.e. after the RETURNING row is checked
-- against SELECT policies (deliberate, documented extension of the pattern).
create policy "properties_select_member_or_creator"
  on public.properties
  for select
  to authenticated
  using (
    created_by = (select auth.uid())
    or private.has_property_role(
      id,
      array['owner', 'manager', 'tenant', 'family', 'contractor']::public.member_role[]
    )
  );

-- Rule: any authenticated user may create a property they own.
create policy "properties_insert_self_created"
  on public.properties
  for insert
  to authenticated
  with check (created_by = (select auth.uid()));

-- Rule: owner|manager may update.
create policy "properties_update_owner_manager"
  on public.properties
  for update
  to authenticated
  using (private.has_property_role(id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(id, array['owner', 'manager']::public.member_role[]));

-- Rule: owner|manager may delete.
create policy "properties_delete_owner_manager"
  on public.properties
  for delete
  to authenticated
  using (private.has_property_role(id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- RLS: property_members (no self-query — auth.uid() or definer function only)
-- ---------------------------------------------------------------------------

alter table public.property_members enable row level security;

-- Rule: a user sees their own membership row; owner|manager see the whole
-- member list of their property.
create policy "property_members_select_self_or_owner_manager"
  on public.property_members
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.has_property_role(property_id, array['owner', 'manager']::public.member_role[])
  );

-- Rule: owner|manager manage memberships. The initial owner membership is
-- created by the SECURITY DEFINER trigger above (bypasses these policies);
-- invitation acceptance runs as the service role (bypasses RLS).
create policy "property_members_insert_owner_manager"
  on public.property_members
  for insert
  to authenticated
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

create policy "property_members_update_owner_manager"
  on public.property_members
  for update
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

create policy "property_members_delete_owner_manager"
  on public.property_members
  for delete
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- RLS: invitations (owner|manager only, all verbs; acceptance = service role)
-- ---------------------------------------------------------------------------

alter table public.invitations enable row level security;

create policy "invitations_select_owner_manager"
  on public.invitations
  for select
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

create policy "invitations_insert_owner_manager"
  on public.invitations
  for insert
  to authenticated
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

create policy "invitations_update_owner_manager"
  on public.invitations
  for update
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]))
  with check (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));

create policy "invitations_delete_owner_manager"
  on public.invitations
  for delete
  to authenticated
  using (private.has_property_role(property_id, array['owner', 'manager']::public.member_role[]));
