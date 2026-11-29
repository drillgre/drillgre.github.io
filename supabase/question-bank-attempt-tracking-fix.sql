-- DrillGRE Question Bank attempt tracking repair and overall success rate.
-- Run AFTER question-bank-diagnostics.sql AND question-bank-bookmarks-superquiz.sql.
-- The browser submits the three-argument grading RPC. This migration ensures
-- that this exact RPC also writes the aggregate attempt log used by question cards.

alter table public.gre_question_bank_progress
  add column if not exists total_time_spent_seconds bigint not null default 0;

-- Backfill historical Question Bank attempts where the learner-level counter
-- and first-attempt result are known, but the aggregate attempt log is missing.
-- Join to questions so orphaned progress rows for deleted questions are skipped
-- rather than violating the attempt log's question_id foreign key.
-- Later historical answers cannot be reconstructed exactly, so their result
-- uses the latest saved result as an approximation.
insert into public.gre_question_bank_attempt_log(
  learner_id,question_id,source,is_correct,attempted_at
)
select
  p.learner_id,
  p.question_id::uuid,
  'question_bank',
  case
    when n.attempt_number=1 then p.first_attempt_correct
    else coalesce(p.last_attempt_correct,p.status='done')
  end,
  p.completed_at
from public.gre_question_bank_progress p
join public.questions q
  on q.id=p.question_id::uuid
cross join lateral generate_series(
  (select count(*)::integer
   from public.gre_question_bank_attempt_log l
   where l.learner_id=p.learner_id
     and l.question_id=p.question_id::uuid
     and l.source='question_bank')+1,
  greatest(
    p.attempts_count,
    (select count(*)::integer
     from public.gre_question_bank_attempt_log l
     where l.learner_id=p.learner_id
       and l.question_id=p.question_id::uuid
       and l.source='question_bank')
  )
) as n(attempt_number)
where p.first_attempt_correct is not null;

-- Replace the browser's three-argument RPC with one that both saves learner
-- progress and logs every submitted answer for the public aggregate count.
create or replace function public.grade_gre_question_bank_item(
  p_question_id text,
  p_response jsonb,
  p_time_spent_seconds integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_grade jsonb;
  v_correct boolean;
  v_difficulty integer;
  v_status text;
  v_attempt_count integer;
  v_total_attempts integer;
  v_time integer := greatest(0,least(coalesce(p_time_spent_seconds,0),86400));
begin
  if v_user_id is null then
    raise exception 'Sign in to practise questions in the Question Bank.';
  end if;

  v_grade := public.grade_gre_quiz_question(p_question_id,p_response);
  if v_grade is null or v_grade ? 'error' then
    return coalesce(v_grade,jsonb_build_object('error','Question could not be graded.'));
  end if;
  if not (v_grade ? 'correct') then
    return jsonb_build_object('error','The grading service did not return a correctness result.');
  end if;

  v_correct := coalesce((v_grade->>'correct')::boolean,false);

  select q.difficulty into v_difficulty
  from public.questions q
  where q.id::text=p_question_id
    and q.published=true
    and q.question_usage in ('practice','both');
  if not found then
    return jsonb_build_object('error','Question is no longer available for practice.');
  end if;

  insert into public.gre_question_bank_attempt_log(
    learner_id,question_id,source,is_correct
  ) values(v_user_id,p_question_id::uuid,'question_bank',v_correct);

  v_status := case when v_correct then 'done' else 'review' end;
  insert into public.gre_question_bank_progress as saved_progress(
    learner_id,question_id,completed_at,status,difficulty,attempts_count,
    first_attempt_correct,last_attempt_correct,total_time_spent_seconds
  )
  values(
    v_user_id,p_question_id,now(),v_status,v_difficulty,1,
    v_correct,v_correct,v_time
  )
  on conflict(learner_id,question_id) do update
  set completed_at=excluded.completed_at,
      status=excluded.status,
      difficulty=coalesce(saved_progress.difficulty,excluded.difficulty),
      attempts_count=saved_progress.attempts_count+1,
      last_attempt_correct=excluded.last_attempt_correct,
      total_time_spent_seconds=saved_progress.total_time_spent_seconds+excluded.total_time_spent_seconds
  returning status,attempts_count into v_status,v_attempt_count;

  select count(*)::integer into v_total_attempts
  from public.gre_question_bank_attempt_log
  where question_id=p_question_id::uuid;

  return v_grade || jsonb_build_object(
    'completed',v_status='done',
    'status',v_status,
    'attempt_count',v_attempt_count,
    'total_attempts',coalesce(v_total_attempts,0),
    'time_spent_seconds',v_time
  );
end;
$$;

-- Report both first-submission success and the average success rate across
-- every recorded Question Bank submission.
create or replace function public.get_gre_question_bank_diagnostics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_total_attempted integer;
  v_total_completed integer;
  v_first_attempts integer;
  v_first_correct integer;
  v_first_rate numeric;
  v_all_attempts integer;
  v_all_correct integer;
  v_average_rate numeric;
  v_total_seconds bigint;
  v_by_difficulty jsonb;
begin
  if v_user_id is null then
    raise exception 'Sign in to view your Question Bank diagnostics.';
  end if;

  select count(*)::integer,
    count(*) filter(where status='done')::integer,
    count(first_attempt_correct)::integer,
    count(*) filter(where first_attempt_correct is true)::integer,
    coalesce(sum(total_time_spent_seconds),0)::bigint
  into v_total_attempted,v_total_completed,v_first_attempts,v_first_correct,v_total_seconds
  from public.gre_question_bank_progress
  where learner_id=v_user_id;

  select count(*)::integer,
    count(*) filter(where is_correct)::integer
  into v_all_attempts,v_all_correct
  from public.gre_question_bank_attempt_log
  where learner_id=v_user_id and source='question_bank';

  v_first_rate := case when coalesce(v_first_attempts,0)>0
    then round(100.0*v_first_correct/v_first_attempts,1) else null end;
  v_average_rate := case when coalesce(v_all_attempts,0)>0
    then round(100.0*v_all_correct/v_all_attempts,1) else null end;

  select coalesce(jsonb_agg(jsonb_build_object(
    'difficulty',x.difficulty,
    'questions_attempted',x.questions_attempted,
    'first_attempts_recorded',x.first_attempts_recorded,
    'first_attempt_correct',x.first_attempt_correct,
    'first_attempt_success_rate',case when x.first_attempts_recorded>0
      then round(100.0*x.first_attempt_correct/x.first_attempts_recorded,1) else null end,
    'total_time_spent_seconds',x.total_time_spent_seconds,
    'average_time_spent_seconds',x.average_time_spent_seconds
  ) order by x.difficulty),'[]'::jsonb)
  into v_by_difficulty
  from (
    select levels.difficulty,
      count(p.question_id)::integer as questions_attempted,
      count(p.first_attempt_correct)::integer as first_attempts_recorded,
      count(*) filter(where p.first_attempt_correct is true)::integer as first_attempt_correct,
      coalesce(sum(p.total_time_spent_seconds),0)::bigint as total_time_spent_seconds,
      coalesce(round(avg(p.total_time_spent_seconds) filter(where p.total_time_spent_seconds>0)),0)::integer as average_time_spent_seconds
    from generate_series(1,5) as levels(difficulty)
    left join public.gre_question_bank_progress p
      on p.learner_id=v_user_id and p.difficulty=levels.difficulty
    group by levels.difficulty
  ) x;

  return jsonb_build_object(
    'total_attempted',coalesce(v_total_attempted,0),
    'total_completed',coalesce(v_total_completed,0),
    'total_first_attempts_recorded',coalesce(v_first_attempts,0),
    'total_first_attempt_correct',coalesce(v_first_correct,0),
    'total_first_attempt_success_rate',v_first_rate,
    'total_all_attempts',coalesce(v_all_attempts,0),
    'total_all_correct',coalesce(v_all_correct,0),
    'average_success_rate',v_average_rate,
    'total_time_spent_seconds',v_total_seconds,
    'average_time_per_attempt_seconds',case when v_total_attempted>0
      then round(v_total_seconds::numeric/v_total_attempted)::integer else 0 end,
    'by_difficulty',v_by_difficulty
  );
end;
$$;

revoke all on function public.grade_gre_question_bank_item(text,jsonb,integer) from public,anon;
revoke all on function public.get_gre_question_bank_diagnostics() from public,anon;
grant execute on function public.grade_gre_question_bank_item(text,jsonb,integer) to authenticated;
grant execute on function public.get_gre_question_bank_diagnostics() to authenticated;

notify pgrst,'reload schema';
