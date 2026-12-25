alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.queue_settings enable row level security;
alter table public.business_services enable row level security;
alter table public.business_hours enable row level security;
alter table public.business_images enable row level security;
alter table public.queue_tokens enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Users read their own profile" on public.profiles;
create policy "Users read their own profile" on public.profiles for select to authenticated using (id=auth.uid());
drop policy if exists "Users update their own profile" on public.profiles;
create policy "Users update their own profile" on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());

drop policy if exists "Public sees published businesses; owners see theirs" on public.businesses;
create policy "Public sees published businesses; owners see theirs" on public.businesses for select to anon,authenticated using (published or owner_id=auth.uid());
drop policy if exists "Owners create businesses" on public.businesses;
create policy "Owners create businesses" on public.businesses for insert to authenticated with check (public.is_business_owner() and owner_id=auth.uid());
drop policy if exists "Owners update their businesses" on public.businesses;
create policy "Owners update their businesses" on public.businesses for update to authenticated using (public.is_business_owner() and owner_id=auth.uid()) with check (public.is_business_owner() and owner_id=auth.uid());
drop policy if exists "Owners delete their businesses" on public.businesses;
create policy "Owners delete their businesses" on public.businesses for delete to authenticated using (public.is_business_owner() and owner_id=auth.uid());

drop policy if exists "Public sees available queue status" on public.queue_settings;
create policy "Public sees available queue status" on public.queue_settings for select to anon,authenticated using (exists(select 1 from public.businesses b where b.id=business_id and (b.published or b.owner_id=auth.uid())));
drop policy if exists "Public reads active business services" on public.business_services;
create policy "Public reads active business services" on public.business_services for select to anon,authenticated using (is_active and exists(select 1 from public.businesses b where b.id=business_id and b.published));
drop policy if exists "Owners read all business services" on public.business_services;
create policy "Owners read all business services" on public.business_services for select to authenticated using (public.owns_business(business_id));
drop policy if exists "Owners manage business services" on public.business_services;
create policy "Owners manage business services" on public.business_services for all to authenticated using (public.is_business_owner() and public.owns_business(business_id)) with check (public.is_business_owner() and public.owns_business(business_id));

drop policy if exists "Public reads business hours" on public.business_hours;
create policy "Public reads business hours" on public.business_hours for select to anon,authenticated using (exists(select 1 from public.businesses b where b.id=business_id and (b.published or b.owner_id=auth.uid())));
drop policy if exists "Owners manage business hours" on public.business_hours;
create policy "Owners manage business hours" on public.business_hours for all to authenticated using (public.is_business_owner() and public.owns_business(business_id)) with check (public.is_business_owner() and public.owns_business(business_id));

drop policy if exists "Public reads business images" on public.business_images;
create policy "Public reads business images" on public.business_images for select to anon,authenticated using (exists(select 1 from public.businesses b where b.id=business_id and (b.published or b.owner_id=auth.uid())));
drop policy if exists "Owners manage business images" on public.business_images;
create policy "Owners manage business images" on public.business_images for all to authenticated using (public.is_business_owner() and public.owns_business(business_id)) with check (public.is_business_owner() and public.owns_business(business_id));

drop policy if exists "Customers and owners read authorized tokens" on public.queue_tokens;
create policy "Customers and owners read authorized tokens" on public.queue_tokens for select to authenticated using (user_id=auth.uid() or public.owns_business(business_id));
drop policy if exists "Customers read their notifications" on public.notifications;
create policy "Customers read their notifications" on public.notifications for select to authenticated using (user_id=auth.uid());

revoke all on public.profiles,public.businesses,public.queue_settings,public.business_services,public.business_hours,public.business_images,public.queue_tokens,public.notifications from anon,authenticated;
grant select on public.businesses,public.queue_settings,public.business_services,public.business_hours,public.business_images to anon,authenticated;
grant select,update on public.profiles to authenticated;
grant insert,update,delete on public.businesses to authenticated;
grant select,insert,update,delete on public.business_services,public.business_hours,public.business_images to authenticated;
grant select on public.queue_tokens to authenticated;
grant select on public.notifications to authenticated;

revoke all on function public.create_profile_for_new_user() from public,anon,authenticated;
revoke all on function public.create_queue_settings_for_business() from public,anon,authenticated;
revoke all on function public.prevent_role_self_change() from public,anon,authenticated;
revoke all on function public.touch_updated_at() from public,anon,authenticated;
revoke all on function public.notify_queue_changes() from public,anon,authenticated;
revoke all on function public.auto_advance_queue() from public,anon,authenticated;
revoke all on function public.is_business_owner() from public,anon,authenticated;
revoke all on function public.owns_business(uuid) from public,anon,authenticated;
grant execute on function public.is_business_owner() to authenticated;
grant execute on function public.owns_business(uuid) to authenticated;
revoke all on function public.become_business_owner() from public,anon,authenticated;
grant execute on function public.become_business_owner() to authenticated;
revoke all on function public.get_public_business_directory() from public,anon,authenticated;
grant execute on function public.get_public_business_directory() to anon,authenticated;
revoke all on function public.join_queue(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.join_queue(uuid,uuid,text) to authenticated;
revoke all on function public.get_token_position(uuid) from public,anon,authenticated;
grant execute on function public.get_token_position(uuid) to authenticated;
revoke all on function public.call_next_token(uuid) from public,anon,authenticated;
grant execute on function public.call_next_token(uuid) to authenticated;
revoke all on function public.advance_queue_token(uuid,text) from public,anon,authenticated;
grant execute on function public.advance_queue_token(uuid,text) to authenticated;
revoke all on function public.update_queue_settings(uuid,boolean,boolean,integer,integer) from public,anon,authenticated;
grant execute on function public.update_queue_settings(uuid,boolean,boolean,integer,integer) to authenticated;
revoke all on function public.get_owner_analytics(uuid) from public,anon,authenticated;
grant execute on function public.get_owner_analytics(uuid) to authenticated;
revoke all on function public.mark_notification_read(uuid) from public,anon,authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('business-images','business-images',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true,file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp'];
drop policy if exists "Public reads business images storage" on storage.objects;
create policy "Public reads business images storage" on storage.objects for select to anon,authenticated using (bucket_id='business-images');
drop policy if exists "Owners upload business images" on storage.objects;
create policy "Owners upload business images" on storage.objects for insert to authenticated with check (bucket_id='business-images' and public.is_business_owner() and public.owns_business((storage.foldername(name))[1]::uuid));
drop policy if exists "Owners update business images storage" on storage.objects;
create policy "Owners update business images storage" on storage.objects for update to authenticated using (bucket_id='business-images' and public.is_business_owner() and public.owns_business((storage.foldername(name))[1]::uuid)) with check (bucket_id='business-images' and public.is_business_owner() and public.owns_business((storage.foldername(name))[1]::uuid));
drop policy if exists "Owners delete business images storage" on storage.objects;
create policy "Owners delete business images storage" on storage.objects for delete to authenticated using (bucket_id='business-images' and public.is_business_owner() and public.owns_business((storage.foldername(name))[1]::uuid));

do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='queue_tokens') then alter publication supabase_realtime add table public.queue_tokens; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='queue_settings') then alter publication supabase_realtime add table public.queue_settings; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then alter publication supabase_realtime add table public.notifications; end if;
end $$;
