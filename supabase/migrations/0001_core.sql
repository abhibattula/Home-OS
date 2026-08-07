-- 0001_core.sql — HomeOS M1 core schema (T011)
-- Enums (all of data-model.md), profiles (+ auth.users trigger), properties,
-- property_members, invitations.
--
-- Conventions (data-model.md): UUID PKs via gen_random_uuid(), created_at
-- timestamptz default now() on every table, money in integer cents.
-- Ordering: types -> tables -> indexes -> grants. RLS policies live in
-- 0002_authz.sql; storage + JWT claims in 0003_claims_storage.sql.

-- ---------------------------------------------------------------------------
-- Enums (data-model.md §Enums — created up front so later migrations can rely
-- on them; only a subset is used by the M1 tables below)
-- ---------------------------------------------------------------------------

create type public.property_mode as enum ('home', 'rental');
create type public.member_role as enum ('owner', 'manager', 'tenant', 'family', 'contractor');
create type public.member_status as enum ('invited', 'active', 'removed');
create type public.lease_status as enum ('draft', 'active', 'ended', 'renewed');
create type public.request_status as enum ('open', 'assigned', 'in_progress', 'completed', 'cancelled');
create type public.priority as enum ('low', 'medium', 'high', 'urgent');
create type public.request_category as enum (
  'plumbing', 'electrical', 'hvac', 'appliance', 'structural',
  'pest', 'landscaping', 'safety', 'other'
);
create type public.doc_category as enum (
  'lease', 'warranty', 'manual', 'insurance', 'receipt', 'tax', 'photo', 'other'
);
create type public.job_status as enum ('queued', 'processing', 'succeeded', 'failed');
create type public.job_type as enum ('lease_extraction', 'warranty_extraction', 'doc_summary');
create type public.txn_kind as enum ('expense', 'income');
create type public.thread_kind as enum ('property', 'maintenance', 'direct');
create type public.recurrence as enum ('none', 'weekly', 'monthly', 'quarterly', 'yearly');

-- ---------------------------------------------------------------------------
-- profiles — one row per auth user, created by trigger on auth.users insert
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  email text,
  phone text,
  avatar_url text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

comment on table public.profiles is
  'One row per auth user; created automatically by handle_new_user() on auth.users insert.';

-- SECURITY DEFINER: runs as the function owner (postgres) so it can insert
-- into public.profiles regardless of the caller''s grants/RLS. Empty
-- search_path per Supabase security guidance; all references schema-qualified.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url, is_demo)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url',
    coalesce((new.raw_app_meta_data ->> 'is_demo')::boolean, false)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- properties
-- ---------------------------------------------------------------------------

create table public.properties (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  mode public.property_mode not null,
  address_line1 text,
  address_line2 text,
  city text,
  state text,
  postal_code text,
  cover_photo_path text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create index properties_created_by_idx on public.properties (created_by);

-- ---------------------------------------------------------------------------
-- property_members — the authorization spine
-- ---------------------------------------------------------------------------

create table public.property_members (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null,
  -- FK to units is added in 0004_structure.sql once the units table exists.
  unit_id uuid,
  status public.member_status not null default 'active',
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (property_id, user_id)
);

comment on table public.property_members is
  'Membership spine consulted by private.has_property_role(); status=''active'' is required for any access.';

create index property_members_user_id_idx on public.property_members (user_id);

-- ---------------------------------------------------------------------------
-- invitations — single-use; acceptance is performed by the service role
-- (the invitee has no membership yet), stamping accepted_* and creating the
-- membership atomically
-- ---------------------------------------------------------------------------

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  email text not null,
  role public.member_role not null,
  -- FK to units is added in 0004_structure.sql once the units table exists.
  unit_id uuid,
  token text not null unique,
  expires_at timestamptz not null,
  accepted_by uuid references public.profiles (id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create index invitations_property_id_idx on public.invitations (property_id);

-- ---------------------------------------------------------------------------
-- Grants — Supabase no longer auto-exposes new public entities to the Data
-- API roles, so grants are explicit. RLS (0002) is the row-level boundary;
-- anon gets nothing on these tables.
-- ---------------------------------------------------------------------------

grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.properties to authenticated;
grant select, insert, update, delete on public.property_members to authenticated;
grant select, insert, update, delete on public.invitations to authenticated;

grant all on public.profiles to service_role;
grant all on public.properties to service_role;
grant all on public.property_members to service_role;
grant all on public.invitations to service_role;
