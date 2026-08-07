-- 0009_assistant.sql — HomeOS US6 assistant threads + messages (T067)
--
-- Two tables and the strictest RLS in the schema. Everywhere else in HomeOS
-- visibility is a *property* question answered by private.has_property_role();
-- here it is a *person* question — `user_id = auth.uid()`, full stop, exactly
-- like notifications and push_subscriptions in 0008 (data-model.md §RLS #2).
-- There is no owner|manager widening and no "we share a property" path: a
-- conversation with the assistant is a conversation with yourself, and a
-- landlord reading a tenant's chat would be reading their private notes.
--
-- That rule is only half the security story. The other half is that every tool
-- the assistant can call executes through the *caller's* RLS-scoped Supabase
-- client (lib/ai/tools/read.ts, lib/ai/tools/write.ts) rather than the service
-- role — so a prompt injected into a document, a maintenance description or a
-- chat message can at worst make the model ask for data the caller could have
-- read anyway. Constitution P1: RLS is the security boundary, and it is the
-- boundary for the model too.
--
-- Conventions (data-model.md): UUID PKs, created_at timestamptz default now()
-- on every table. Ordering mirrors 0004–0008: tables -> helper function ->
-- triggers -> RLS policies -> grants.

-- ---------------------------------------------------------------------------
-- assistant_threads — one conversation (data-model.md §Assistant).
--
-- `title` is nullable because a thread exists before anybody has said anything
-- worth naming it after; the chat route stamps it from the first user message.
--
-- `updated_at` is the addition to the spec'd column list and it earns its keep:
-- a thread switcher sorted by creation date puts the conversation you were
-- just having wherever it happened to start, which is never what you want. It
-- is maintained by a trigger on assistant_messages (below), so it means "when
-- was something last said here" rather than "when did somebody last touch the
-- row".
-- ---------------------------------------------------------------------------

create table public.assistant_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.assistant_threads is
  'One assistant conversation, owned outright by one user. Strictly self-scoped for every verb — there is deliberately no property-membership path in.';

comment on column public.assistant_threads.updated_at is
  'When something was last said in this thread. Maintained by touch_assistant_thread() on message insert, so the thread switcher sorts by activity.';

-- "My threads, most recent first" — the only read pattern the switcher has.
create index assistant_threads_user_updated_at_idx
  on public.assistant_threads (user_id, updated_at desc);

-- ---------------------------------------------------------------------------
-- assistant_messages — the transcript (data-model.md §Assistant).
--
-- `parts` is an AI SDK UIMessage part array, stored whole: text, tool calls,
-- tool results, and the approval outcomes that say a write was proposed and
-- then approved or denied. Keeping the parts verbatim is what makes a
-- rehydrated thread show the same approval cards it showed live, including the
-- denied ones — a denial that vanished on reload would be a denial nobody
-- could audit.
--
-- `id` is supplied by the app, not defaulted: both ends of the chat generate
-- UUID message ids (crypto.randomUUID in the route's generateMessageId and in
-- the client's useChat), so persistence is an idempotent upsert on the primary
-- key. A stream that is retried, resumed or double-delivered writes the same
-- rows twice rather than duplicating the conversation.
--
-- `ordinal` is the message's index in the thread. created_at cannot order the
-- transcript: a whole turn is persisted in one statement and would share a
-- timestamp to the microsecond.
-- ---------------------------------------------------------------------------

create table public.assistant_messages (
  id uuid primary key,
  thread_id uuid not null references public.assistant_threads (id) on delete cascade,
  ordinal integer not null,
  -- Free text with a check rather than an enum: these are the three UIMessage
  -- roles the SDK emits, and widening a check is cheaper than an enum value
  -- that can never be removed.
  role text not null check (role in ('system', 'user', 'assistant')),
  parts jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

comment on table public.assistant_messages is
  'Assistant transcript, one row per UIMessage. `parts` is the SDK part array verbatim, including tool calls and approval outcomes. Visibility is inherited from the thread and from nowhere else.';

comment on column public.assistant_messages.parts is
  'AI SDK UIMessage parts (text / tool-* / approval). Stored whole so a rehydrated thread renders exactly what happened, approvals and denials included.';

-- Reading a thread is always "in order, all of it".
create index assistant_messages_thread_ordinal_idx
  on public.assistant_messages (thread_id, ordinal);

-- ---------------------------------------------------------------------------
-- private.owns_assistant_thread — the one predicate behind message visibility.
--
-- SECURITY DEFINER for the usual reason (0002/0007): a policy that queries
-- another RLS-protected table inside its USING clause is evaluating policies
-- inside policies, and the definer function makes the check a single indexed
-- lookup with no policy recursion to reason about. STABLE + empty search_path,
-- like every other helper in `private`.
-- ---------------------------------------------------------------------------

create or replace function private.owns_assistant_thread(p_thread_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.assistant_threads t
    where t.id = p_thread_id
      and t.user_id = (select auth.uid())
  );
$$;

comment on function private.owns_assistant_thread(uuid) is
  'True when the caller owns this assistant thread — the single predicate behind assistant_messages visibility.';

revoke all on function private.owns_assistant_thread(uuid) from public;
grant execute on function private.owns_assistant_thread(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- touch_assistant_thread — keep updated_at honest.
--
-- No auth.uid() guard and no exemption needed: this fires on insert into a
-- table the caller already had to be allowed to write, and it only ever moves
-- a timestamp forward on the thread that message belongs to.
-- ---------------------------------------------------------------------------

create or replace function public.touch_assistant_thread()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.assistant_threads
  set updated_at = now()
  where id = new.thread_id;
  return new;
end;
$$;

drop trigger if exists assistant_messages_touch_thread on public.assistant_messages;
create trigger assistant_messages_touch_thread
  after insert on public.assistant_messages
  for each row execute function public.touch_assistant_thread();

-- ---------------------------------------------------------------------------
-- Column protection: a thread belongs to whoever it belonged to.
--
-- The UPDATE policy below is there so a user can rename their own thread. This
-- narrows it to `title` (and the timestamp the trigger moves), so an UPDATE
-- cannot be used to hand a conversation — and everything said in it — to
-- somebody else's account. Callers with no end-user identity (service role:
-- the demo seeder) are exempt, as in 0005/0006/0007/0008.
-- ---------------------------------------------------------------------------

create or replace function public.guard_assistant_thread_update()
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
    or new.created_at is distinct from old.created_at
  then
    raise exception
      'an assistant thread cannot change hands: only its title may be edited'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists assistant_threads_guard_update on public.assistant_threads;
create trigger assistant_threads_guard_update
  before update on public.assistant_threads
  for each row execute function public.guard_assistant_thread_update();

-- ---------------------------------------------------------------------------
-- RLS: assistant_threads — strictly the caller's own, every verb.
-- ---------------------------------------------------------------------------

alter table public.assistant_threads enable row level security;

-- Rule: you read your own conversations, and nobody else's.
create policy "assistant_threads_select_self"
  on public.assistant_threads
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Rule: you may only ever start a conversation under your own name.
create policy "assistant_threads_insert_self"
  on public.assistant_threads
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

-- Rule: you may rename your own thread (narrowed to title by the guard above).
create policy "assistant_threads_update_self"
  on public.assistant_threads
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Rule: you may delete your own thread; the transcript cascades with it.
create policy "assistant_threads_delete_self"
  on public.assistant_threads
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- RLS: assistant_messages — visibility is the thread's, and only the thread's.
--
-- UPDATE is granted (unlike `messages` in 0007, where a sent message is a
-- record) because the chat route persists a turn as an idempotent upsert on
-- the message id: a re-delivered stream must be allowed to rewrite the row it
-- already wrote. The thread check runs on both sides of the update, so a
-- message cannot be moved into somebody else's conversation.
-- ---------------------------------------------------------------------------

alter table public.assistant_messages enable row level security;

create policy "assistant_messages_select_own_thread"
  on public.assistant_messages
  for select
  to authenticated
  using (private.owns_assistant_thread(thread_id));

create policy "assistant_messages_insert_own_thread"
  on public.assistant_messages
  for insert
  to authenticated
  with check (private.owns_assistant_thread(thread_id));

create policy "assistant_messages_update_own_thread"
  on public.assistant_messages
  for update
  to authenticated
  using (private.owns_assistant_thread(thread_id))
  with check (private.owns_assistant_thread(thread_id));

create policy "assistant_messages_delete_own_thread"
  on public.assistant_messages
  for delete
  to authenticated
  using (private.owns_assistant_thread(thread_id));

-- ---------------------------------------------------------------------------
-- Grants — explicit, mirroring 0001/0004/0005/0006/0007/0008. anon gets
-- nothing: there is no unauthenticated assistant.
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.assistant_threads to authenticated;
grant select, insert, update, delete on public.assistant_messages to authenticated;

grant all on public.assistant_threads to service_role;
grant all on public.assistant_messages to service_role;
