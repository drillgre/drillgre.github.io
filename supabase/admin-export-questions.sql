-- Secure administrator-only export of complete question records.
-- The questions table intentionally grants only prompt-column SELECT access
-- to browser roles. This RPC is the supported path for full question backups.

create or replace function public.admin_export_questions()
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
  ) then
    raise exception 'Administrator access is required to export questions.';
  end if;

  return query
  select to_jsonb(q)
  from public.questions q
  order by q.created_at, q.id;
end;
$$;

revoke all on function public.admin_export_questions() from public, anon;
grant execute on function public.admin_export_questions() to authenticated;
