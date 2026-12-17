-- Routero: the deletion worker's token has ONE source of truth, the Vault secret routero_borrado_worker.
-- Before: the database sent the Vault value in x-routero-worker and the eliminar-cuenta Edge Function compared it with its own
-- secret ROUTERO_BORRADO_WORKER_TOKEN. Two copies of one value had to be kept equal by hand; on routero-pruebas they were not, so
-- every request got 403 "Sin permiso" and deletions stayed 'pendiente' (tester, Dec 16).
-- Now: the function asks the database (service_role only) whether the header matches Vault. The Edge secret
-- ROUTERO_BORRADO_WORKER_TOKEN is no longer read and can be removed from the project.
-- The comparison is between SHA-256 hashes, so its time does not depend on how much of the secret matches (audit S-11).
-- Test: supabase/pruebas/pruebas_borrado_evento.sql; app/pruebas/prueba_eliminar_cuenta.js (handler).
begin;

create or replace function public.routero_borrado_worker_valido(p_token text) returns boolean
language plpgsql stable security definer set search_path to '' as $$
declare v text;
begin
  select decrypted_secret into v from vault.decrypted_secrets where name = 'routero_borrado_worker';
  if coalesce(v, '') = '' or coalesce(p_token, '') = '' then return false; end if;
  return sha256(convert_to(p_token, 'UTF8')) = sha256(convert_to(v, 'UTF8'));
end $$;

revoke all on function public.routero_borrado_worker_valido(text) from public, anon, authenticated;
grant execute on function public.routero_borrado_worker_valido(text) to service_role;

commit;
