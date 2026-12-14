-- FAST PRINT PORTAL database. Run once in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles(
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  shop_name text not null default '',
  mobile text not null default '',
  role text not null default 'retailer' check(role in ('admin','retailer')),
  status text not null default 'pending' check(status in ('pending','active','inactive')),
  created_at timestamptz not null default now()
);

create table if not exists public.wallets(
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance numeric(12,2) not null default 0 check(balance>=0),
  updated_at timestamptz not null default now()
);

create table if not exists public.services(
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  price numeric(10,2) not null default 0 check(price>=0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.settings(
  key text primary key,
  value text not null default ''
);

create table if not exists public.recharge_requests(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  amount numeric(12,2) not null check(amount>=10),
  utr text not null unique,
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.orders(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  service_id uuid references public.services(id),
  service_name text not null,
  customer_name text not null,
  amount numeric(12,2) not null,
  status text not null default 'received',
  created_at timestamptz not null default now()
);

create table if not exists public.wallet_transactions(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  amount numeric(12,2) not null,
  kind text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Admin check helper
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles where id=auth.uid() and role='admin');
$$;

-- Auto create profile & wallet on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,full_name,shop_name,mobile)
  values(
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name',''),
    coalesce(new.raw_user_meta_data->>'shop_name',''),
    coalesce(new.raw_user_meta_data->>'mobile','')
  );
  insert into public.wallets(user_id,balance) values(new.id,0);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

-- Admin RPCs
create or replace function public.admin_set_retailer_status(p_user_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  if p_status not in ('active','inactive','pending') then raise exception 'Invalid status'; end if;
  update public.profiles set status=p_status where id=p_user_id and role='retailer';
end;
$$;

create or replace function public.admin_approve_recharge(p_request_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare r public.recharge_requests%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  select * into r from public.recharge_requests where id=p_request_id for update;
  if not found or r.status<>'pending' then raise exception 'Request not pending'; end if;
  update public.wallets set balance=balance+r.amount,updated_at=now() where user_id=r.user_id;
  update public.recharge_requests set status='approved',reviewed_at=now() where id=p_request_id;
  insert into public.wallet_transactions(user_id,amount,kind,note) values(r.user_id,r.amount,'credit','UPI recharge approved');
end;
$$;

create or replace function public.admin_reject_recharge(p_request_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  update public.recharge_requests set status='rejected',reviewed_at=now() where id=p_request_id and status='pending';
end;
$$;

-- Order creation RPC
create or replace function public.create_service_order(p_service_id uuid,p_customer_name text)
returns uuid language plpgsql security definer set search_path=public as $$
declare s public.services%rowtype; new_id uuid;
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and status='active') and not public.is_admin() then
    raise exception 'Retailer approval pending';
  end if;
  select * into s from public.services where id=p_service_id and active=true;
  if not found then raise exception 'Service unavailable'; end if;
  update public.wallets set balance=balance-s.price,updated_at=now() where user_id=auth.uid() and balance>=s.price;
  if not found then raise exception 'Insufficient wallet balance'; end if;
  insert into public.orders(user_id,service_id,service_name,customer_name,amount) values(auth.uid(),s.id,s.name,p_customer_name,s.price) returning id into new_id;
  insert into public.wallet_transactions(user_id,amount,kind,note) values(auth.uid(),-s.price,'debit','Order: '||s.name);
  return new_id;
end;
$$;

-- Enable RLS
alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.services enable row level security;
alter table public.settings enable row level security;
alter table public.recharge_requests enable row level security;
alter table public.orders enable row level security;
alter table public.wallet_transactions enable row level security;

-- RLS Policies
create policy "profile own or admin read" on public.profiles for select to authenticated using(id=auth.uid() or public.is_admin());
create policy "profile admin update" on public.profiles for update to authenticated using(public.is_admin()) with check(public.is_admin());

create policy "wallet own or admin read" on public.wallets for select to authenticated using(user_id=auth.uid() or public.is_admin());

create policy "services read" on public.services for select to authenticated using(active or public.is_admin());
create policy "services admin all" on public.services for all to authenticated using(public.is_admin()) with check(public.is_admin());

create policy "settings read" on public.settings for select to authenticated using(true);
create policy "settings admin all" on public.settings for all to authenticated using(public.is_admin()) with check(public.is_admin());

create policy "recharge own or admin read" on public.recharge_requests for select to authenticated using(user_id=auth.uid() or public.is_admin());
create policy "recharge own insert" on public.recharge_requests for insert to authenticated with check(user_id=auth.uid());

create policy "orders own or admin read" on public.orders for select to authenticated using(user_id=auth.uid() or public.is_admin());
create policy "orders admin update" on public.orders for update to authenticated using(public.is_admin());

create policy "tx own or admin read" on public.wallet_transactions for select to authenticated using(user_id=auth.uid() or public.is_admin());