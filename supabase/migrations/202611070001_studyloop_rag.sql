-- StudyLoop RAG v1. Apply this migration in the Supabase SQL editor or with
-- the Supabase CLI. RAG access is intentionally server-only: the API validates
-- the existing StudyLoop session and filters every query by owner_id.

create extension if not exists vector with schema extensions;
grant usage on schema extensions to service_role;

create table if not exists public.rag_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  source_id text not null,
  course_id text not null,
  title text not null,
  file_name text not null,
  page_count integer not null check (page_count between 1 and 400),
  content_hash text not null,
  embedding_model text not null,
  chunking_version text not null,
  status text not null default 'ready' check (status in ('ready')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, source_id),
  unique (id, owner_id)
);

create table if not exists public.rag_embedding_cache (
  owner_id uuid not null,
  content_hash text not null,
  embedding_model text not null,
  embedding extensions.vector(768) not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, content_hash, embedding_model)
);

create table if not exists public.rag_chunks (
  id uuid primary key,
  owner_id uuid not null,
  document_id uuid not null,
  page_number integer not null check (page_number > 0),
  chunk_index integer not null check (chunk_index >= 0),
  content text not null check (char_length(content) between 1 and 5000),
  content_hash text not null,
  embedding_model text not null,
  created_at timestamptz not null default now(),
  foreign key (document_id, owner_id)
    references public.rag_documents (id, owner_id) on delete cascade,
  foreign key (owner_id, content_hash, embedding_model)
    references public.rag_embedding_cache (owner_id, content_hash, embedding_model),
  unique (document_id, page_number, chunk_index)
);

create index if not exists rag_embedding_cache_embedding_idx
  on public.rag_embedding_cache using hnsw (embedding extensions.vector_cosine_ops);
create index if not exists rag_chunks_document_page_idx
  on public.rag_chunks (owner_id, document_id, page_number, chunk_index);

create table if not exists public.rag_query_events (
  id bigint generated always as identity primary key,
  owner_id uuid not null,
  embedding_model text not null,
  generation_provider text not null,
  generation_model text not null,
  retrieved_count integer not null check (retrieved_count >= 0),
  cited_count integer not null check (cited_count >= 0),
  input_tokens integer,
  output_tokens integer,
  latency_ms integer not null check (latency_ms >= 0),
  abstained boolean not null,
  created_at timestamptz not null default now()
);

alter table public.rag_documents enable row level security;
alter table public.rag_embedding_cache enable row level security;
alter table public.rag_chunks enable row level security;
alter table public.rag_query_events enable row level security;
alter table public.rag_documents force row level security;
alter table public.rag_embedding_cache force row level security;
alter table public.rag_chunks force row level security;
alter table public.rag_query_events force row level security;

revoke all on public.rag_documents, public.rag_embedding_cache,
  public.rag_chunks, public.rag_query_events from anon, authenticated;
grant select, insert, update, delete on public.rag_documents,
  public.rag_embedding_cache, public.rag_chunks, public.rag_query_events to service_role;
grant usage, select on sequence public.rag_query_events_id_seq to service_role;

create or replace function public.replace_studyloop_rag_document(
  p_owner_id uuid,
  p_source_id text,
  p_course_id text,
  p_title text,
  p_file_name text,
  p_page_count integer,
  p_content_hash text,
  p_embedding_model text,
  p_chunking_version text,
  p_embeddings jsonb,
  p_chunks jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  document_uuid uuid;
  inserted_count integer;
begin
  if jsonb_typeof(p_embeddings) <> 'array' or jsonb_array_length(p_embeddings) > 100 then
    raise exception 'invalid_embedding_batch';
  end if;
  if jsonb_typeof(p_chunks) <> 'array' or jsonb_array_length(p_chunks) > 100 then
    raise exception 'invalid_chunk_batch';
  end if;

  insert into public.rag_embedding_cache (owner_id, content_hash, embedding_model, embedding)
  select p_owner_id, item.content_hash, p_embedding_model, item.embedding::extensions.vector
  from jsonb_to_recordset(p_embeddings) as item(content_hash text, embedding text)
  on conflict (owner_id, content_hash, embedding_model) do nothing;

  insert into public.rag_documents (
    owner_id, source_id, course_id, title, file_name, page_count,
    content_hash, embedding_model, chunking_version, status, updated_at
  ) values (
    p_owner_id, p_source_id, p_course_id, p_title, p_file_name, p_page_count,
    p_content_hash, p_embedding_model, p_chunking_version, 'ready', now()
  )
  on conflict (owner_id, source_id) do update set
    course_id = excluded.course_id,
    title = excluded.title,
    file_name = excluded.file_name,
    page_count = excluded.page_count,
    content_hash = excluded.content_hash,
    embedding_model = excluded.embedding_model,
    chunking_version = excluded.chunking_version,
    status = 'ready',
    updated_at = now()
  returning id into document_uuid;

  delete from public.rag_chunks
  where owner_id = p_owner_id and document_id = document_uuid;

  insert into public.rag_chunks (
    id, owner_id, document_id, page_number, chunk_index, content,
    content_hash, embedding_model
  )
  select item.id, p_owner_id, document_uuid, item.page_number, item.chunk_index,
    item.content, item.content_hash, p_embedding_model
  from jsonb_to_recordset(p_chunks) as item(
    id uuid, page_number integer, chunk_index integer, content text, content_hash text
  )
  join public.rag_embedding_cache cache
    on cache.owner_id = p_owner_id
   and cache.content_hash = item.content_hash
   and cache.embedding_model = p_embedding_model;

  get diagnostics inserted_count = row_count;
  if inserted_count <> jsonb_array_length(p_chunks) then
    raise exception 'missing_chunk_embedding';
  end if;

  delete from public.rag_embedding_cache cache
  where cache.owner_id = p_owner_id
    and not exists (
      select 1 from public.rag_chunks chunk
      where chunk.owner_id = cache.owner_id
        and chunk.content_hash = cache.content_hash
        and chunk.embedding_model = cache.embedding_model
    );

  return document_uuid;
end;
$$;

create or replace function public.match_studyloop_rag_chunks(
  p_owner_id uuid,
  p_source_ids text[],
  p_query_embedding extensions.vector(768),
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
set search_path = public, extensions
as $$
  select chunk.id, document.source_id, document.title, document.file_name,
    chunk.page_number, chunk.content,
    (1 - (cache.embedding <=> p_query_embedding))::real as similarity
  from public.rag_chunks chunk
  join public.rag_documents document
    on document.id = chunk.document_id and document.owner_id = chunk.owner_id
  join public.rag_embedding_cache cache
    on cache.owner_id = chunk.owner_id
   and cache.content_hash = chunk.content_hash
   and cache.embedding_model = chunk.embedding_model
  where chunk.owner_id = p_owner_id
    and document.owner_id = p_owner_id
    and document.status = 'ready'
    and document.source_id = any(p_source_ids)
    and chunk.embedding_model = cache.embedding_model
  order by cache.embedding <=> p_query_embedding
  limit least(greatest(p_match_count, 1), 8);
$$;

create or replace function public.delete_studyloop_rag_document(
  p_owner_id uuid,
  p_source_id text
) returns void
language plpgsql
security invoker
set search_path = public, extensions
as $$
begin
  delete from public.rag_documents
  where owner_id = p_owner_id and source_id = p_source_id;

  delete from public.rag_embedding_cache cache
  where cache.owner_id = p_owner_id
    and not exists (
      select 1 from public.rag_chunks chunk
      where chunk.owner_id = cache.owner_id
        and chunk.content_hash = cache.content_hash
        and chunk.embedding_model = cache.embedding_model
    );
end;
$$;

revoke all on function public.replace_studyloop_rag_document(
  uuid, text, text, text, text, integer, text, text, text, jsonb, jsonb
) from public, anon, authenticated;
revoke all on function public.match_studyloop_rag_chunks(
  uuid, text[], extensions.vector, integer
) from public, anon, authenticated;
revoke all on function public.delete_studyloop_rag_document(uuid, text)
  from public, anon, authenticated;
grant execute on function public.replace_studyloop_rag_document(
  uuid, text, text, text, text, integer, text, text, text, jsonb, jsonb
) to service_role;
grant execute on function public.match_studyloop_rag_chunks(
  uuid, text[], extensions.vector, integer
) to service_role;
grant execute on function public.delete_studyloop_rag_document(uuid, text)
  to service_role;
