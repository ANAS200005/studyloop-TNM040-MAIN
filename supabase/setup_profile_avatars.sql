-- Run once in Supabase Dashboard > SQL Editor.
-- Avatar files are private and shown with short-lived signed URLs; each signed-in user
-- can upload or remove files inside their own auth.uid()-named folder.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'studyloop-avatars',
  'studyloop-avatars',
  false,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "StudyLoop avatar read by owner" on storage.objects;
create policy "StudyLoop avatar read by owner" on storage.objects for select to authenticated
using(bucket_id='studyloop-avatars' and (storage.foldername(name))[1]=(select auth.uid()::text));

drop policy if exists "StudyLoop avatar upload by owner" on storage.objects;
create policy "StudyLoop avatar upload by owner"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'studyloop-avatars'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "StudyLoop avatar removal by owner" on storage.objects;
create policy "StudyLoop avatar removal by owner"
on storage.objects for delete to authenticated
using (
  bucket_id = 'studyloop-avatars'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);
