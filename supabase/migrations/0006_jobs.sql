-- 0006_jobs.sql — HomeOS US3 AI extraction jobs (T041)
-- extraction_jobs + RLS, the document→property helpers those policies need,
-- the re-queue column guard, the FK backrefs 0004/0005 deferred, and the
-- Realtime publication membership the review UI subscribes to.
--
-- Conventions (data-model.md): UUID PKs via gen_random_uuid(), created_at
-- timestamptz default now() on every table. Ordering mirrors 0004/0005:
-- table -> deferred FKs -> helper functions -> trigger -> RLS policies ->
-- realtime -> grants. Enums (job_status, job_type) all exist from 0001.

-- ---------------------------------------------------------------------------
-- extraction_jobs — one row per asynchronous model run over one document
-- (data-model.md §Documents & AI jobs).
--
-- State machine: queued -> processing -> succeeded | failed, plus
-- failed -> queued on a manual retry. Three parties write it and each owns a
-- different slice:
--
--   * the app (owner|manager, RLS) enqueues a fresh `queued` row and may
--     re-queue a `failed` one — nothing else (policies + guard trigger below);
--   * the Edge Function worker (service role) owns status/model/result/error/
--     started_at/finished_at;
--   * the daily cron sweep (service role) owns attempt_count for jobs that
--     went silent (contracts/api-routes.md §GET /api/cron/daily, duty 4).
--
-- The worker NEVER writes leases/warranties: acceptance is a human action in
-- the review UI, which stamps extraction_job_id via the backrefs below.
-- ---------------------------------------------------------------------------

create table public.extraction_jobs (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  job_type public.job_type not null,
  status public.job_status not null default 'queued',
  -- The model id actually used, stamped by the worker (lib/ai/models.ts).
  -- Null while queued; 'mock' when the worker ran with AI_MOCK=1.
  model text,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  error text,
  result jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.extraction_jobs is
  'Asynchronous AI extraction runs over a document. Written by the Edge Function worker (service role); the app may only enqueue and re-queue.';

comment on column public.extraction_jobs.result is
  'LeaseExtraction / WarrantyExtraction / doc-summary payload — contracts/ai-schemas.md. Parsed with the Zod schema before anything is copied into leases/warranties.';

comment on column public.extraction_jobs.attempt_count is
  'Incremented by the worker on failure and by the cron sweep when it re-invokes a stuck job. At 3 the sweep gives up and marks the job failed.';

create index extraction_jobs_document_id_idx
  on public.extraction_jobs (document_id);

-- The cron sweep''s only query: "queued|processing rows older than 10 minutes".
-- Leading status keeps the daily scan off the succeeded/failed bulk.
create index extraction_jobs_status_created_at_idx
  on public.extraction_jobs (status, created_at);

-- ---------------------------------------------------------------------------
-- Deferred foreign keys — leases.extraction_job_id (declared FK-less in 0004)
-- and warranties.extraction_job_id (0005). ON DELETE SET NULL: pruning a job
-- must never delete the lease or warranty a human already accepted; it only
-- drops the provenance link.
-- ---------------------------------------------------------------------------

alter table public.leases
  add constraint leases_extraction_job_id_fkey
  foreign key (extraction_job_id) references public.extraction_jobs (id) on delete set null;

alter table public.warranties
  add constraint warranties_extraction_job_id_fkey
  foreign key (extraction_job_id) references public.extraction_jobs (id) on delete set null;

-- ---------------------------------------------------------------------------
-- private.document_property_id — the join extraction_jobs RLS needs
-- (extraction_jobs carries no property_id). SECURITY DEFINER so the lookup is
-- not itself filtered by the documents policies, which would make job
-- visibility circular. Same shape as private.appliance_property_id (0005).
-- ---------------------------------------------------------------------------

create or replace function private.document_property_id(p_document_id uuid)
returns uuid
language sql
security definer
stable
set search_path = ''
as $$
  select d.property_id
  from public.documents d
  where d.id = p_document_id;
$$;

comment on function private.document_property_id(uuid) is
  'Property that owns the given document — the join extraction_jobs RLS needs (jobs carry no property_id).';

revoke all on function private.document_property_id(uuid) from public;
grant execute on function private.document_property_id(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- private.document_is_visible — the documents SELECT predicate (0005), spelled
-- once so a job can never be more visible than the document it describes.
--
-- data-model.md calls extraction_jobs "member-visible via document→property".
-- Following the document''s own visibility is the same rule for a shared
-- document and strictly tighter for an unshared one: a job result carries the
-- full extracted lease terms, so widening it past the PDF would hand a tenant
-- exactly what the documents policy withholds (Constitution P1 — RLS is the
-- security boundary). Widen here, in one place, if that is ever wanted.
-- ---------------------------------------------------------------------------

create or replace function private.document_is_visible(p_document_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.documents d
    where d.id = p_document_id
      and (
        private.has_property_role(
          d.property_id,
          array['owner', 'manager']::public.member_role[]
        )
        or (d.shared_with_tenants and private.is_property_member(d.property_id))
      )
  );
$$;

comment on function private.document_is_visible(uuid) is
  'True when the caller may read this document: owner|manager of its property, or any active member once it is shared with tenants.';

revoke all on function private.document_is_visible(uuid) from public;
grant execute on function private.document_is_visible(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Column protection: the manual retry (data-model.md §RLS #3 — column GRANTs
-- are per-DB-role and cannot distinguish app roles, so the guard is a
-- trigger). The UPDATE policy below already narrows end users to
-- failed -> queued; this narrows the same update to the *columns* a retry may
-- touch, so a re-queue can never smuggle in a fabricated result.
--
-- Callers with no end-user identity (service role: the Edge Function worker,
-- the cron sweep, the seeder — data-model.md §RLS #5) are exempt: they own the
-- rest of the state machine and would otherwise be blocked by their own guard.
-- ---------------------------------------------------------------------------

create or replace function public.guard_extraction_job_requeue()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if old.status <> 'failed' or new.status <> 'queued' then
    raise exception
      'an extraction job can only be re-queued, and only after it has failed'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id
    or new.document_id is distinct from old.document_id
    or new.job_type is distinct from old.job_type
    or new.model is distinct from old.model
    or new.result is distinct from old.result
    or new.created_at is distinct from old.created_at
  then
    raise exception
      'a retry may only change the job status; the worker owns everything else'
      using errcode = '42501';
  end if;

  -- Normalise the re-queue so the worker starts from a clean row. Resetting
  -- attempt_count is the point of a human retry: it hands back the three
  -- attempts the cron sweep budgets (contracts/api-routes.md, duty 4).
  new.attempt_count := 0;
  new.error := null;
  new.started_at := null;
  new.finished_at := null;

  return new;
end;
$$;

drop trigger if exists extraction_jobs_guard_requeue on public.extraction_jobs;
create trigger extraction_jobs_guard_requeue
  before update on public.extraction_jobs
  for each row execute function public.guard_extraction_job_requeue();

-- ---------------------------------------------------------------------------
-- RLS: extraction_jobs
-- ---------------------------------------------------------------------------

alter table public.extraction_jobs enable row level security;

-- Rule: you may read a job exactly when you may read its document.
create policy "extraction_jobs_select_document_visible"
  on public.extraction_jobs
  for select
  to authenticated
  using (private.document_is_visible(document_id));

-- Rule: owner|manager may enqueue, and only a genuinely fresh job — a queued
-- row with no attempts, no result and no error. Everything the worker owns
-- must be empty at insert time, so the app cannot invent a "succeeded" job
-- with a result it wrote itself.
create policy "extraction_jobs_insert_owner_manager_queued"
  on public.extraction_jobs
  for insert
  to authenticated
  with check (
    private.has_property_role(
      private.document_property_id(document_id),
      array['owner', 'manager']::public.member_role[]
    )
    and status = 'queued'
    and attempt_count = 0
    and result is null
    and error is null
    and started_at is null
    and finished_at is null
  );

-- Rule: owner|manager may re-queue a failed job — the Retry button, and the
-- only end-user UPDATE path there is. The guard trigger above restricts which
-- columns the update may touch.
create policy "extraction_jobs_update_owner_manager_requeue"
  on public.extraction_jobs
  for update
  to authenticated
  using (
    status = 'failed'
    and private.has_property_role(
      private.document_property_id(document_id),
      array['owner', 'manager']::public.member_role[]
    )
  )
  with check (
    status = 'queued'
    and private.has_property_role(
      private.document_property_id(document_id),
      array['owner', 'manager']::public.member_role[]
    )
  );

-- No DELETE policy on purpose: jobs are provenance. They disappear with their
-- document (ON DELETE CASCADE above), which is the only way to remove one.

-- ---------------------------------------------------------------------------
-- Realtime — the review UI watches its own job row over postgres_changes
-- (contracts/api-routes.md §Realtime channels). RLS still applies to the
-- replicated row, so a subscriber sees only jobs it could have SELECTed.
--
-- Wrapped in a guard so these migrations still apply to a vanilla Postgres
-- (no supabase_realtime publication) used for hand-verifying the SQL.
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'extraction_jobs'
     )
  then
    execute 'alter publication supabase_realtime add table public.extraction_jobs';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Grants — explicit, mirroring 0001/0004/0005. anon gets nothing, and
-- `authenticated` gets no DELETE (there is no delete policy to back it).
-- ---------------------------------------------------------------------------

grant select, insert, update on public.extraction_jobs to authenticated;
grant all on public.extraction_jobs to service_role;
