-- 0003_claims_storage.sql — HomeOS M1 JWT claims hook + storage (T013)
-- Custom access token hook injecting is_demo + default_property_id, storage
-- buckets (property-files private / avatars public) and storage.objects
-- policies, per data-model.md §RLS #4 and #6.
--
-- The injected claims are UI hints ONLY (routing, demo banner) — policies
-- never consult them (Constitution P1: staleness).

-- ---------------------------------------------------------------------------
-- Custom access token hook
--
-- Enable it (function must exist first, i.e. after this migration runs):
--   * Local CLI: supabase/config.toml
--       [auth.hook.custom_access_token]
--       enabled = true
--       uri = "pg-functions://postgres/public/custom_access_token_hook"
--     (already enabled in this repo''s config.toml; applied on `supabase start`)
--   * Hosted: Dashboard -> Authentication -> Hooks -> Custom Access Token ->
--     Postgres function -> public.custom_access_token_hook
-- ---------------------------------------------------------------------------

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_claims jsonb;
  v_app_meta jsonb;
  v_is_demo boolean;
  v_default_property uuid;
begin
  v_user_id := (event ->> 'user_id')::uuid;
  v_claims := coalesce(event -> 'claims', '{}'::jsonb);
  v_app_meta := coalesce(v_claims -> 'app_metadata', '{}'::jsonb);

  -- is_demo: profiles is authoritative; app_metadata is the fallback; false otherwise.
  select p.is_demo into v_is_demo
  from public.profiles p
  where p.id = v_user_id;
  if v_is_demo is null then
    v_is_demo := coalesce((v_app_meta ->> 'is_demo')::boolean, false);
  end if;

  -- default_property_id: app_metadata override wins; else the user's earliest
  -- active membership; else null. One indexed lookup — kept cheap on purpose
  -- (this runs on every token issuance).
  v_default_property := nullif(v_app_meta ->> 'default_property_id', '')::uuid;
  if v_default_property is null then
    select pm.property_id into v_default_property
    from public.property_members pm
    where pm.user_id = v_user_id
      and pm.status = 'active'
    order by pm.created_at asc, pm.id asc
    limit 1;
  end if;

  v_claims := jsonb_set(v_claims, '{is_demo}', to_jsonb(v_is_demo));
  v_claims := jsonb_set(
    v_claims,
    '{default_property_id}',
    coalesce(to_jsonb(v_default_property::text), 'null'::jsonb)
  );

  return jsonb_set(event, '{claims}', v_claims);
exception when others then
  -- Null-safe by construction; belt-and-braces: never block token issuance.
  return event;
end;
$$;

comment on function public.custom_access_token_hook(jsonb) is
  'Auth hook: injects is_demo + default_property_id claims (UI hints only — never consulted by RLS). Enable via config.toml [auth.hook.custom_access_token] or Dashboard -> Authentication -> Hooks.';

-- Grants required by Supabase Auth for token hooks: supabase_auth_admin runs
-- the hook (invoker rights) and must read the tables it touches; everyone
-- else is locked out of calling it.
grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;

grant select on public.profiles to supabase_auth_admin;
grant select on public.property_members to supabase_auth_admin;

-- RLS pass-through for the auth admin (both tables have RLS enabled; the hook
-- runs as supabase_auth_admin, which does not bypass RLS).
create policy "profiles_auth_admin_select"
  on public.profiles
  for select
  to supabase_auth_admin
  using (true);

create policy "property_members_auth_admin_select"
  on public.property_members
  for select
  to supabase_auth_admin
  using (true);

-- ---------------------------------------------------------------------------
-- Storage buckets
--   property-files: private, 10 MB per object (PDF cap; images are
--                   client-resized before upload). Object paths are
--                   <property_id>/<...>; all reads go through short-lived
--                   signed URLs issued server-side (FR-023).
--   avatars:        public-read, owner-write. Object paths are <user_id>/<...>.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('property-files', 'property-files', false, 10485760)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit;

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update
  set public = excluded.public;

-- ---------------------------------------------------------------------------
-- storage.objects policies — property-files
-- First path segment is the property id: (storage.foldername(name))[1]::uuid
-- ---------------------------------------------------------------------------

-- Rule: SELECT any active member of the property (tenant-visible kinds are
-- additionally gated app-side by issuing signed URLs server-side only).
create policy "property_files_select_member"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'property-files'
    and private.has_property_role(
      ((storage.foldername(name))[1])::uuid,
      array['owner', 'manager', 'tenant', 'family', 'contractor']::public.member_role[]
    )
  );

-- Rule: INSERT any active member (tenants attach maintenance photos).
create policy "property_files_insert_member"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'property-files'
    and private.has_property_role(
      ((storage.foldername(name))[1])::uuid,
      array['owner', 'manager', 'tenant', 'family', 'contractor']::public.member_role[]
    )
  );

-- Rule: UPDATE owner|manager or the object uploader (mirrors DELETE; needed
-- for upsert-style re-uploads).
create policy "property_files_update_owner_manager_or_uploader"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'property-files'
    and (
      private.has_property_role(
        ((storage.foldername(name))[1])::uuid,
        array['owner', 'manager']::public.member_role[]
      )
      or owner_id = (select auth.uid())::text
    )
  )
  with check (
    bucket_id = 'property-files'
    and (
      private.has_property_role(
        ((storage.foldername(name))[1])::uuid,
        array['owner', 'manager']::public.member_role[]
      )
      or owner_id = (select auth.uid())::text
    )
  );

-- Rule: DELETE owner|manager or the object uploader.
create policy "property_files_delete_owner_manager_or_uploader"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'property-files'
    and (
      private.has_property_role(
        ((storage.foldername(name))[1])::uuid,
        array['owner', 'manager']::public.member_role[]
      )
      or owner_id = (select auth.uid())::text
    )
  );

-- ---------------------------------------------------------------------------
-- storage.objects policies — avatars (public-read, owner-write; first path
-- segment is the owning user id)
-- ---------------------------------------------------------------------------

-- Rule: public read (bucket is public; policy covers API-path reads too).
create policy "avatars_select_public"
  on storage.objects
  for select
  to public
  using (bucket_id = 'avatars');

-- Rule: users write only inside their own <user_id>/ folder.
create policy "avatars_insert_own_folder"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "avatars_update_own_folder"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "avatars_delete_own_folder"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
