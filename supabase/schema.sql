-- Ejecutar en Supabase: SQL Editor -> pegar -> Run. (Sin probar contra una base real.)

create table if not exists public.profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  age        smallint     not null check (age between 18 and 100),
  sex        text         not null check (sex in ('male', 'female')),
  weight_kg  numeric(5,1) not null check (weight_kg between 30 and 300),
  height_cm  numeric(4,1) not null check (height_cm between 120 and 230),
  activity   text         not null check (activity in ('sedentary','light','moderate','high')),
  updated_at timestamptz  not null default now()
);

-- Seguridad a nivel de fila: sin políticas, nadie accede.
alter table public.profiles enable row level security;

revoke all on public.profiles from anon;
grant select, insert, update, delete on public.profiles to authenticated;

create policy "profiles_select_own" on public.profiles
  for select to authenticated using (user_id = (select auth.uid()));
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using (user_id = (select auth.uid()));
