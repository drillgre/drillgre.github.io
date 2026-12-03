-- DrillGRE Admin Centre foundation
-- Adds durable content version history, administrative audit events,
-- learner question reports, announcements, and feature flags.
-- All writes are restricted to authenticated administrators.

begin;

create table if not exists public.admin_activity_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  summary text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_activity_log_created_idx
  on public.admin_activity_log(created_at desc);
create index if not exists admin_activity_log_entity_idx
  on public.admin_activity_log(entity_type, entity_id, created_at desc);

create table if not exists public.admin_content_versions (
  id bigint generated always as identity primary key,
  entity_type text not null check (entity_type in ('modules','lessons','questions','vocab_words')),
  entity_id text not null,
  version_number integer not null,
  snapshot jsonb not null,
  changed_by uuid references auth.users(id) on delete set null,
  change_kind text not null default 'update',
  created_at timestamptz not null default now(),
  unique(entity_type, entity_id, version_number)
);
create index if not exists admin_content_versions_entity_idx
  on public.admin_content_versions(entity_type, entity_id, version_number desc);

create table if not exists public.question_reports (
  id bigint generated always as identity primary key,
  question_id text not null,
  learner_id uuid references auth.users(id) on delete set null,
  report_type text not null check (report_type in ('incorrect_answer','ambiguous','typo','broken_figure','other')),
  details text,
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  admin_notes text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.platform_announcements (
  id bigint generated always as identity primary key,
  title text not null,
  message text not null,
  audience text not null default 'all' check (audience in ('all','learners')),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  publish_at timestamptz,
  expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_feature_flags (
  flag_key text primary key,
  enabled boolean not null default false,
  description text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.admin_activity_log enable row level security;
alter table public.admin_content_versions enable row level security;
alter table public.question_reports enable row level security;
alter table public.platform_announcements enable row level security;
alter table public.platform_feature_flags enable row level security;

revoke all on public.admin_activity_log, public.admin_content_versions,
  public.question_reports, public.platform_announcements,
  public.platform_feature_flags from public, anon, authenticated;

grant select, insert, update, delete on public.admin_activity_log,
  public.admin_content_versions, public.question_reports,
  public.platform_announcements, public.platform_feature_flags to authenticated;

grant usage, select on all sequences in schema public to authenticated;

drop policy if exists "Admins manage admin activity log" on public.admin_activity_log;
create policy "Admins manage admin activity log" on public.admin_activity_log
for all to authenticated
using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'))
with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));

drop policy if exists "Admins manage content versions" on public.admin_content_versions;
create policy "Admins manage content versions" on public.admin_content_versions
for all to authenticated
using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'))
with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));

drop policy if exists "Admins manage question reports" on public.question_reports;
create policy "Admins manage question reports" on public.question_reports
for all to authenticated
using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'))
with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));

drop policy if exists "Admins manage platform announcements" on public.platform_announcements;
create policy "Admins manage platform announcements" on public.platform_announcements
for all to authenticated
using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'))
with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));

drop policy if exists "Admins manage feature flags" on public.platform_feature_flags;
create policy "Admins manage feature flags" on public.platform_feature_flags
for all to authenticated
using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'))
with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));

create or replace function public.admin_snapshot_content()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_entity_type text := TG_TABLE_NAME;
  v_entity_id text;
  v_snapshot jsonb;
  v_version integer;
  v_kind text;
begin
  if TG_OP = 'DELETE' then
    v_entity_id := to_jsonb(OLD)->>'id';
    v_snapshot := to_jsonb(OLD);
    v_kind := 'delete';
  else
    v_entity_id := to_jsonb(NEW)->>'id';
    v_snapshot := to_jsonb(NEW);
    v_kind := case when TG_OP = 'INSERT' then 'create' else 'update' end;
  end if;

  select coalesce(max(version_number),0)+1 into v_version
  from public.admin_content_versions
  where entity_type=v_entity_type and entity_id=v_entity_id;

  insert into public.admin_content_versions(entity_type,entity_id,version_number,snapshot,changed_by,change_kind)
  values(v_entity_type,v_entity_id,v_version,v_snapshot,auth.uid(),v_kind);

  insert into public.admin_activity_log(actor_id,action,entity_type,entity_id,summary)
  values(auth.uid(),v_kind,v_entity_type,v_entity_id,initcap(v_kind)||' '||v_entity_type||' record');

  if TG_OP = 'DELETE' then return OLD; else return NEW; end if;
end;
$$;

revoke all on function public.admin_snapshot_content() from public, anon, authenticated;

drop trigger if exists admin_version_modules on public.modules;
create trigger admin_version_modules after insert or update or delete on public.modules
for each row execute function public.admin_snapshot_content();

drop trigger if exists admin_version_lessons on public.lessons;
create trigger admin_version_lessons after insert or update or delete on public.lessons
for each row execute function public.admin_snapshot_content();

drop trigger if exists admin_version_questions on public.questions;
create trigger admin_version_questions after insert or update or delete on public.questions
for each row execute function public.admin_snapshot_content();

drop trigger if exists admin_version_vocab_words on public.vocab_words;
create trigger admin_version_vocab_words after insert or update or delete on public.vocab_words
for each row execute function public.admin_snapshot_content();

commit;
