-- Public, answer-safe question lookup for shared DrillGRE question links.
-- Run in Supabase SQL Editor. Only published Practice/Both questions are exposed.
create or replace function public.get_shared_gre_question(p_question_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'id',q.id::text,
    'topic',q.topic,
    'topic_category',q.topic_category,
    'subtopic',q.subtopic,
    'question_type',q.question_type,
    'difficulty',q.difficulty,
    'question_text',q.question_text,
    'options',q.options,
    'figure_url',q.figure_url,
    'stimulus_id',q.stimulus_id,
    'stimulus',case when s.id is null then null else jsonb_build_object(
      'title',s.title,'stimulus_text',s.stimulus_text,'figure_url',s.figure_url
    ) end
  )
  into v_result
  from public.questions q
  left join public.question_stimuli s on s.id=q.stimulus_id
  where q.id::text=p_question_id
    and q.published=true
    and q.question_usage in ('practice','both');

  return v_result;
end;
$$;

revoke all on function public.get_shared_gre_question(text) from public;
grant execute on function public.get_shared_gre_question(text) to anon, authenticated;
notify pgrst,'reload schema';
