-- Carry forward data from the earlier QueueLocal schema when it is present.
-- The application can also run cleanly on a new Supabase project with no legacy tables.
do $$
begin
  if to_regclass('public.venues') is null then return; end if;

  perform set_config('app.allow_profile_role_change','true',true);

  insert into public.profiles(id,full_name,role)
  select u.id,
    coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),split_part(coalesce(u.email,u.phone,''),'@',1),''),
    'owner'
  from auth.users u
  where exists(select 1 from public.venues v where v.owner_id=u.id and coalesce(v.is_demo,false)=false)
  on conflict (id) do update set role='owner';

  if to_regclass('public.queue_entries') is not null then
    insert into public.profiles(id,full_name,role)
    select distinct u.id,
      coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),split_part(coalesce(u.email,u.phone,''),'@',1),''),
      'customer'
    from auth.users u join public.queue_entries e on e.user_id=u.id
    on conflict (id) do nothing;
  end if;

  insert into public.businesses(id,owner_id,name,category,description,address,locality,latitude,longitude,phone,published,created_at)
  select v.id,v.owner_id,v.name,
    case lower(v.category)
      when 'bank' then 'bank'
      when 'hospital' then 'hospital_clinic'
      when 'clinic' then 'hospital_clinic'
      when 'salon' then 'salon'
      when 'government_office' then 'government_office'
      when 'service_centre' then 'service_centre'
      when 'restaurant' then 'hotel_restaurant'
      when 'cafe' then 'hotel_restaurant'
      when 'bar' then 'hotel_restaurant'
      when 'hotel' then 'hotel_restaurant'
      else 'other'
    end,
    coalesce(v.description,''),coalesce(v.address,'Address not listed'),coalesce(v.locality,'Location not listed'),
    coalesce(v.lat,0),coalesce(v.lng,0),null,true,coalesce(v.created_at,now())
  from public.venues v
  where v.owner_id is not null and coalesce(v.is_demo,false)=false
  on conflict (id) do nothing;

  update public.queue_settings q set
    is_open=coalesce(v.queue_open,false),is_paused=false,
    average_service_minutes=greatest(1,least(240,coalesce(v.avg_turn_minutes,8)))
  from public.venues v where q.business_id=v.id;

  if to_regclass('public.queue_entries') is not null then
    alter table public.queue_tokens disable trigger queue_tokens_notifications;
    with numbered as (
      select e.*,row_number() over(partition by e.venue_id order by e.created_at,e.id)::integer as new_token_number
      from public.queue_entries e
    )
    insert into public.queue_tokens(id,business_id,user_id,token_number,status,display_name,estimated_minutes,created_at,called_at,completed_at)
    select e.id,e.venue_id,e.user_id,e.new_token_number,
      case e.status when 'waiting' then 'waiting' when 'called' then 'called' when 'seated' then 'served' when 'served' then 'served' when 'no_show' then 'skipped' when 'skipped' then 'skipped' else 'cancelled' end,
      coalesce(nullif(e.display_name,''),'Customer'),greatest(1,least(480,coalesce(v.avg_turn_minutes,8))),e.created_at,
      case when e.status='called' then coalesce((to_jsonb(e)->>'called_at')::timestamptz,e.created_at) else null end,
      case when e.status in ('seated','served','no_show','skipped') then coalesce((to_jsonb(e)->>'seated_at')::timestamptz,(to_jsonb(e)->>'completed_at')::timestamptz) else null end
    from numbered e
    join public.venues v on v.id=e.venue_id
    where v.owner_id is not null and coalesce(v.is_demo,false)=false
    order by e.created_at,e.id
    on conflict do nothing;
    alter table public.queue_tokens enable trigger queue_tokens_notifications;
  end if;

  update public.queue_settings q set
    public_waiting_count=(select count(*)::integer from public.queue_tokens t where t.business_id=q.business_id and t.status='waiting'),
    public_current_token=(select t.token_number from public.queue_tokens t where t.business_id=q.business_id and t.status='called' limit 1),
    next_token_number=coalesce((select max(t.token_number)+1 from public.queue_tokens t where t.business_id=q.business_id),1)
  where exists(select 1 from public.businesses b where b.id=q.business_id);
end;
$$;
