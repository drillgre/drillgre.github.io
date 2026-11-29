-- DrillGRE admin learner management.
-- One-time platform-owner setup. Admins use the visual Admin workspace after this is installed.
begin;

create table if not exists public.admin_learner_deletion_audit (
  id bigint generated always as identity primary key,
  admin_id uuid not null,
  learner_id uuid not null,
  learner_email text,
  learner_name text,
  deleted_at timestamptz not null default now()
);
alter table public.admin_learner_deletion_audit enable row level security;
revoke all on public.admin_learner_deletion_audit from public, anon, authenticated;

create or replace function public.admin_list_learners(
  p_search text default null,
  p_limit integer default 1000
)
returns table (
  learner_id uuid,
  email text,
  full_name text,
  country text,
  education text,
  age_range text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  mock_attempts bigint,
  topic_quizzes bigint,
  question_bank_completed bigint,
  vocabulary_classified bigint,
  last_activity_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  ) then
    raise exception 'Administrator access is required.';
  end if;

  return query
  select
    u.id,
    u.email::text,
    coalesce(nullif(trim(p.name),''),u.raw_user_meta_data ->> 'name','')::text,
    coalesce(p.country,'')::text,
    coalesce(p.education,'')::text,
    coalesce(p.age_range,'')::text,
    u.created_at,
    u.last_sign_in_at,
    (select count(*) from public.gre_mock_attempts m where m.learner_id=u.id),
    (select count(*) from public.gre_topic_quiz_attempts q where q.learner_id=u.id),
    (select count(*) from public.gre_question_bank_progress b where b.learner_id=u.id),
    (select count(*) from public.vocab_word_progress v where v.learner_id=u.id),
    nullif(greatest(
      coalesce(u.last_sign_in_at,'-infinity'::timestamptz),
      coalesce((select max(m.created_at) from public.gre_mock_attempts m where m.learner_id=u.id),'-infinity'::timestamptz),
      coalesce((select max(q.created_at) from public.gre_topic_quiz_attempts q where q.learner_id=u.id),'-infinity'::timestamptz),
      coalesce((select max(b.completed_at) from public.gre_question_bank_progress b where b.learner_id=u.id),'-infinity'::timestamptz),
      coalesce((select max(v.updated_at) from public.vocab_word_progress v where v.learner_id=u.id),'-infinity'::timestamptz)
    ),'-infinity'::timestamptz)
  from auth.users u
  join public.profiles p on p.id=u.id
  where p.role='learner'
    and (
      nullif(trim(p_search),'') is null
      or u.email ilike '%'||trim(p_search)||'%'
      or coalesce(p.name,'') ilike '%'||trim(p_search)||'%'
      or coalesce(p.country,'') ilike '%'||trim(p_search)||'%'
    )
  order by u.created_at desc
  limit greatest(1,least(coalesce(p_limit,1000),5000));
end;
$$;

create or replace function public.admin_delete_learner(p_learner_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_email text;
  v_name text;
  v_admin uuid := auth.uid();
begin
  if v_admin is null or not exists (
    select 1 from public.profiles p where p.id=v_admin and p.role='admin'
  ) then
    raise exception 'Administrator access is required.';
  end if;
  if p_learner_id is null or p_learner_id=v_admin then
    raise exception 'You cannot delete your own administrator account.';
  end if;

  select u.email,coalesce(p.name,u.raw_user_meta_data ->> 'name','')
  into v_email,v_name
  from auth.users u
  join public.profiles p on p.id=u.id
  where u.id=p_learner_id and p.role='learner';

  if not found then
    raise exception 'Learner account was not found.';
  end if;

  insert into public.admin_learner_deletion_audit(admin_id,learner_id,learner_email,learner_name)
  values(v_admin,p_learner_id,v_email,v_name);

  -- These attempt tables use ON DELETE SET NULL for learner ownership.
  -- Remove them explicitly so a deleted learner's identifiable attempts are not orphaned.
  delete from public.gre_mock_attempts where learner_id=p_learner_id;
  delete from public.gre_topic_quiz_attempts where learner_id=p_learner_id;

  -- Auth-owned progress and profile records are removed by their foreign-key cascades.
  delete from auth.users where id=p_learner_id;

  if not found then
    raise exception 'The learner account could not be deleted.';
  end if;

  return jsonb_build_object('success',true,'learner_email',v_email);
end;
$$;

revoke all on function public.admin_list_learners(text,integer) from public, anon;
revoke all on function public.admin_delete_learner(uuid) from public, anon;
grant execute on function public.admin_list_learners(text,integer) to authenticated;
grant execute on function public.admin_delete_learner(uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
