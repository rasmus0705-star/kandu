-- Kandu: manuel godkendelse af nye oprettere
create table if not exists public.kandu_account_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists public.kandu_account_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  email text not null unique check (char_length(email) between 3 and 200),
  created_at timestamptz not null default now(),
  link_issued_at timestamptz
);

alter table public.kandu_account_admins enable row level security;
alter table public.kandu_account_requests enable row level security;

revoke all on public.kandu_account_admins, public.kandu_account_requests from public, anon, authenticated;
grant select on public.kandu_account_admins to service_role;
grant select, update on public.kandu_account_requests to service_role;
grant select on public.kandu_account_requests to authenticated;

create or replace function public.kandu_is_account_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.kandu_account_admins where user_id = (select auth.uid())
  );
$$;

revoke all on function public.kandu_is_account_admin() from public, anon;
grant execute on function public.kandu_is_account_admin() to authenticated;

drop policy if exists kandu_account_requests_admin on public.kandu_account_requests;
create policy kandu_account_requests_admin on public.kandu_account_requests
  for select to authenticated using ((select public.kandu_is_account_admin()));

create or replace function public.kandu_request_account(p_name text, p_email text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if char_length(v_name) not between 1 and 60 or
     char_length(v_email) not between 3 and 200 or
     v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Skriv et navn og en gyldig e-mailadresse';
  end if;

  insert into public.kandu_account_requests (name, email) values (v_name, v_email)
  on conflict (email) do nothing;
end;
$$;

revoke all on function public.kandu_request_account(text, text) from public;
grant execute on function public.kandu_request_account(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
