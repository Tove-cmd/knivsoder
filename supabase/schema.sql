-- Knivsöder: databas. Kör hela filen i Supabase > SQL Editor. Går att köra igen utan att något försvinner.

create table if not exists public.docs(
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  col text not null check(col in('recipes','books','shopping','links','glossary')),
  id text not null check(char_length(id) between 1 and 80),
  data jsonb not null check(jsonb_typeof(data)='object' and pg_column_size(data)<400000),
  updated_at timestamptz not null default now(),
  primary key(user_id,col,id)
);
alter table public.docs enable row level security;
revoke all on public.docs from anon,authenticated;
grant select,insert,update,delete on public.docs to authenticated;
drop policy if exists "bara egna" on public.docs;
create policy "bara egna" on public.docs for all to authenticated
  using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

-- Ändrar bara de fält som skickas, så att två enheter inte skriver över varandra.
create or replace function public.doc_patch(p_col text,p_id text,p_data jsonb) returns boolean
language sql security invoker set search_path='' as $$
  with u as(update public.docs set data=data||p_data,updated_at=now()
    where user_id=(select auth.uid()) and col=p_col and id=p_id returning 1)
  select exists(select 1 from u);
$$;
revoke all on function public.doc_patch(text,text,jsonb) from public,anon;
grant execute on function public.doc_patch(text,text,jsonb) to authenticated;

-- Räknare för importtaket. Bara servern kommer åt den.
create table if not exists public.usage(
  user_id uuid not null references auth.users(id) on delete cascade,
  month date not null, kind text not null, n int not null default 0,
  primary key(user_id,month,kind)
);
alter table public.usage enable row level security;
revoke all on public.usage from anon,authenticated;
grant select,insert,update,delete on public.usage to service_role;
grant select,insert,update,delete on public.docs to service_role;

create or replace function public.take(p_user uuid,p_kind text,p_max int,p_total int) returns text
language plpgsql security definer set search_path='' as $$
declare m date:=date_trunc('month',now() at time zone 'Europe/Stockholm')::date;
begin
  perform pg_advisory_xact_lock(hashtext('knivsoder-usage'));
  if coalesce((select sum(n) from public.usage where month=m and kind=p_kind),0)>=p_total then return 'total'; end if;
  if coalesce((select n from public.usage where month=m and kind=p_kind and user_id=p_user),0)>=p_max then return 'user'; end if;
  insert into public.usage as u(user_id,month,kind,n) values(p_user,m,p_kind,1)
    on conflict(user_id,month,kind) do update set n=u.n+1;
  return 'ok';
end $$;
create or replace function public.give_back(p_user uuid,p_kind text) returns void
language sql security definer set search_path='' as $$
  update public.usage set n=greatest(n-1,0) where user_id=p_user and kind=p_kind
    and month=date_trunc('month',now() at time zone 'Europe/Stockholm')::date;
$$;
revoke all on function public.take(uuid,text,int,int) from public,anon,authenticated;
revoke all on function public.give_back(uuid,text) from public,anon,authenticated;
grant execute on function public.take(uuid,text,int,int) to service_role;
grant execute on function public.give_back(uuid,text) to service_role;

-- Privat bildlagring: var och en har sin egen mapp.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('bilder','bilder',false,10485760,array['image/jpeg','image/png','image/webp'])
  on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "bilder: läsa egna" on storage.objects;
drop policy if exists "bilder: lägga till egna" on storage.objects;
drop policy if exists "bilder: ta bort egna" on storage.objects;
create policy "bilder: läsa egna" on storage.objects for select to authenticated
  using(bucket_id='bilder' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "bilder: lägga till egna" on storage.objects for insert to authenticated
  with check(bucket_id='bilder' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "bilder: ta bort egna" on storage.objects for delete to authenticated
  using(bucket_id='bilder' and (storage.foldername(name))[1]=(select auth.uid())::text);
