-- DrillGRE Admin Centre: analytics, assessments, security and learner integrations.
-- Run after admin-centre-foundation.sql, gre-mock-tests.sql,
-- quiz-progress.sql, learner-accounts.sql and vocab-word-progress.sql.

begin;

-- Learners can submit a report without receiving read access to the report queue.
create or replace function public.submit_question_report(
  p_question_id text,
  p_report_type text,
  p_details text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_id bigint;
begin
  if v_user is null then raise exception 'Sign in before reporting a question.'; end if;
  if p_report_type not in ('incorrect_answer','ambiguous','typo','broken_figure','other') then
    raise exception 'Choose a valid report category.';
  end if;
  if not exists (select 1 from public.questions q where q.id::text=p_question_id) then
    raise exception 'Question not found.';
  end if;
  insert into public.question_reports(question_id,learner_id,report_type,details)
  values(p_question_id,v_user,p_report_type,left(nullif(trim(p_details),''),2000))
  returning id into v_id;
  return jsonb_build_object('success',true,'report_id',v_id);
end;
$$;
revoke all on function public.submit_question_report(text,text,text) from public, anon;
grant execute on function public.submit_question_report(text,text,text) to authenticated;

-- Learner-facing published announcements. Admins retain their existing all-row policy.
drop policy if exists "Learners read active platform announcements" on public.platform_announcements;
create policy "Learners read active platform announcements"
on public.platform_announcements for select to authenticated
using (
  status='published'
  and (publish_at is null or publish_at <= now())
  and (expires_at is null or expires_at > now())
  and exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='learner')
);

create or replace function public.get_platform_announcements()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',a.id,'title',a.title,'message',a.message,'created_at',a.created_at
  ) order by coalesce(a.publish_at,a.created_at) desc),'[]'::jsonb)
  from public.platform_announcements a
  join public.profiles p on p.id=auth.uid() and p.role='learner'
  where a.status='published'
    and (a.audience='all' or a.audience='learners')
    and (a.publish_at is null or a.publish_at <= now())
    and (a.expires_at is null or a.expires_at > now());
$$;
revoke all on function public.get_platform_announcements() from public, anon;
grant execute on function public.get_platform_announcements() to authenticated;

-- High-level platform analytics, calculated inside the database.
create or replace function public.admin_platform_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_result jsonb;
begin
  if v_user is null or not exists(select 1 from public.profiles where id=v_user and role='admin') then
    raise exception 'Administrator access required.';
  end if;
  select jsonb_build_object(
    'learners_total',(select count(*) from public.profiles where role='learner'),
    'learners_30d',(select count(*) from auth.users u join public.profiles p on p.id=u.id where p.role='learner' and u.created_at >= now()-interval '30 days'),
    'mock_total',(select count(*) from public.gre_mock_attempts),
    'mock_completed',(select count(*) from public.gre_mock_attempts where status='completed'),
    'mock_incomplete',(select count(*) from public.gre_mock_attempts where status<>'completed'),
    'mock_average_score',(select round(avg(scaled_score),1) from public.gre_mock_attempts where status='completed' and scaled_score is not null),
    'quiz_total',(select count(*) from public.gre_topic_quiz_attempts),
    'quiz_completed',(select count(*) from public.gre_topic_quiz_attempts where status='completed'),
    'question_attempts',(select coalesce(sum(attempts_count),0) from public.gre_question_bank_progress),
    'vocabulary_classifications',(select count(*) from public.vocab_word_progress),
    'weekly_mocks',(select coalesce(jsonb_agg(to_jsonb(x) order by x.week_start),'[]'::jsonb) from (
      select date_trunc('week',created_at)::date as week_start,count(*)::integer as attempts,
        count(*) filter(where status='completed')::integer as completed
      from public.gre_mock_attempts where created_at>=now()-interval '16 weeks'
      group by 1
    ) x),
    'weekly_quizzes',(select coalesce(jsonb_agg(to_jsonb(x) order by x.week_start),'[]'::jsonb) from (
      select date_trunc('week',created_at)::date as week_start,count(*)::integer as attempts,
        count(*) filter(where status='completed')::integer as completed
      from public.gre_topic_quiz_attempts where created_at>=now()-interval '16 weeks'
      group by 1
    ) x)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_platform_analytics() from public, anon;
grant execute on function public.admin_platform_analytics() to authenticated;

-- Recent assessment records contain no answer keys or response payloads.
create or replace function public.admin_assessment_records(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_result jsonb;
begin
  if v_user is null or not exists(select 1 from public.profiles where id=v_user and role='admin') then
    raise exception 'Administrator access required.';
  end if;
  select jsonb_build_object(
    'mocks',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) from (
      select id,learner_id,status,created_at,completed_at,scaled_score,total_correct,route
      from public.gre_mock_attempts order by created_at desc limit greatest(1,least(coalesce(p_limit,100),500))
    ) x),
    'quizzes',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) from (
      select id,learner_id,status,created_at,completed_at,total_correct,question_count,timing_mode
      from public.gre_topic_quiz_attempts order by created_at desc limit greatest(1,least(coalesce(p_limit,100),500))
    ) x)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_assessment_records(integer) from public, anon;
grant execute on function public.admin_assessment_records(integer) to authenticated;

-- Security overview intentionally lists administrator identities and last sign-in only.
-- Role changes remain owner-managed to avoid privilege escalation through the browser.
create or replace function public.admin_security_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_result jsonb;
begin
  if v_user is null or not exists(select 1 from public.profiles where id=v_user and role='admin') then
    raise exception 'Administrator access required.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',u.id,'email',u.email,'name',coalesce(p.name,''),
    'role',p.role,'created_at',u.created_at,'last_sign_in_at',u.last_sign_in_at
  ) order by u.created_at),'[]'::jsonb)
  into v_result
  from auth.users u join public.profiles p on p.id=u.id
  where p.role='admin';
  return v_result;
end;
$$;
revoke all on function public.admin_security_overview() from public, anon;
grant execute on function public.admin_security_overview() to authenticated;

-- Operational indicators. Database size is exact; storage is measured from object metadata.
create or replace function public.admin_system_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, storage, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_result jsonb;
begin
  if v_user is null or not exists(select 1 from public.profiles where id=v_user and role='admin') then
    raise exception 'Administrator access required.';
  end if;
  select jsonb_build_object(
    'database_size_bytes',pg_database_size(current_database()),
    'storage_objects',(select count(*) from storage.objects),
    'storage_buckets',(select count(*) from storage.buckets),
    'question_figure_objects',(select count(*) from storage.objects where bucket_id='question-figures'),
    'open_question_reports',(select count(*) from public.question_reports where status in ('open','reviewing')),
    'content_versions',(select count(*) from public.admin_content_versions),
    'audit_events',(select count(*) from public.admin_activity_log),
    'application_errors',(select count(*) from public.platform_error_events where created_at>=now()-interval '7 days')
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_system_health() from public, anon;
grant execute on function public.admin_system_health() to authenticated;


-- Question quality diagnostics: returns metadata and validation flags, never answer keys.
create or replace function public.admin_question_quality_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_result jsonb;
begin
  if v_user is null or not exists(select 1 from public.profiles where id=v_user and role='admin') then
    raise exception 'Administrator access required.';
  end if;
  with inspected as (
    select q.id::text as question_id,coalesce(q.topic,'') as topic,
      coalesce(q.slug,'') as slug,q.published,
      array_remove(array[
        case when nullif(trim(q.question_text),'') is null then 'missing_prompt' end,
        case when q.options is null or q.options='[]'::jsonb then 'missing_options' end,
        case when q.correct_answer is null then 'missing_answer_key' end,
        case when nullif(trim(q.explanation),'') is null then 'missing_explanation' end,
        case when q.difficulty is null or q.difficulty not between 1 and 5 then 'invalid_difficulty' end,
        case when nullif(trim(q.topic),'') is null then 'missing_topic' end,
        case when nullif(trim(q.slug),'') is null then 'missing_slug' end
      ],null) as issues
    from public.questions q
  ), duplicates as (
    select slug,count(*) as n from public.questions where nullif(trim(slug),'') is not null group by slug having count(*)>1
  )
  select jsonb_build_object(
    'total',(select count(*) from inspected),
    'published',(select count(*) from inspected where published),
    'unpublished',(select count(*) from inspected where not published),
    'with_issues',(select count(*) from inspected where cardinality(issues)>0),
    'duplicate_slugs',(select count(*) from duplicates),
    'items',(select coalesce(jsonb_agg(jsonb_build_object('question_id',i.question_id,'topic',i.topic,'published',i.published,'issues',i.issues) order by cardinality(i.issues) desc,i.topic),'[]'::jsonb) from inspected i where cardinality(i.issues)>0 limit 100)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_question_quality_report() from public, anon;
grant execute on function public.admin_question_quality_report() to authenticated;

-- Question-level first-attempt calibration from learner Question Bank progress.
create or replace function public.admin_question_performance(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_result jsonb;
begin
  if v_user is null or not exists(select 1 from public.profiles where id=v_user and role='admin') then
    raise exception 'Administrator access required.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.attempts desc),'[]'::jsonb) into v_result
  from (
    select p.question_id,q.topic,q.difficulty,count(*)::integer as learners_attempted,
      sum(p.attempts_count)::integer as attempts,
      count(p.first_attempt_correct)::integer as first_attempts_recorded,
      round(100.0*count(*) filter(where p.first_attempt_correct is true)/nullif(count(p.first_attempt_correct),0),1) as first_attempt_accuracy
    from public.gre_question_bank_progress p
    left join public.questions q on q.id::text=p.question_id
    group by p.question_id,q.topic,q.difficulty
    having count(p.first_attempt_correct)>0
    order by sum(p.attempts_count) desc
    limit greatest(1,least(coalesce(p_limit,100),500))
  ) x;
  return v_result;
end;
$$;
revoke all on function public.admin_question_performance(integer) from public, anon;
grant execute on function public.admin_question_performance(integer) to authenticated;

-- Audit administrative changes to reports, announcements, and feature flags.
create or replace function public.admin_audit_platform_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_new jsonb;
  v_old jsonb;
  v_id text;
  v_kind text;
begin
  if tg_op='DELETE' then v_old:=to_jsonb(old);v_new:=null;v_id:=v_old->>'id';v_kind:='delete';
  elsif tg_op='INSERT' then v_new:=to_jsonb(new);v_old:=null;v_id:=coalesce(v_new->>'id',v_new->>'flag_key');v_kind:='create';
  else v_new:=to_jsonb(new);v_old:=to_jsonb(old);v_id:=coalesce(v_new->>'id',v_new->>'flag_key');v_kind:='update'; end if;
  insert into public.admin_activity_log(actor_id,action,entity_type,entity_id,summary,metadata)
  values(auth.uid(),v_kind,tg_table_name,v_id,initcap(v_kind)||' '||tg_table_name||' record',
    jsonb_build_object('before',v_old,'after',v_new));
  if tg_op='DELETE' then return old; else return new; end if;
end;
$$;
revoke all on function public.admin_audit_platform_change() from public, anon, authenticated;
drop trigger if exists admin_audit_question_reports on public.question_reports;
create trigger admin_audit_question_reports after insert or update or delete on public.question_reports for each row execute function public.admin_audit_platform_change();
drop trigger if exists admin_audit_announcements on public.platform_announcements;
create trigger admin_audit_announcements after insert or update or delete on public.platform_announcements for each row execute function public.admin_audit_platform_change();
drop trigger if exists admin_audit_feature_flags on public.platform_feature_flags;
create trigger admin_audit_feature_flags after insert or update or delete on public.platform_feature_flags for each row execute function public.admin_audit_platform_change();


-- Keep the overview RPC in this consolidated migration as well, so the Admin Centre
-- does not depend on a separately applied count-only script.
create or replace function public.admin_platform_overview()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare v_user uuid:=auth.uid(); v_result jsonb;
begin
  if v_user is null or not exists(select 1 from public.profiles where id=v_user and role='admin') then
    raise exception 'Administrator access required.';
  end if;
  select jsonb_build_object(
    'learners',(select count(*) from public.profiles where role='learner'),
    'lessons',(select count(*) from public.lessons),
    'questions',(select count(*) from public.questions),
    'vocabulary',(select count(*) from public.vocab_words)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_platform_overview() from public, anon;
grant execute on function public.admin_platform_overview() to authenticated;

-- Restore is a non-destructive merge. Existing records are updated by primary key;
-- records absent from the backup are never deleted.
create or replace function public.admin_restore_content(p_backup jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_user uuid:=auth.uid();
  v_table text;
  v_arr jsonb;
  v_cols text;
  v_select text;
  v_updates text;
  v_count integer;
  v_result jsonb:='{}'::jsonb;
begin
  if v_user is null or not exists(select 1 from public.profiles where id=v_user and role='admin') then
    raise exception 'Administrator access required.';
  end if;
  if p_backup is null or p_backup->>'application'<>'DrillGRE'
     or p_backup->>'backup_type' not in ('full_content','lessons_and_questions') then
    raise exception 'This is not a supported DrillGRE content backup.';
  end if;
  foreach v_table in array array['modules','question_stimuli','lessons','questions','vocab_words'] loop
    v_arr:=p_backup->v_table;
    if v_arr is null then continue; end if;
    if jsonb_typeof(v_arr)<>'array' then raise exception 'Backup section % must be an array.',v_table; end if;
    if jsonb_array_length(v_arr)=0 then v_result:=v_result||jsonb_build_object(v_table,0);continue;end if;
    if not (v_arr->0 ? 'id') then raise exception 'Backup section % is missing record identifiers.',v_table;end if;
    select
      string_agg(format('%I',a.attname),',' order by a.attnum),
      string_agg(format('src.%I',a.attname),',' order by a.attnum),
      string_agg(format('%I=excluded.%I',a.attname,a.attname),',' order by a.attnum) filter(where a.attname<>'id')
    into v_cols,v_select,v_updates
    from pg_attribute a
    where a.attrelid=format('public.%I',v_table)::regclass
      and a.attnum>0 and not a.attisdropped and a.attgenerated=''
      and a.attname in (select jsonb_object_keys(v_arr->0));
    if v_cols is null then raise exception 'No compatible columns found in backup section %.',v_table;end if;
    if v_updates is null then
      execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I,$1) src on conflict (id) do nothing',v_table,v_cols,v_select,v_table) using v_arr;
    else
      execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I,$1) src on conflict (id) do update set %s',v_table,v_cols,v_select,v_table,v_updates) using v_arr;
    end if;
    get diagnostics v_count=row_count;
    v_result:=v_result||jsonb_build_object(v_table,v_count);
  end loop;
  insert into public.admin_activity_log(actor_id,action,entity_type,summary,metadata)
  values(v_user,'restore_merge','content_backup','Merged a DrillGRE content backup',v_result);
  return jsonb_build_object('success',true,'upserted',v_result,'mode','non_destructive_merge');
end;
$$;
revoke all on function public.admin_restore_content(jsonb) from public, anon;
grant execute on function public.admin_restore_content(jsonb) to authenticated;


-- Privacy-conscious application error monitoring. No request bodies, tokens, or user-entered content are stored.
create table if not exists public.platform_error_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  error_type text not null,
  message text not null,
  page_path text,
  created_at timestamptz not null default now()
);
create index if not exists platform_error_events_created_idx on public.platform_error_events(created_at desc);
alter table public.platform_error_events enable row level security;
revoke all on public.platform_error_events from public, anon, authenticated;
grant select on public.platform_error_events to authenticated;
drop policy if exists "Admins read platform error events" on public.platform_error_events;
create policy "Admins read platform error events" on public.platform_error_events
for select to authenticated
using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));

create or replace function public.report_platform_error(
  p_error_type text,
  p_message text,
  p_page_path text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then return; end if;
  if (select count(*) from public.platform_error_events
      where user_id=v_user and created_at>now()-interval '1 hour')>=20 then return; end if;
  insert into public.platform_error_events(user_id,error_type,message,page_path)
  values(v_user,left(coalesce(nullif(trim(p_error_type),''),'runtime_error'),80),
    left(coalesce(nullif(trim(p_message),''),'Unknown application error'),1200),
    left(coalesce(p_page_path,''),300));
end;
$$;
revoke all on function public.report_platform_error(text,text,text) from public, anon;
grant execute on function public.report_platform_error(text,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
