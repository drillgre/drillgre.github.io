-- Per-question first-attempt success rates for the DrillGRE Question Bank.
-- Run after question-bank-attempt-tracking-fix.sql.
-- Attempt totals include every Question Bank submission.
-- Success rate counts only each learner's first Question Bank submission per question.
-- The function exposes aggregate statistics only, never learner-level data.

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
        'first_attempts',x.first_attempts,
        'first_attempt_success_rate',case
          when x.first_attempts > 0
            then round(100.0*x.first_attempt_correct/x.first_attempts,1)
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
      coalesce(total_stats.total_attempts,0)::integer as total_attempts,
      coalesce(first_stats.first_attempts,0)::integer as first_attempts,
      coalesce(first_stats.first_attempt_correct,0)::integer as first_attempt_correct
    from (
      select distinct unnest(coalesce(p_question_ids,'{}'::text[])) as question_id
    ) requested
    join public.questions q
      on q.id::text=requested.question_id
      and q.published=true
      and q.question_usage in ('practice','both')
    left join lateral (
      select count(*)::integer as total_attempts
      from public.gre_question_bank_attempt_log log
      where log.question_id=q.id
        and log.source='question_bank'
    ) total_stats on true
    left join lateral (
      select
        count(*)::integer as first_attempts,
        count(*) filter(where first_submission.is_correct)::integer as first_attempt_correct
      from (
        select distinct on (log.learner_id)
          log.learner_id,log.is_correct
        from public.gre_question_bank_attempt_log log
        where log.question_id=q.id
          and log.source='question_bank'
          and log.learner_id is not null
        order by log.learner_id,log.attempted_at asc,log.id asc
      ) first_submission
    ) first_stats on true
  ) x;

  return coalesce(v_stats,'{}'::jsonb);
end;
$$;

revoke all on function public.get_gre_question_bank_attempt_stats(text[]) from public, anon;
grant execute on function public.get_gre_question_bank_attempt_stats(text[]) to authenticated;

notify pgrst, 'reload schema';
