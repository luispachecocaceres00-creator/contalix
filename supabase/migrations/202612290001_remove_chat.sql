-- Elimina el chat con IA: funciones de cuota y tabla de uso.
drop function if exists public.chat_refund_quota();
drop function if exists public.chat_use_quota(integer);
drop table if exists public.chat_usage;
