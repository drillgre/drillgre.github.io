-- Admin-only aggregate counts for the Admin Centre.
-- Avoids direct SELECT on protected tables such as questions.
begin;

create or replace function public.admin_platform_overview()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_result jsonb;
begin
  if v_user_id is null or not exists (
    select 1 from public.profiles p
    where p.id = v_user_id and p.role = 'admin'
  ) then
    raise exception 'Administrator access required.';
  end if;

  select jsonb_build_object(
    'learners', (select count(*) from public.profiles where role = 'learner'),
    'lessons', (select count(*) from public.lessons),
    'questions', (select count(*) from public.questions),
    'vocabulary', (select count(*) from public.vocab_words)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_platform_overview() from public, anon;
grant execute on function public.admin_platform_overview() to authenticated;

notify pgrst, 'reload schema';
commit;
