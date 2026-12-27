-- Contador de pasos: un registro por usuario y día. Aditivo; no toca tablas existentes.
create table if not exists public.daily_steps (
  user_id    uuid        not null references auth.users(id) on delete cascade,
  day        date        not null,
  steps      integer     not null check (steps between 0 and 200000),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.daily_steps enable row level security;

revoke all on public.daily_steps from anon;
grant select, insert, update, delete on public.daily_steps to authenticated;

create policy "daily_steps_select_own" on public.daily_steps
  for select to authenticated using (user_id = (select auth.uid()));
create policy "daily_steps_insert_own" on public.daily_steps
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "daily_steps_update_own" on public.daily_steps
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "daily_steps_delete_own" on public.daily_steps
  for delete to authenticated using (user_id = (select auth.uid()));
