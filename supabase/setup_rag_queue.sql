-- Run in Supabase SQL Editor after the StudyLoop RAG schema; safe to rerun.
-- The queue and job payload are only reachable through server-only RPCs.

create extension if not exists pgmq;
do $$
begin
  if not exists (select 1 from pgmq.list_queues() where queue_name = 'studyloop_rag_index') then
    perform pgmq.create('studyloop_rag_index');
  end if;
end;
$$;

create table if not exists public.rag_index_jobs (
  owner_id uuid not null,
  source_id text not null,
  job_id uuid not null,
  payload_hash text not null,
  payload jsonb not null,
  status text not null check (status in ('queued', 'processing', 'ready', 'failed')),
  error text,
  updated_at timestamptz not null default now(),
  primary key (owner_id, source_id),
  unique (job_id)
);
alter table public.rag_index_jobs enable row level security;
alter table public.rag_index_jobs force row level security;
revoke all on public.rag_index_jobs from public, anon, authenticated;
grant all on public.rag_index_jobs to service_role;

create or replace function public.enqueue_studyloop_rag_index(
  p_owner_id uuid, p_source_id text, p_job_id uuid, p_payload_hash text, p_payload jsonb
) returns text
language plpgsql security definer
set search_path = pg_catalog, public, pgmq
as $$
declare v_job public.rag_index_jobs%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner_id::text || ':' || p_source_id, 0));
  select * into v_job from public.rag_index_jobs
    where owner_id = p_owner_id and source_id = p_source_id for update;
  if found and v_job.payload_hash = p_payload_hash and v_job.status in ('queued', 'processing', 'ready') then
    return v_job.status;
  end if;
  insert into public.rag_index_jobs(owner_id, source_id, job_id, payload_hash, payload, status, error, updated_at)
    values (p_owner_id, p_source_id, p_job_id, p_payload_hash, p_payload, 'queued', null, now())
    on conflict (owner_id, source_id) do update set
      job_id = excluded.job_id, payload_hash = excluded.payload_hash, payload = excluded.payload,
      status = 'queued', error = null, updated_at = now();
  perform pgmq.send('studyloop_rag_index', jsonb_build_object('job_id', p_job_id));
  return 'queued';
end;
$$;

create or replace function public.get_studyloop_rag_index_status(p_owner_id uuid, p_source_id text)
returns table(status text, error text)
language sql security definer
set search_path = pg_catalog, public
as $$
  select j.status, j.error from public.rag_index_jobs j
  where j.owner_id = p_owner_id and j.source_id = p_source_id;
$$;

create or replace function public.claim_studyloop_rag_index()
returns table(msg_id bigint, read_ct bigint, job_id uuid, owner_id uuid, payload jsonb)
language plpgsql security definer
set search_path = pg_catalog, public, pgmq
as $$
declare v_msg record; v_job public.rag_index_jobs%rowtype;
begin
  select * into v_msg from pgmq.read_with_poll('studyloop_rag_index', 900, 1, 5, 100);
  if not found then return; end if;
  begin
    select j.* into v_job
    from public.rag_index_jobs as j
    where j.job_id = (v_msg.message->>'job_id')::uuid;
  exception when invalid_text_representation then
    perform pgmq.delete('studyloop_rag_index', v_msg.msg_id);
    return;
  end;
  if not found or v_job.status not in ('queued', 'processing') then
    perform pgmq.delete('studyloop_rag_index', v_msg.msg_id);
    return;
  end if;
  update public.rag_index_jobs as j
  set status = 'processing', updated_at = now()
  where j.owner_id = v_job.owner_id
    and j.source_id = v_job.source_id
    and j.job_id = v_job.job_id;
  return query select v_msg.msg_id::bigint, v_msg.read_ct::bigint, v_job.job_id, v_job.owner_id, v_job.payload;
end;
$$;

create or replace function public.finish_studyloop_rag_index(p_msg_id bigint, p_job_id uuid, p_success boolean, p_error text default null, p_retry_seconds integer default 30)
returns void
language plpgsql security definer
set search_path = pg_catalog, public, pgmq
as $$
declare v_job public.rag_index_jobs%rowtype; v_message jsonb;
begin
  select * into v_job from public.rag_index_jobs where job_id = p_job_id for update;
  if p_success then
    if found then update public.rag_index_jobs set status = 'ready', error = null, payload = '{}'::jsonb, updated_at = now()
      where job_id = p_job_id and status = 'processing'; end if;
    perform pgmq.delete('studyloop_rag_index', p_msg_id);
    return;
  end if;
  select message into v_message from pgmq.q_studyloop_rag_index where msg_id = p_msg_id;
  if not found then return; end if;
  if (select read_ct from pgmq.q_studyloop_rag_index where msg_id = p_msg_id) >= 5 then
    update public.rag_index_jobs set status = 'failed', error = left(coalesce(p_error, 'Indexeringen misslyckades.'), 500), payload = '{}'::jsonb, updated_at = now()
      where job_id = p_job_id and status = 'processing';
    perform pgmq.archive('studyloop_rag_index', p_msg_id);
  else
    update public.rag_index_jobs set status = 'queued', error = left(coalesce(p_error, 'Indexeringen försöker igen.'), 500), updated_at = now()
      where job_id = p_job_id and status = 'processing';
    perform pgmq.set_vt('studyloop_rag_index', p_msg_id, greatest(5, least(p_retry_seconds, 300)));
  end if;
end;
$$;

revoke all on function public.enqueue_studyloop_rag_index(uuid, text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.get_studyloop_rag_index_status(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_studyloop_rag_index() from public, anon, authenticated;
revoke all on function public.finish_studyloop_rag_index(bigint, uuid, boolean, text, integer) from public, anon, authenticated;
grant execute on function public.enqueue_studyloop_rag_index(uuid, text, uuid, text, jsonb) to service_role;
grant execute on function public.get_studyloop_rag_index_status(uuid, text) to service_role;
grant execute on function public.claim_studyloop_rag_index() to service_role;
grant execute on function public.finish_studyloop_rag_index(bigint, uuid, boolean, text, integer) to service_role;

-- Temporary Gemini-free retrieval: Postgres searches the stored chunk text.
create index if not exists rag_chunks_content_fts_idx
  on public.rag_chunks using gin (to_tsvector('simple', content));

create or replace function public.match_studyloop_rag_chunks_lexical(
  p_owner_id uuid,
  p_source_ids text[],
  p_query text,
  p_match_count integer default 5
) returns table (
  chunk_id uuid,
  source_id text,
  title text,
  file_name text,
  page_number integer,
  content text,
  similarity real
)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  with query as (
    select websearch_to_tsquery('simple', p_query) as terms
  )
  select chunk.id,
    document.source_id,
    document.title,
    document.file_name,
    chunk.page_number,
    chunk.content,
    ts_rank_cd(to_tsvector('simple', chunk.content), query.terms)::real as similarity
  from public.rag_chunks chunk
  join public.rag_documents document
    on document.id = chunk.document_id and document.owner_id = chunk.owner_id
  cross join query
  where chunk.owner_id = p_owner_id
    and document.owner_id = p_owner_id
    and document.status = 'ready'
    and document.source_id = any(p_source_ids)
    and to_tsvector('simple', chunk.content) @@ query.terms
  order by similarity desc, chunk.page_number asc, chunk.chunk_index asc
  limit least(greatest(p_match_count, 1), 8);
$$;

revoke all on function public.match_studyloop_rag_chunks_lexical(uuid, text[], text, integer)
  from public, anon, authenticated;
grant execute on function public.match_studyloop_rag_chunks_lexical(uuid, text[], text, integer)
  to service_role;

notify pgrst, 'reload schema';
