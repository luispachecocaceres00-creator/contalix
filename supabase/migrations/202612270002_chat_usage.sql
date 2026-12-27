-- Tope diario de mensajes del chat por usuario (control de gasto).
create table if not exists public.chat_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  count   integer not null default 0,
  primary key (user_id, day)
);

alter table public.chat_usage enable row level security;
revoke all on public.chat_usage from anon, authenticated;

-- Suma un mensaje al día del usuario que llama; devuelve false si ya llegó al
-- límite. Solo se puede ejecutar con sesión iniciada.
create or replace function public.chat_use_quota(p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then
    raise exception 'sin sesión';
  end if;
  if p_limit is null or p_limit < 1 then
    raise exception 'límite inválido';
  end if;
  insert into public.chat_usage as u (user_id, day, count)
  values (v_uid, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day)
  do update set count = u.count + 1
  where u.count < p_limit
  returning u.count into v_count;
  return v_count is not null;
end;
$$;

revoke all on function public.chat_use_quota(integer) from public, anon;
grant execute on function public.chat_use_quota(integer) to authenticated;
