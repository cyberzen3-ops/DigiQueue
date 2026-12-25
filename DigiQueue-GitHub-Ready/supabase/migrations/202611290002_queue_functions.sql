create or replace function public.is_business_owner()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner');
$$;

create or replace function public.owns_business(_business_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.businesses b where b.id=_business_id and b.owner_id=auth.uid());
$$;

create or replace function public.become_business_owner()
returns public.profiles language plpgsql security definer set search_path=public as $$
declare result public.profiles;
begin
  if auth.uid() is null then raise exception 'Sign in before registering as a business owner.' using errcode='28000'; end if;
  perform set_config('app.allow_profile_role_change','true',true);
  update public.profiles set role='owner' where id=auth.uid() returning * into result;
  if result.id is null then raise exception 'Profile was not found. Sign out and back in, then retry.'; end if;
  return result;
end;
$$;

create or replace function public.get_public_business_directory()
returns table (
  id uuid, owner_id uuid, name text, category text, description text, address text, locality text,
  latitude double precision, longitude double precision, phone text, published boolean, created_at timestamptz,
  is_open boolean, is_paused boolean, capacity integer, average_service_minutes integer,
  waiting_count integer, current_token integer, estimated_wait_minutes integer
)
language sql stable security definer set search_path=public as $$
  select b.id,b.owner_id,b.name,b.category,b.description,b.address,b.locality,b.latitude,b.longitude,b.phone,b.published,b.created_at,
    q.is_open,q.is_paused,q.capacity,q.average_service_minutes,
    q.public_waiting_count,q.public_current_token,q.public_waiting_count*q.average_service_minutes
  from public.businesses b join public.queue_settings q on q.business_id=b.id where b.published=true order by b.created_at desc;
$$;

-- A per-business row lock serializes allocation, capacity checks and duplicate checks.
create or replace function public.join_queue(_business_id uuid,_service_id uuid default null,_display_name text default null)
returns public.queue_tokens language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); q public.queue_settings; biz public.businesses; svc public.business_services;
  active_count integer; number_to_issue integer; display_value text; duration integer; result public.queue_tokens;
begin
  if uid is null then raise exception 'Sign in to join this queue.' using errcode='28000'; end if;
  select * into biz from public.businesses where id=_business_id and published=true;
  if biz.id is null then raise exception 'This business is unavailable.'; end if;
  select * into q from public.queue_settings where business_id=_business_id for update;
  if not found then raise exception 'Queue settings are not available.'; end if;
  if not q.is_open or q.is_paused then raise exception 'This queue is currently closed.'; end if;
  if _service_id is not null then
    select * into svc from public.business_services where id=_service_id and business_id=_business_id and is_active=true;
    if svc.id is null then raise exception 'Choose an active service offered by this business.'; end if;
    duration:=svc.estimated_minutes;
  else duration:=q.average_service_minutes; end if;
  select count(*) into active_count from public.queue_tokens where business_id=_business_id and status in ('waiting','called');
  if active_count>=q.capacity then raise exception 'This queue is at capacity. Please check back soon.'; end if;
  display_value:=coalesce(nullif(trim(_display_name),''),(select nullif(trim(full_name),'') from public.profiles where id=uid),'Customer');
  number_to_issue:=q.next_token_number;
  update public.queue_settings set next_token_number=next_token_number+1 where business_id=_business_id;
  insert into public.queue_tokens(business_id,user_id,service_id,token_number,status,display_name,estimated_minutes)
    values(_business_id,uid,_service_id,number_to_issue,'waiting',left(display_value,100),duration) returning * into result;
  return result;
exception when unique_violation then
  raise exception 'You already have an active token at this business.' using errcode='23505';
end;
$$;

create or replace function public.get_token_position(_token_id uuid)
returns table(position integer,parties_ahead integer,estimated_wait_minutes integer,current_token integer)
language plpgsql stable security definer set search_path=public as $$
declare target public.queue_tokens; avg_minutes integer; my_rank integer; serving integer;
begin
  select * into target from public.queue_tokens where id=_token_id;
  if target.id is null then raise exception 'Token not found.'; end if;
  if target.user_id<>auth.uid() and not public.owns_business(target.business_id) then raise exception 'Not allowed to see this token.' using errcode='42501'; end if;
  select average_service_minutes into avg_minutes from public.queue_settings where business_id=target.business_id;
  select count(*)::integer into my_rank from public.queue_tokens t where t.business_id=target.business_id and t.status in ('waiting','called')
    and (t.created_at<target.created_at or (t.created_at=target.created_at and t.id<=target.id));
  select token_number into serving from public.queue_tokens where business_id=target.business_id and status='called' limit 1;
  return query select greatest(my_rank-1,0),greatest(my_rank-1,0),greatest(my_rank-1,0)*coalesce(avg_minutes,target.estimated_minutes),serving;
end;
$$;

create or replace function public.call_next_token(_business_id uuid)
returns table(token_id uuid,token_number integer) language plpgsql security definer set search_path=public as $$
declare next_token public.queue_tokens; qs public.queue_settings;
begin
  if not public.owns_business(_business_id) then raise exception 'Only this business owner can call the queue.' using errcode='42501'; end if;
  select * into qs from public.queue_settings where business_id=_business_id for update;
  if not qs.is_open or qs.is_paused then raise exception 'Open and resume this queue before calling the next customer.'; end if;
  if exists(select 1 from public.queue_tokens where business_id=_business_id and status='called') then raise exception 'A customer is already being served.'; end if;
  select * into next_token from public.queue_tokens where business_id=_business_id and status='waiting' order by created_at,id for update skip locked limit 1;
  if next_token.id is null then raise exception 'There are no customers waiting.'; end if;
  update public.queue_tokens set status='called',called_at=now() where id=next_token.id returning * into next_token;
  return query select next_token.id,next_token.token_number;
end;
$$;

create or replace function public.advance_queue_token(_token_id uuid,_action text)
returns public.queue_tokens language plpgsql security definer set search_path=public as $$
declare target public.queue_tokens; result public.queue_tokens;
begin
  if _action not in ('served','skipped','cancelled') then raise exception 'Choose served, skipped, or cancelled.'; end if;
  select * into target from public.queue_tokens where id=_token_id;
  if target.id is null then raise exception 'Token not found.'; end if;
  if target.status not in ('waiting','called') then raise exception 'This token is no longer active.'; end if;
  if _action='cancelled' and target.user_id<>auth.uid() and not public.owns_business(target.business_id) then raise exception 'You cannot cancel this token.' using errcode='42501'; end if;
  if _action in ('served','skipped') and not public.owns_business(target.business_id) then raise exception 'Only this business owner can update this token.' using errcode='42501'; end if;
  -- Lock the business before the token, matching join_queue and call_next_token lock order.
  perform 1 from public.queue_settings where business_id=target.business_id for update;
  select * into target from public.queue_tokens where id=_token_id for update;
  if target.status not in ('waiting','called') then raise exception 'This token is no longer active.'; end if;
  update public.queue_tokens set status=_action,completed_at=case when _action in ('served','skipped') then now() else completed_at end where id=_token_id returning * into result;
  return result;
end;
$$;

create or replace function public.update_queue_settings(_business_id uuid,_is_open boolean,_is_paused boolean,_capacity integer,_average_service_minutes integer)
returns public.queue_settings language plpgsql security definer set search_path=public as $$
declare result public.queue_settings;
begin
  if not public.owns_business(_business_id) then raise exception 'Only this business owner can manage its queue.' using errcode='42501'; end if;
  if _capacity not between 1 and 1000 or _average_service_minutes not between 1 and 240 then raise exception 'Queue capacity or service time is out of range.'; end if;
  if _is_paused and not _is_open then raise exception 'A closed queue cannot be paused.'; end if;
  update public.queue_settings set is_open=_is_open,is_paused=_is_paused,capacity=_capacity,average_service_minutes=_average_service_minutes where business_id=_business_id returning * into result;
  return result;
end;
$$;

create or replace function public.mark_notification_read(_notification_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Sign in to manage notifications.' using errcode='28000'; end if;
  update public.notifications set read_at=coalesce(read_at,now()) where id=_notification_id and user_id=auth.uid();
end;
$$;

create or replace function public.get_owner_analytics(_business_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare result jsonb;
begin
  if not public.owns_business(_business_id) then raise exception 'Only this business owner can view its analytics.' using errcode='42501'; end if;
  select jsonb_build_object(
    'customers_served',(select count(*) from public.queue_tokens where business_id=_business_id and status='served'),
    'waiting_customers',(select count(*) from public.queue_tokens where business_id=_business_id and status in ('waiting','called')),
    'average_wait_minutes',coalesce((select round(avg(extract(epoch from completed_at-created_at)/60))::integer from public.queue_tokens where business_id=_business_id and status='served' and completed_at is not null),0),
    'daily_bookings',(select count(*) from public.queue_tokens where business_id=_business_id and created_at>=date_trunc('day',now())),
    'weekly',coalesce((select jsonb_agg(jsonb_build_object('day',to_char(days.day,'Dy'),'bookings',counts.bookings,'served',counts.served,'average_wait_minutes',counts.average_wait_minutes) order by days.day)
      from generate_series(current_date-6,current_date,interval '1 day') as days(day)
      cross join lateral (select count(*)::integer bookings,count(*) filter(where status='served')::integer served,
        coalesce(round(avg(extract(epoch from completed_at-created_at)/60) filter(where status='served' and completed_at is not null))::integer,0) average_wait_minutes
        from public.queue_tokens t where t.business_id=_business_id and t.created_at>=days.day and t.created_at<days.day+interval '1 day') counts),'[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create or replace function public.notify_queue_changes()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  update public.queue_settings q set
    public_waiting_count=(select count(*)::integer from public.queue_tokens t where t.business_id=new.business_id and t.status='waiting'),
    public_current_token=(select t.token_number from public.queue_tokens t where t.business_id=new.business_id and t.status='called' limit 1)
  where q.business_id=new.business_id;
  if tg_op='INSERT' then
    insert into public.notifications(user_id,token_id,kind,title,message) values(new.user_id,new.id,'joined','You joined the queue','Token #'||new.token_number||' is confirmed. You can track your place in DigiQueue.');
  elsif new.status is distinct from old.status then
    if new.status='called' then
      insert into public.notifications(user_id,token_id,kind,title,message) values(new.user_id,new.id,'your_turn','It’s your turn','The business has called token #'||new.token_number||'.') on conflict do nothing;
    elsif new.status='cancelled' and old.status in ('waiting','called') then
      insert into public.notifications(user_id,token_id,kind,title,message) values(new.user_id,new.id,'cancelled','Queue token cancelled','Token #'||new.token_number||' has left the queue.') on conflict do nothing;
    end if;
  end if;
  with ranked as (
    select t.id,t.user_id,t.token_number,row_number() over(order by t.created_at,t.id)-1 as ahead
    from public.queue_tokens t where t.business_id=new.business_id and t.status in ('waiting','called')
  )
  insert into public.notifications(user_id,token_id,kind,title,message)
    select r.user_id,r.id,'approaching','You’re getting closer','Token #'||r.token_number||' is nearly at the front of the queue.' from ranked r where r.ahead between 1 and 2
    on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists queue_tokens_notifications on public.queue_tokens;
create trigger queue_tokens_notifications after insert or update of status on public.queue_tokens for each row execute function public.notify_queue_changes();

create or replace function public.auto_advance_queue()
returns trigger language plpgsql security definer set search_path=public as $$
declare settings public.queue_settings; next_token public.queue_tokens;
begin
  if old.status='called' and new.status in ('served','skipped','cancelled') then
    select * into settings from public.queue_settings where business_id=new.business_id for update;
    if settings.is_open and not settings.is_paused and not exists(select 1 from public.queue_tokens where business_id=new.business_id and status='called') then
      select * into next_token from public.queue_tokens where business_id=new.business_id and status='waiting' order by created_at,id for update skip locked limit 1;
      if next_token.id is not null then update public.queue_tokens set status='called',called_at=now() where id=next_token.id; end if;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists queue_tokens_auto_advance on public.queue_tokens;
create trigger queue_tokens_auto_advance after update of status on public.queue_tokens for each row execute function public.auto_advance_queue();
