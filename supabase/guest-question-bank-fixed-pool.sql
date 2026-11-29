-- Stable 50-question guest practice pool and anonymous answer checking.
-- Run once in Supabase SQL Editor. The pool is populated randomly on first use,
-- then remains unchanged until an administrator deliberately resets it.

create table if not exists public.gre_guest_question_pool (
  question_id text primary key,
  display_order integer not null unique,
  selected_at timestamptz not null default now()
);
alter table public.gre_guest_question_pool enable row level security;
revoke all on public.gre_guest_question_pool from public, anon, authenticated;

create or replace function public.get_guest_question_bank()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_enabled boolean;
  v_limit integer;
  v_rows jsonb;
begin
  select guest_access_enabled, guest_question_limit
    into v_enabled, v_limit
  from public.gre_public_access_settings
  where id=1
  for update;

  if not coalesce(v_enabled,false) or coalesce(v_limit,0)=0 then
    return '[]'::jsonb;
  end if;

  -- Select the pool once. Keep the same questions for all subsequent visitors.
  if not exists (select 1 from public.gre_guest_question_pool) then
    insert into public.gre_guest_question_pool(question_id,display_order)
    select q.id::text, row_number() over (order by random())::integer
    from public.questions q
    where q.published=true
      and q.question_usage in ('practice','both')
      and q.question_type <> 'data_interpretation'
      and q.stimulus_id is null
    order by random()
    limit 50
    on conflict (question_id) do nothing;
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.display_order),'[]'::jsonb)
    into v_rows
  from (
    select p.display_order,q.id,q.topic,q.topic_category,q.subtopic,q.question_type,
      q.difficulty,q.question_text,q.options,q.figure_url,q.stimulus_id,
      q.question_usage,q.created_at
    from public.gre_guest_question_pool p
    join public.questions q on q.id::text=p.question_id
    where q.published=true and q.question_usage in ('practice','both')
    order by p.display_order
    limit least(v_limit,50)
  ) x;

  return v_rows;
end;
$$;

create or replace function public.grade_gre_guest_question_bank_item(
  p_question_id text,
  p_response jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_grade jsonb;
begin
  if not exists (
    select 1 from public.gre_guest_question_pool
    where question_id=p_question_id
  ) then
    raise exception 'This question is not part of the guest practice set.';
  end if;

  v_grade := public.grade_gre_quiz_question(p_question_id,p_response);
  return coalesce(v_grade,jsonb_build_object('error','Question could not be graded.'));
end;
$$;

revoke all on function public.get_guest_question_bank() from public;
grant execute on function public.get_guest_question_bank() to anon, authenticated;
revoke all on function public.grade_gre_guest_question_bank_item(text,jsonb) from public;
grant execute on function public.grade_gre_guest_question_bank_item(text,jsonb) to anon, authenticated;

notify pgrst,'reload schema';
