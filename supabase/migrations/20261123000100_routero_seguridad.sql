-- Routero · Revisión de seguridad del 23 nov 2026 (auditoria/SEGURIDAD_2026-11-23.md). Solo Routero; nunca al proyecto del piloto.
-- No edita migraciones anteriores.
--
-- Hallazgo S-02: routero_contadores_iniciar (20261118000200) escribe en routero_private.contadores y routero_private.auditoria, dos tablas
-- que NO tienen el disparador plan_guard de 20261121000600. Resultado: una empresa suspendida, cancelada o vencida (solo lectura) podía
-- seguir cambiando su numeración de tickets y recibos, y un miembro de una empresa fuera del plan podía hacerlo sin pasar por el límite
-- de dispositivos. Se envuelve la función vigente (no se copia): primero el permiso de siempre, luego el estado del plan; service_role
-- (el administrador, sin sesión de usuario) sigue pudiendo fijar contadores en cualquier empresa.
begin;

alter function routero_private.contadores_iniciar(uuid,bigint,bigint) rename to contadores_iniciar_sin_plan;

create function routero_private.contadores_iniciar(p_empresa uuid, p_proximo_ticket bigint, p_proximo_recibo bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('role', true) is distinct from 'service_role' then
    -- El permiso va primero: quien no es miembro recibe 42501 y no deja ninguna fila (ni cupo de dispositivo) en la empresa ajena.
    perform routero_private.exigir_permiso(p_empresa, 'config:numeracion');
    perform routero_private.comprobar_suscripcion(p_empresa);   -- P0402 si la empresa está en solo lectura o sin cupo
  end if;
  return routero_private.contadores_iniciar_sin_plan(p_empresa, p_proximo_ticket, p_proximo_recibo);
end $$;

-- Lo que la función original tenía abierto (authenticated y service_role) pasa a la envoltura; la interna solo la llama la envoltura.
revoke all on function routero_private.contadores_iniciar_sin_plan(uuid,bigint,bigint) from public, anon, authenticated, service_role;
revoke all on function routero_private.contadores_iniciar(uuid,bigint,bigint) from public, anon;
grant execute on function routero_private.contadores_iniciar(uuid,bigint,bigint) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function routero_private.contadores_iniciar(uuid,bigint,bigint) to service_role;
  end if;
end $$;

commit;
