-- 0010_avatars_private.sql — HomeOS security pass: close the `avatars` bucket (T087)
--
-- 0003_claims_storage.sql created `avatars` public, with a SELECT policy
-- granted `to public`, on the assumption that profile pictures are harmless to
-- serve openly. Two things make that the wrong default now.
--
-- First, nothing reads or writes it. No route, no server action, no component
-- and no seeder touches `avatars` anywhere in the app — so the entire benefit
-- of "public" is currently zero, and the entire cost is a bucket that will
-- happily serve any object anyone manages to place in it, forever, to an
-- unauthenticated URL that cannot be revoked.
--
-- Second, and worse, it is the one exception to the rule the rest of the
-- system is built on: `property-files` is private and every read of it goes
-- through a short-lived signed URL issued server-side (FR-023,
-- lib/db/documents.ts). One public bucket sitting beside it is the sort of
-- inconsistency that gets used by mistake later — an avatar upload today, a
-- "just this once" attachment next month — and by then the public URLs are in
-- somebody's inbox.
--
-- So: flip it private and delete the public read. Writes are untouched — the
-- `<user_id>/` folder policies from 0003 still stand — and the public SELECT
-- is replaced by an authenticated, own-folder one, so an owner can still be
-- issued a signed URL for their own object if avatars are ever wired up.
-- Reads by anyone else become a signed-URL question answered server-side,
-- exactly like every other file in HomeOS.
--
-- Public schema untouched: this migration only edits `storage`, so
-- lib/db/database.types.ts (which models `public` alone) needs no change.

-- ---------------------------------------------------------------------------
-- The bucket
-- ---------------------------------------------------------------------------

-- Idempotent, and a no-op on a database where the bucket was never created.
update storage.buckets
  set public = false
  where id = 'avatars';

-- ---------------------------------------------------------------------------
-- storage.objects policies — avatars
-- ---------------------------------------------------------------------------

-- Gone: `to public using (bucket_id = 'avatars')`. That policy is what made an
-- object readable by anyone who could guess or keep a URL.
drop policy if exists "avatars_select_public" on storage.objects;

-- Rule: you read inside your own <user_id>/ folder, and that is all. Mirrors
-- the insert/update/delete policies 0003 already applies to this bucket.
drop policy if exists "avatars_select_own_folder" on storage.objects;
create policy "avatars_select_own_folder"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
