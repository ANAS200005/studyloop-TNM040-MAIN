-- Run AFTER setup_cloud_storage.sql, setup_rag_queue.sql and both RAG migrations.
-- Additive deployment step. No existing user's records or objects are deleted here.
begin;
create table if not exists public.studyloop_deletion_requests (
  auth_owner uuid primary key,
  legacy_owner uuid not null,
  legacy_cleanup_done boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.studyloop_deletion_requests add column if not exists legacy_cleanup_done boolean not null default false;
alter table public.studyloop_deletion_requests enable row level security;
revoke all on public.studyloop_deletion_requests from public,anon,authenticated;
grant all on public.studyloop_deletion_requests to service_role;
create table if not exists public.studyloop_worker_heartbeats (
  worker_id uuid primary key,
  updated_at timestamptz not null default now()
);
alter table public.studyloop_worker_heartbeats enable row level security;
revoke all on public.studyloop_worker_heartbeats from public,anon,authenticated;
grant all on public.studyloop_worker_heartbeats to service_role;

create or replace function studyloop_private.account_active(p_owner uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users where id=p_owner) and not exists(select 1 from public.studyloop_deletion_requests where auth_owner=p_owner);
$$;
revoke all on function studyloop_private.account_active(uuid) from public,anon;
grant execute on function studyloop_private.account_active(uuid) to authenticated,service_role;
drop policy if exists studyloop_account_not_deleting on public.studyloop_records;
create policy studyloop_account_not_deleting on public.studyloop_records as restrictive for all to authenticated
 using(studyloop_private.account_active((select auth.uid()))) with check(studyloop_private.account_active((select auth.uid())));
drop policy if exists studyloop_storage_not_deleting on storage.objects;
create policy studyloop_storage_not_deleting on storage.objects as restrictive for all to authenticated
 using(bucket_id not in ('studyloop-documents','studyloop-avatars') or studyloop_private.account_active((select auth.uid())))
 with check(bucket_id not in ('studyloop-documents','studyloop-avatars') or studyloop_private.account_active((select auth.uid())));
create or replace function studyloop_private.guard_account_write()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not studyloop_private.account_active(new.owner_id) then raise exception 'Account deletion in progress' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function studyloop_private.guard_account_write() from public,anon,authenticated;
drop trigger if exists studyloop_guard_account_write on public.studyloop_records;
create trigger studyloop_guard_account_write before insert or update on public.studyloop_records for each row execute function studyloop_private.guard_account_write();

-- Serialize enqueue/commit/delete for an owner. Model calls run OUTSIDE these transactions.
create or replace function studyloop_private.enqueue_index(p_owner_id uuid,p_source_id text,p_job_id uuid,p_payload_hash text,p_payload jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare v_job public.rag_index_jobs%rowtype; v_auth uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_owner_id::text,731));
 if exists(select 1 from public.studyloop_deletion_requests where legacy_owner=p_owner_id or auth_owner=p_owner_id) then raise exception 'Account deletion in progress'; end if;
 if p_payload ? 'authOwner' then
  v_auth := (p_payload->>'authOwner')::uuid;
  if not exists(select 1 from public.studyloop_records where owner_id=v_auth and kind='documents' and id=p_source_id and not deleted and payload->>'path'=p_payload->>'storedPath') then raise exception 'Document is deleted or changed'; end if;
 end if;
 select * into v_job from public.rag_index_jobs where owner_id=p_owner_id and source_id=p_source_id for update;
 if found and v_job.payload_hash=p_payload_hash and v_job.status in ('queued','processing','ready') then return v_job.status; end if;
 -- Superseded messages contain only job IDs; remove them before replacing the current version.
 delete from pgmq.q_studyloop_rag_index where message->>'job_id'=v_job.job_id::text;
 insert into public.rag_index_jobs(owner_id,source_id,job_id,payload_hash,payload,status,error,updated_at)
 values(p_owner_id,p_source_id,p_job_id,p_payload_hash,p_payload,'queued',null,now())
 on conflict(owner_id,source_id) do update set job_id=excluded.job_id,payload_hash=excluded.payload_hash,payload=excluded.payload,status='queued',error=null,updated_at=now();
 perform pgmq.send('studyloop_rag_index',jsonb_build_object('job_id',p_job_id));
 return 'queued';
end $$;
revoke all on function studyloop_private.enqueue_index(uuid,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function studyloop_private.enqueue_index(uuid,text,uuid,text,jsonb) to service_role;
create or replace function public.enqueue_studyloop_rag_index(p_owner_id uuid,p_source_id text,p_job_id uuid,p_payload_hash text,p_payload jsonb)
returns text language sql security invoker set search_path='' as $$ select studyloop_private.enqueue_index(p_owner_id,p_source_id,p_job_id,p_payload_hash,p_payload); $$;
grant usage on schema pgmq to service_role;
grant select,delete on pgmq.q_studyloop_rag_index to service_role;
revoke all on function public.enqueue_studyloop_rag_index(uuid,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.enqueue_studyloop_rag_index(uuid,text,uuid,text,jsonb) to service_role;

create or replace function public.commit_studyloop_rag_document(
 p_owner_id uuid,p_source_id text,p_course_id text,p_title text,p_file_name text,p_page_count integer,
 p_content_hash text,p_embedding_model text,p_chunking_version text,p_embeddings jsonb,p_chunks jsonb,p_job_id uuid
) returns uuid language plpgsql security invoker set search_path='' as $$
declare v_job public.rag_index_jobs%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_owner_id::text,731));
 select * into v_job from public.rag_index_jobs where owner_id=p_owner_id and source_id=p_source_id and job_id=p_job_id and status='processing' for update;
 if not found then raise exception 'Stale or cancelled document job' using errcode='40001'; end if;
 if exists(select 1 from public.studyloop_deletion_requests where legacy_owner=p_owner_id or auth_owner=p_owner_id) then raise exception 'Account deletion in progress'; end if;
 if v_job.payload ? 'authOwner' and not exists(select 1 from public.studyloop_records where owner_id=(v_job.payload->>'authOwner')::uuid and kind='documents' and id=p_source_id and not deleted and payload->>'path'=v_job.payload->>'storedPath') then raise exception 'Document is deleted or changed'; end if;
 return public.replace_studyloop_rag_document(p_owner_id,p_source_id,p_course_id,p_title,p_file_name,p_page_count,p_content_hash,p_embedding_model,p_chunking_version,p_embeddings,p_chunks);
end $$;
revoke all on function public.commit_studyloop_rag_document(uuid,text,text,text,text,integer,text,text,text,jsonb,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.commit_studyloop_rag_document(uuid,text,text,text,text,integer,text,text,text,jsonb,jsonb,uuid) to service_role;

create or replace function public.delete_studyloop_document(p_owner uuid,p_auth_owner uuid,p_source text)
returns void language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text,731));
 if p_auth_owner is not null and p_auth_owner<>p_owner then perform pg_advisory_xact_lock(hashtextextended(p_auth_owner::text,731)); end if;
 delete from pgmq.q_studyloop_rag_index q using public.rag_index_jobs j where j.owner_id=p_owner and j.source_id=p_source and q.message->>'job_id'=j.job_id::text;
 delete from public.rag_index_jobs where owner_id=p_owner and source_id=p_source;
 perform public.delete_studyloop_rag_document(p_owner,p_source);
 if p_auth_owner is not null then
  delete from public.studyloop_records where owner_id=p_auth_owner and kind='visualCache' and (split_part(id,'/',1)=p_source or id='index:' || p_source);
  update public.studyloop_records set deleted=true,payload=case when kind='documents' then payload else '{}'::jsonb end,revision=revision+1,last_operation=gen_random_uuid(),updated_at=now()
   where owner_id=p_auth_owner and kind in ('documents','lectures') and id=p_source and not deleted;
 end if;
end $$;
revoke all on function public.delete_studyloop_document(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.delete_studyloop_document(uuid,uuid,text) to service_role;

create or replace function public.begin_studyloop_account_deletion(p_auth_owner uuid,p_legacy_owner uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(p_legacy_owner::text,731));
 -- Also serialize against direct client sync (which locks the Auth UUID).
 if p_auth_owner<>p_legacy_owner then perform pg_advisory_xact_lock(hashtextextended(p_auth_owner::text,731)); end if;
 insert into public.studyloop_deletion_requests(auth_owner,legacy_owner) values(p_auth_owner,p_legacy_owner) on conflict(auth_owner) do nothing;
 delete from pgmq.q_studyloop_rag_index q using public.rag_index_jobs j where j.owner_id in(p_auth_owner,p_legacy_owner) and q.message->>'job_id'=j.job_id::text;
 delete from public.rag_index_jobs where owner_id in(p_auth_owner,p_legacy_owner);
 delete from public.rag_documents where owner_id in(p_auth_owner,p_legacy_owner);
 delete from public.rag_embedding_cache where owner_id in(p_auth_owner,p_legacy_owner);
 delete from public.rag_query_events where owner_id in(p_auth_owner,p_legacy_owner);
 delete from studyloop_private.queue_owners where owner_id in(p_auth_owner,p_legacy_owner);
end $$;
revoke all on function public.begin_studyloop_account_deletion(uuid,uuid) from public,anon,authenticated;
grant execute on function public.begin_studyloop_account_deletion(uuid,uuid) to service_role;

create table if not exists studyloop_private.queue_owners(owner_id uuid primary key,last_claimed timestamptz not null);
revoke all on studyloop_private.queue_owners from public,anon,authenticated;
grant select,delete on studyloop_private.queue_owners to service_role;
-- PGMQ remains the durable queue. Serialize the short claim transaction, not PDF processing.
-- One in-flight document per owner; least recently served owners are preferred.
create or replace function public.claim_studyloop_rag_index()
returns table(msg_id bigint,read_ct bigint,job_id uuid,owner_id uuid,payload jsonb)
language plpgsql security definer set search_path='' as $$
declare v_msg bigint; v_job public.rag_index_jobs%rowtype; v_reads bigint;
begin
 perform pg_advisory_xact_lock(731900);
 delete from pgmq.q_studyloop_rag_index q where not exists(select 1 from public.rag_index_jobs j where q.message->>'job_id'=j.job_id::text and j.status in ('queued','processing'));
 select q.msg_id into v_msg from pgmq.q_studyloop_rag_index q
 join public.rag_index_jobs j on q.message->>'job_id'=j.job_id::text
 left join studyloop_private.queue_owners o on o.owner_id=j.owner_id
 where q.vt<=clock_timestamp() and j.status in ('queued','processing')
 and not exists(select 1 from public.rag_index_jobs busy join pgmq.q_studyloop_rag_index bq on bq.message->>'job_id'=busy.job_id::text where busy.owner_id=j.owner_id and busy.status='processing' and bq.vt>clock_timestamp())
 order by o.last_claimed nulls first,q.msg_id limit 1 for update of q skip locked;
 if v_msg is null then return; end if;
 -- PGMQ read counters and visibility lease are updated atomically under the row lock.
 update pgmq.q_studyloop_rag_index q set read_ct=q.read_ct+1,vt=clock_timestamp()+interval '900 seconds' where q.msg_id=v_msg returning q.read_ct into v_reads;
 select j.* into v_job from public.rag_index_jobs j join pgmq.q_studyloop_rag_index q on q.message->>'job_id'=j.job_id::text where q.msg_id=v_msg;
 update public.rag_index_jobs j set status='processing',updated_at=now() where j.job_id=v_job.job_id;
 insert into studyloop_private.queue_owners values(v_job.owner_id,now()) on conflict on constraint queue_owners_pkey do update set last_claimed=excluded.last_claimed;
 return query select v_msg,v_reads,v_job.job_id,v_job.owner_id,v_job.payload;
end $$;
revoke all on function public.claim_studyloop_rag_index() from public,anon,authenticated;
grant execute on function public.claim_studyloop_rag_index() to service_role;

create or replace function public.reserve_studyloop_ai_budget(p_owner uuid,p_units integer,p_max integer)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_hits integer; v_start timestamptz:=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
begin
 if p_owner is null or p_units is null or p_max is null or p_units<1 or p_max<1 then raise exception 'Invalid budget'; end if;
 if p_units>p_max then return false; end if;
 insert into studyloop_private.usage_windows(owner_id,category,window_start,hits) values(p_owner,'ai-budget',v_start,p_units)
 on conflict(owner_id,category) do update set window_start=excluded.window_start,
 hits=case when usage_windows.window_start=excluded.window_start then usage_windows.hits+excluded.hits else excluded.hits end
 where usage_windows.window_start<>excluded.window_start or usage_windows.hits<=p_max-p_units
 returning hits into v_hits;
 return coalesce(v_hits<=p_max,false);
end $$;
revoke all on function public.reserve_studyloop_ai_budget(uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.reserve_studyloop_ai_budget(uuid,integer,integer) to service_role;
create table if not exists public.studyloop_ai_leases (
 owner_id uuid not null references auth.users(id) on delete cascade,lease_id uuid primary key,expires_at timestamptz not null
);
create index if not exists studyloop_ai_leases_expiry on public.studyloop_ai_leases(expires_at);
alter table public.studyloop_ai_leases enable row level security;
revoke all on public.studyloop_ai_leases from public,anon,authenticated;
grant all on public.studyloop_ai_leases to service_role;
create or replace function public.acquire_studyloop_ai_slot(p_owner uuid,p_lease uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(731901);
 delete from public.studyloop_ai_leases where expires_at<now();
 if (select count(*) from public.studyloop_ai_leases where owner_id=p_owner)>=2 or (select count(*) from public.studyloop_ai_leases)>=64 then return false; end if;
 if not studyloop_private.account_active(p_owner) then return false; end if;
 insert into public.studyloop_ai_leases values(p_owner,p_lease,now()+interval '210 seconds');
 return true;
end $$;
revoke all on function public.acquire_studyloop_ai_slot(uuid,uuid) from public,anon,authenticated;
grant execute on function public.acquire_studyloop_ai_slot(uuid,uuid) to service_role;
-- Server-generated visual readings cannot be forged through the client sync RPC.
create or replace function studyloop_private.guard_visual_write()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='visualCache' then
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text,731));
  if (select auth.jwt()->>'role')='authenticated' then raise exception 'Visual readings are server-owned' using errcode='42501'; end if;
  if not exists(select 1 from public.studyloop_records d where d.owner_id=new.owner_id and d.kind='documents' and not d.deleted and d.id=case when new.id like 'index:%' then substring(new.id from 7) else split_part(new.id,'/',1) end) then raise exception 'Document deleted'; end if;
 end if;
 return new;
end $$;
revoke all on function studyloop_private.guard_visual_write() from public,anon,authenticated;
drop trigger if exists studyloop_guard_visual_write on public.studyloop_records;
create trigger studyloop_guard_visual_write before insert or update on public.studyloop_records for each row execute function studyloop_private.guard_visual_write();
create index if not exists studyloop_messages_notebook_page on public.studyloop_records
 (owner_id,(payload->>'notebookId'),(case when jsonb_typeof(payload->'position')='number' then (payload->>'position')::numeric else 0 end),id)
 where kind='messages' and not deleted;
create or replace function public.read_studyloop_messages(p_notebook text,p_before numeric default null,p_before_id text default null,p_limit integer default 50)
returns setof public.studyloop_records language sql stable security invoker set search_path='' as $$
 select r.* from public.studyloop_records r where r.owner_id=(select auth.uid()) and r.kind='messages' and not r.deleted and r.payload->>'notebookId'=p_notebook
 and (p_before is null or ((case when jsonb_typeof(r.payload->'position')='number' then (r.payload->>'position')::numeric else 0 end),r.id)<(p_before,p_before_id))
 order by (case when jsonb_typeof(r.payload->'position')='number' then (r.payload->>'position')::numeric else 0 end) desc,r.id desc limit least(greatest(p_limit,1),100);
$$;
revoke all on function public.read_studyloop_messages(text,numeric,text,integer) from public,anon;
grant execute on function public.read_studyloop_messages(text,numeric,text,integer) to authenticated;
create or replace function studyloop_private.delete_notebook_messages()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='notebooks' and new.deleted and not old.deleted then
  update public.studyloop_records set deleted=true,payload='{}',revision=revision+1,last_operation=gen_random_uuid(),updated_at=now()
  where owner_id=new.owner_id and kind='messages' and payload->>'notebookId'=new.id and not deleted;
 end if;
 return new;
end $$;
revoke all on function studyloop_private.delete_notebook_messages() from public,anon,authenticated;
drop trigger if exists studyloop_delete_notebook_messages on public.studyloop_records;
create trigger studyloop_delete_notebook_messages after update on public.studyloop_records for each row execute function studyloop_private.delete_notebook_messages();
create or replace function studyloop_private.guard_message_parent()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='messages' and not new.deleted and not exists(select 1 from public.studyloop_records n where n.owner_id=new.owner_id and n.kind='notebooks' and n.id=new.payload->>'notebookId' and not n.deleted) then raise exception 'Notebook deleted or missing' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function studyloop_private.guard_message_parent() from public,anon,authenticated;
drop trigger if exists studyloop_guard_message_parent on public.studyloop_records;
create trigger studyloop_guard_message_parent before insert or update on public.studyloop_records for each row execute function studyloop_private.guard_message_parent();
create or replace function public.studyloop_hardening_version() returns text language sql immutable security invoker set search_path='' as $$ select 'hardening-v1'::text $$;
revoke all on function public.studyloop_hardening_version() from public,anon,authenticated;
grant execute on function public.studyloop_hardening_version() to service_role;
notify pgrst,'reload schema';
commit;
