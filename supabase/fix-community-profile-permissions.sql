-- Fix forum RLS checks without granting public access to profiles.
-- Run this migration in Supabase SQL Editor.

create or replace function public.gre_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

revoke all on function public.gre_is_admin() from public;
grant execute on function public.gre_is_admin() to anon, authenticated;

drop policy if exists "Public read visible discussion posts" on public.gre_discussion_posts;
create policy "Public read visible discussion posts"
on public.gre_discussion_posts
for select to anon, authenticated
using (is_hidden = false or (auth.uid() is not null and public.gre_is_admin()));

drop policy if exists "Authors and admins update discussion posts" on public.gre_discussion_posts;
create policy "Authors and admins update discussion posts"
on public.gre_discussion_posts
for update to authenticated
using (auth.uid() = user_id or public.gre_is_admin())
with check (auth.uid() = user_id or public.gre_is_admin());

drop policy if exists "Public read visible discussion replies" on public.gre_discussion_replies;
create policy "Public read visible discussion replies"
on public.gre_discussion_replies
for select to anon, authenticated
using (is_hidden = false or (auth.uid() is not null and public.gre_is_admin()));

drop policy if exists "Authors and admins update discussion replies" on public.gre_discussion_replies;
create policy "Authors and admins update discussion replies"
on public.gre_discussion_replies
for update to authenticated
using (auth.uid() = user_id or public.gre_is_admin())
with check (auth.uid() = user_id or public.gre_is_admin());

-- Use the same protected helper for public-access administrator controls.
drop policy if exists "Admins manage public access settings" on public.gre_public_access_settings;
create policy "Admins manage public access settings"
on public.gre_public_access_settings
for all to authenticated
using (public.gre_is_admin())
with check (public.gre_is_admin());

create or replace function public.save_public_access_settings(p_limit integer,p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare v jsonb;
begin
 if not public.gre_is_admin() then
   raise exception 'Administrator access is required.';
 end if;
 if p_limit is null or p_limit<0 or p_limit>500 then
   raise exception 'Guest question limit must be between 0 and 500.';
 end if;
 update public.gre_public_access_settings
 set guest_question_limit=p_limit,guest_access_enabled=p_enabled,updated_at=now()
 where id=1;
 select jsonb_build_object('guest_question_limit',guest_question_limit,'guest_access_enabled',guest_access_enabled)
 into v from public.gre_public_access_settings where id=1;
 return v;
end;
$$;

revoke all on function public.save_public_access_settings(integer,boolean) from public;
grant execute on function public.save_public_access_settings(integer,boolean) to authenticated;

notify pgrst, 'reload schema';
