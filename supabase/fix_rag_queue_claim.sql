-- Fix SQLSTATE 42804: pgmq.read_ct is integer, but the worker RPC declares bigint.
-- Run this query in Supabase SQL Editor. Existing files and queued jobs are preserved.
begin;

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
  return query select v_msg.msg_id::bigint, v_msg.read_ct::bigint,
    v_job.job_id, v_job.owner_id, v_job.payload;
end;
$$;

revoke all on function public.claim_studyloop_rag_index() from public, anon, authenticated;
grant execute on function public.claim_studyloop_rag_index() to service_role;

commit;
