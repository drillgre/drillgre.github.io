-- Persistent, unique, human-readable question slugs.
-- Run once in the Supabase SQL Editor after deploying the matching frontend.

create or replace function public.drillgre_slugify(value text)
returns text
language sql
immutable
parallel safe
as $$
  select trim(both '-' from regexp_replace(
    regexp_replace(lower(coalesce(value, '')), '[^a-z0-9]+', '-', 'g'),
    '-{2,}', '-', 'g'
  ));
$$;

alter table public.questions
  add column if not exists slug text;

-- Backfill existing questions. The short UUID suffix guarantees uniqueness
-- even when different questions have identical or empty question text.
update public.questions
set slug = coalesce(nullif(public.drillgre_slugify(question_text), ''), 'gre-question')
             || '-' || left(id::text, 8)
where slug is null or btrim(slug) = '';

create unique index if not exists questions_slug_unique
  on public.questions (slug);

-- The Question Bank selects the slug to construct clean share URLs.
-- learner-read-policies.sql revokes table-wide SELECT, so grant this column explicitly.
grant select (slug) on public.questions to anon, authenticated;

create or replace function public.set_gre_question_slug()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  base_slug text;
begin
  if new.slug is null or btrim(new.slug) = '' then
    base_slug := coalesce(nullif(public.drillgre_slugify(new.question_text), ''), 'gre-question');
    new.slug := base_slug || '-' || left(new.id::text, 8);
  end if;
  return new;
end;
$$;

drop trigger if exists questions_set_slug on public.questions;
create trigger questions_set_slug
before insert or update of slug on public.questions
for each row execute function public.set_gre_question_slug();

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
    'slug',q.slug,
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
  where (q.id::text=p_question_id or q.slug=p_question_id)
    and q.published=true
    and q.question_usage in ('practice','both')
  limit 1;

  return v_result;
end;
$$;

revoke all on function public.get_shared_gre_question(text) from public;
grant execute on function public.get_shared_gre_question(text) to anon, authenticated;
notify pgrst,'reload schema';
