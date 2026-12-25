create extension if not exists pgcrypto with schema extensions;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '', phone text,
  role text not null default 'customer' check (role in ('customer','owner')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 140),
  category text not null check (category in ('bank','hotel_restaurant','hospital_clinic','salon','government_office','service_centre','other')),
  description text not null default '', address text not null, locality text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  phone text, published boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists businesses_owner_id_idx on public.businesses(owner_id);
create index if not exists businesses_directory_idx on public.businesses(published, category, locality);
create index if not exists businesses_coordinates_idx on public.businesses(latitude, longitude);

create table if not exists public.queue_settings (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  is_open boolean not null default false, is_paused boolean not null default false,
  capacity integer not null default 30 check (capacity between 1 and 1000),
  average_service_minutes integer not null default 8 check (average_service_minutes between 1 and 240),
  public_waiting_count integer not null default 0 check (public_waiting_count >= 0),
  public_current_token integer,
  next_token_number integer not null default 1 check (next_token_number > 0),
  updated_at timestamptz not null default now(), check (not (is_paused and not is_open))
);

create table if not exists public.business_services (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 140), description text not null default '',
  price numeric(10,2) check (price is null or price >= 0),
  estimated_minutes integer not null default 10 check (estimated_minutes between 1 and 480),
  is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists business_services_business_id_idx on public.business_services(business_id,is_active);

create table if not exists public.business_hours (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6), opens_at time, closes_at time, is_closed boolean not null default false,
  unique (business_id,weekday), check (is_closed or (opens_at is not null and closes_at is not null and opens_at < closes_at))
);

create table if not exists public.business_images (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
  image_url text not null, alt_text text not null default '', sort_order integer not null default 0, created_at timestamptz not null default now()
);
create index if not exists business_images_business_id_idx on public.business_images(business_id,sort_order);

create table if not exists public.queue_tokens (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  service_id uuid references public.business_services(id) on delete set null,
  token_number integer not null check (token_number > 0),
  status text not null default 'waiting' check (status in ('waiting','called','served','skipped','cancelled')),
  display_name text not null, estimated_minutes integer not null check (estimated_minutes between 1 and 480),
  created_at timestamptz not null default now(), called_at timestamptz, completed_at timestamptz,
  unique (business_id,token_number)
);
create index if not exists queue_tokens_business_status_created_idx on public.queue_tokens(business_id,status,created_at);
create index if not exists queue_tokens_user_created_idx on public.queue_tokens(user_id,created_at desc);
create unique index if not exists queue_tokens_one_active_per_customer_business_idx on public.queue_tokens(business_id,user_id) where status in ('waiting','called');
create unique index if not exists queue_tokens_one_called_per_business_idx on public.queue_tokens(business_id) where status='called';

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  token_id uuid references public.queue_tokens(id) on delete cascade,
  kind text not null check (kind in ('joined','approaching','your_turn','cancelled')),
  title text not null, message text not null, created_at timestamptz not null default now(), read_at timestamptz,
  unique (token_id,kind)
);
create index if not exists notifications_user_unread_idx on public.notifications(user_id,created_at desc) where read_at is null;

create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,full_name) values (new.id,coalesce(new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'name',split_part(coalesce(new.email,new.phone,''),'@',1),''))
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users for each row execute function public.create_profile_for_new_user();

create or replace function public.prevent_role_self_change()
returns trigger language plpgsql set search_path=public as $$
begin
  if new.role is distinct from old.role and coalesce(current_setting('app.allow_profile_role_change',true),'false') <> 'true' then
    raise exception 'Use the business owner registration function to change this role.' using errcode='42501';
  end if;
  new.updated_at:=now(); return new;
end;
$$;
drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role before update on public.profiles for each row execute function public.prevent_role_self_change();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path=public as $$
begin new.updated_at:=now(); return new; end;
$$;
drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles for each row execute function public.touch_updated_at();
drop trigger if exists businesses_updated_at on public.businesses;
create trigger businesses_updated_at before update on public.businesses for each row execute function public.touch_updated_at();
drop trigger if exists queue_settings_updated_at on public.queue_settings;
create trigger queue_settings_updated_at before update on public.queue_settings for each row execute function public.touch_updated_at();
drop trigger if exists business_services_updated_at on public.business_services;
create trigger business_services_updated_at before update on public.business_services for each row execute function public.touch_updated_at();

create or replace function public.create_queue_settings_for_business()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.queue_settings(business_id) values(new.id) on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists businesses_create_queue_settings on public.businesses;
create trigger businesses_create_queue_settings after insert on public.businesses for each row execute function public.create_queue_settings_for_business();
