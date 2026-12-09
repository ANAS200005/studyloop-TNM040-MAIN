-- Run once in SQL Editor. Additive: existing RAG tables and account IDs are unchanged.
begin;
create table if not exists public.studyloop_account_links (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  legacy_account_id uuid not null unique,
  created_at timestamptz not null default now()
);
alter table public.studyloop_account_links enable row level security;
revoke all on public.studyloop_account_links from anon, authenticated;
grant all on public.studyloop_account_links to service_role;
create schema if not exists studyloop_private;
revoke all on schema studyloop_private from public, anon;
grant usage on schema studyloop_private to authenticated, service_role;

create table if not exists public.studyloop_records (
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('courses','folders','lectures','documents','reviewEvents','studySessions','scheduleEvents','settings','notebooks','messages','notes','flashcards','quizResults','visualCache')),
  id text not null check (length(id) between 1 and 180),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 750000),
  revision bigint not null default 1 check (revision > 0),
  deleted boolean not null default false,
  last_operation uuid not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, kind, id)
);
create index if not exists studyloop_records_owner_updated on public.studyloop_records(owner_id, updated_at);
create index if not exists studyloop_records_owner_id on public.studyloop_records(owner_id,id);
create index if not exists studyloop_documents_retention on public.studyloop_records(updated_at,owner_id,id) where kind='documents' and deleted;
alter table public.studyloop_records enable row level security;
revoke all on public.studyloop_records from anon, authenticated;
grant select on public.studyloop_records to authenticated;
grant all on public.studyloop_records to service_role;
drop policy if exists studyloop_records_read_own on public.studyloop_records;
create policy studyloop_records_read_own on public.studyloop_records for select to authenticated
using (owner_id = (select auth.uid()));

create table if not exists studyloop_private.sync_windows (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  started_at timestamptz not null,
  operations integer not null default 0
);
revoke all on studyloop_private.sync_windows from public, anon, authenticated;

-- Identity comes only from the verified JWT, never a caller-supplied owner.
create or replace function studyloop_private.apply_changes(p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_change jsonb;
  v_row public.studyloop_records%rowtype;
  v_result jsonb := '[]'::jsonb;
  v_operation uuid;
  v_count integer;
begin
  if v_owner is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 50 then
    raise exception 'Invalid batch' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 731));
  insert into studyloop_private.sync_windows(owner_id, started_at, operations)
    values(v_owner, now(), jsonb_array_length(p_changes))
  on conflict(owner_id) do update set
    operations = case when studyloop_private.sync_windows.started_at < now() - interval '1 minute' then excluded.operations else studyloop_private.sync_windows.operations + excluded.operations end,
    started_at = case when studyloop_private.sync_windows.started_at < now() - interval '1 minute' then now() else studyloop_private.sync_windows.started_at end
  returning operations into v_count;
  if v_count > 1200 then raise exception 'Sync rate limit exceeded' using errcode = 'P0001'; end if;
  for v_change in select value from jsonb_array_elements(p_changes) loop
    if v_change->>'kind' = 'documents' and v_change->'payload'->>'path' is not null then
      if v_change->>'id' !~ '^[a-zA-Z0-9_-]{1,160}$'
        or v_change->'payload'->>'path' !~ ('^' || v_owner::text || '/' || (v_change->>'id') || '/[a-f0-9]{64}[.]pdf$') then
        raise exception 'Document path does not belong to authenticated owner' using errcode='42501';
      end if;
      if not coalesce((v_change->>'deleted')::boolean,false) and not exists(
        select 1 from storage.objects where bucket_id='studyloop-documents' and name=v_change->'payload'->>'path'
      ) then raise exception 'Upload the original file before saving document metadata'; end if;
    end if;
    v_operation := (v_change->>'operation')::uuid;
    select * into v_row from public.studyloop_records r
      where r.owner_id = v_owner and r.kind = v_change->>'kind' and r.id = v_change->>'id' for update;
    if found and v_row.last_operation = v_operation then
      v_result := v_result || jsonb_build_array(to_jsonb(v_row));
      continue;
    end if;
    if coalesce(v_row.revision, 0) <> (v_change->>'expectedRevision')::bigint then
      v_result := v_result || jsonb_build_array(jsonb_build_object('conflict',true,'kind',v_change->>'kind','id',v_change->>'id','current',to_jsonb(v_row)));
      continue;
    end if;
    if v_change->>'expectedRevision' is null or v_change->>'operation' is null then raise exception 'Missing revision or operation'; end if;
    if v_row.owner_id is null then
      select count(*) into v_count from public.studyloop_records where owner_id = v_owner;
      if v_count >= 20000 then raise exception 'Account record quota exceeded'; end if;
    end if;
    insert into public.studyloop_records(owner_id, kind, id, payload, revision, deleted, last_operation)
      values(v_owner, v_change->>'kind', v_change->>'id', coalesce(v_change->'payload','{}'::jsonb), 1,
        coalesce((v_change->>'deleted')::boolean,false), v_operation)
    on conflict(owner_id, kind, id) do update set
      payload = excluded.payload, deleted = excluded.deleted,
      revision = studyloop_records.revision + 1, last_operation = excluded.last_operation, updated_at = now()
    returning * into v_row;
    v_result := v_result || jsonb_build_array(to_jsonb(v_row));
  end loop;
  return v_result;
end $$;
revoke all on function studyloop_private.apply_changes(jsonb) from public, anon;
grant execute on function studyloop_private.apply_changes(jsonb) to authenticated;
create or replace function public.apply_studyloop_changes(p_changes jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select studyloop_private.apply_changes(p_changes);
$$;
revoke all on function public.apply_studyloop_changes(jsonb) from public, anon;
grant execute on function public.apply_studyloop_changes(jsonb) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values('studyloop-documents','studyloop-documents',false,26214400,array['application/pdf'])
on conflict(id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists studyloop_documents_select on storage.objects;
drop policy if exists studyloop_documents_insert on storage.objects;
drop policy if exists studyloop_documents_update on storage.objects;
drop policy if exists studyloop_documents_delete on storage.objects;
create policy studyloop_documents_select on storage.objects for select to authenticated
using (bucket_id = 'studyloop-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy studyloop_documents_insert on storage.objects for insert to authenticated
with check (bucket_id = 'studyloop-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy studyloop_documents_update on storage.objects for update to authenticated
using (bucket_id = 'studyloop-documents' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'studyloop-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy studyloop_documents_delete on storage.objects for delete to authenticated
using (bucket_id = 'studyloop-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create table if not exists studyloop_private.usage_windows (
  owner_id uuid not null references auth.users(id) on delete cascade,
  category text not null,
  window_start timestamptz not null,
  hits integer not null,
  primary key(owner_id,category)
);
revoke all on studyloop_private.usage_windows from public,anon,authenticated;
grant all on studyloop_private.usage_windows to service_role;
create or replace function public.reserve_studyloop_usage(p_owner uuid,p_category text,p_max integer,p_window_seconds integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v_start timestamptz; v_hits integer;
begin
  if p_max < 1 or p_window_seconds < 1 then raise exception 'Invalid quota'; end if;
  v_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into studyloop_private.usage_windows(owner_id,category,window_start,hits) values(p_owner,p_category,v_start,1)
  on conflict(owner_id,category) do update set window_start = excluded.window_start,
    hits = case when usage_windows.window_start = excluded.window_start then usage_windows.hits + 1 else 1 end
  returning hits into v_hits;
  return v_hits <= p_max;
end $$;
revoke all on function public.reserve_studyloop_usage(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.reserve_studyloop_usage(uuid,text,integer,integer) to service_role;

create or replace function studyloop_private.document_capacity()
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid(); v_files bigint; v_bytes bigint;
begin
  if v_owner is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 732));
  select count(*), coalesce(sum(coalesce((metadata->>'size')::bigint,0)),0)
    into v_files,v_bytes from storage.objects where bucket_id='studyloop-documents' and name like v_owner::text || '/%';
  return v_files < 200 and v_bytes < 1073741824 - 26214400;
end $$;
revoke all on function studyloop_private.document_capacity() from public,anon;
grant execute on function studyloop_private.document_capacity() to authenticated;
drop policy if exists studyloop_documents_insert on storage.objects;
create policy studyloop_documents_insert on storage.objects for insert to authenticated
with check (bucket_id='studyloop-documents' and (storage.foldername(name))[1]=(select auth.uid())::text and (select studyloop_private.document_capacity()));

create or replace function studyloop_private.extend_rag_lease(p_msg_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pgmq.set_vt('studyloop_rag_index',p_msg_id,900);
end $$;
revoke all on function studyloop_private.extend_rag_lease(bigint) from public,anon,authenticated;
grant execute on function studyloop_private.extend_rag_lease(bigint) to service_role;
create or replace function public.extend_studyloop_rag_lease(p_msg_id bigint)
returns void language sql security invoker set search_path = '' as $$ select studyloop_private.extend_rag_lease(p_msg_id); $$;
revoke all on function public.extend_studyloop_rag_lease(bigint) from public,anon,authenticated;
grant execute on function public.extend_studyloop_rag_lease(bigint) to service_role;
commit;
