-- Per-question aggregate success rates for the DrillGRE Question Bank.
-- Run after question-bank-attempt-tracking-fix.sql.
-- The function exposes only aggregate counts and percentages, never learner-level data.

create or replace function public.get_gre_question_bank_attempt_stats(
  p_question_ids text[]
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_stats jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in to view Question Bank attempt statistics.';
  end if;

  if coalesce(cardinality(p_question_ids),0) > 500 then
    raise exception 'Request no more than 500 question statistics at once.';
  end if;

  select coalesce(
    jsonb_object_agg(
      x.question_id,
      jsonb_build_object(
        'total_attempts',x.total_attempts,
        'success_rate',case
          when x.total_attempts > 0 then round(100.0*x.correct_attempts/x.total_attempts,1)
          else null
        end
      )
    ),
    '{}'::jsonb
  )
  into v_stats
  from (
    select
      requested.question_id,
      count(log.id)::integer as total_attempts,
      count(*) filter(where log.is_correct)::integer as correct_attempts
    from (
      select distinct unnest(coalesce(p_question_ids,'{}'::text[])) as question_id
    ) requested
    join public.questions q
      on q.id::text=requested.question_id
      and q.published=true
      and q.question_usage in ('practice','both')
    left join public.gre_question_bank_attempt_log log
      on log.question_id=q.id
    group by requested.question_id
  ) x;

  return coalesce(v_stats,'{}'::jsonb);
end;
$$;

revoke all on function public.get_gre_question_bank_attempt_stats(text[]) from public, anon;
grant execute on function public.get_gre_question_bank_attempt_stats(text[]) to authenticated;

notify pgrst, 'reload schema';
