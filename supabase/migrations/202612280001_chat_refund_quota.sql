-- Devuelve un mensaje al tope diario cuando el proveedor de IA falla.
create or replace function public.chat_refund_quota()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sin sesión';
  end if;
  update public.chat_usage
     set count = greatest(count - 1, 0)
   where user_id = v_uid
     and day = (now() at time zone 'utc')::date;
end;
$$;
revoke all on function public.chat_refund_quota() from public, anon;
grant execute on function public.chat_refund_quota() to authenticated;
