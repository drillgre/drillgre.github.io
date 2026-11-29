-- Fix public forum reads without requiring anon users to query public.profiles.
-- Everyone can read visible posts and replies. Authenticated users may create
-- posts/replies and the existing authenticated like workflow remains in place.

drop policy if exists "Public read visible discussion posts" on public.gre_discussion_posts;
create policy "Public read visible discussion posts"
on public.gre_discussion_posts
for select
to anon, authenticated
using (is_hidden = false or (auth.uid() is not null and public.gre_is_admin()));

drop policy if exists "Public read visible discussion replies" on public.gre_discussion_replies;
create policy "Public read visible discussion replies"
on public.gre_discussion_replies
for select
to anon, authenticated
using (is_hidden = false or (auth.uid() is not null and public.gre_is_admin()));

drop policy if exists "Authors and admins update discussion posts" on public.gre_discussion_posts;
create policy "Authors and admins update discussion posts"
on public.gre_discussion_posts
for update
to authenticated
using (auth.uid() = user_id or public.gre_is_admin())
with check (auth.uid() = user_id or public.gre_is_admin());

drop policy if exists "Authors and admins update discussion replies" on public.gre_discussion_replies;
create policy "Authors and admins update discussion replies"
on public.gre_discussion_replies
for update
to authenticated
using (auth.uid() = user_id or public.gre_is_admin())
with check (auth.uid() = user_id or public.gre_is_admin());

-- Explicitly retain public read access and authenticated-only write access.
grant select on public.gre_discussion_posts, public.gre_discussion_replies to anon, authenticated;
grant insert, update on public.gre_discussion_posts, public.gre_discussion_replies to authenticated;

notify pgrst, 'reload schema';
