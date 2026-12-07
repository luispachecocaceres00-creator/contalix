-- Ejecutar una vez en Supabase: SQL Editor -> pegar -> Run.
-- Permite que cada usuario elimine SOLO su propia cuenta.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Importante: toda tabla futura con datos del usuario debe declarar
--   user_id uuid references auth.users(id) on delete cascade
-- para que sus datos se borren junto con la cuenta.
