-- Run after setup_production_hardening.sql. Preserves existing usage and limits.
-- Rejected reservations must not consume budget. Admission remains atomic.
begin;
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
commit;
