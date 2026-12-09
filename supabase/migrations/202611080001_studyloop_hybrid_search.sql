-- Add semantic retrieval beside the existing lexical search.
-- The search is server-only; owner_id and selected source IDs are both enforced here.

-- Exclude the legacy lexical marker vectors from the ANN index. They are not embeddings.
drop index if exists public.rag_embedding_cache_embedding_idx;
create index if not exists rag_embedding_cache_semantic_hnsw_idx
  on public.rag_embedding_cache using hnsw (embedding extensions.vector_cosine_ops)
  where embedding_model <> 'studyloop-lexical-v1';

create or replace function public.match_studyloop_rag_chunks_semantic(
  p_owner_id uuid,
  p_source_ids text[],
  p_query_embedding extensions.vector(768),
  p_embedding_model text,
  p_match_count integer default 6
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
set search_path = pg_catalog, public, extensions
set hnsw.iterative_scan = 'strict_order'
as $$
  select chunk.id, document.source_id, document.title, document.file_name,
    chunk.page_number, chunk.content,
    (1 - (cache.embedding <=> p_query_embedding))::real as similarity
  from public.rag_embedding_cache cache
  join public.rag_chunks chunk
    on chunk.owner_id = cache.owner_id
   and chunk.content_hash = cache.content_hash
   and chunk.embedding_model = cache.embedding_model
  join public.rag_documents document
    on document.id = chunk.document_id
   and document.owner_id = chunk.owner_id
  where cache.owner_id = p_owner_id
    and chunk.owner_id = p_owner_id
    and document.owner_id = p_owner_id
    and document.status = 'ready'
    and document.source_id = any(p_source_ids)
    and cache.embedding_model <> 'studyloop-lexical-v1'
    and cache.embedding_model = p_embedding_model
  order by cache.embedding <=> p_query_embedding
  limit least(greatest(p_match_count, 1), 8);
$$;

revoke all on function public.match_studyloop_rag_chunks_semantic(
  uuid, text[], extensions.vector, text, integer
) from public, anon, authenticated;
grant execute on function public.match_studyloop_rag_chunks_semantic(
  uuid, text[], extensions.vector, text, integer
) to service_role;

notify pgrst, 'reload schema';
