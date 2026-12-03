-- Routero: Supabase performance advisor findings that do not touch RLS, grants, functions or auth.
--   unindexed_foreign_keys: 30 foreign keys had no index that starts with their columns. Without one, every delete or key update on the
--     referenced row (a user, a company, a product, a plan, a legal text...) scans the whole referencing table, and joins on the column
--     cannot use an index. One plain btree index per foreign key, with the exact column order of the constraint.
--   no_primary_key: public.membresias has no primary key in the hosted database although the baseline schema declares
--     membresias_pkey (empresa_id, usuario_id). The key is added only when the table has none, so a database that already has it is untouched.
--     membresias_usuario_id_empresa_id_idx (usuario_id, empresa_id) WHERE activa stays: it serves the "my active memberships" lookups by user.
-- Plain CREATE INDEX (not CONCURRENTLY) because migrations run in a transaction; the tables are small. IF NOT EXISTS keeps it re-runnable.
-- Test: supabase/pruebas/pruebas_indices.sql.

create index if not exists empresas_creador_id_idx on public.empresas (creador_id);
create index if not exists legal_aceptaciones_empresa_id_idx on public.legal_aceptaciones (empresa_id);
create index if not exists legal_aceptaciones_privacidad_id_idx on public.legal_aceptaciones (privacidad_id);
create index if not exists legal_aceptaciones_terminos_id_idx on public.legal_aceptaciones (terminos_id);
create index if not exists lineas_venta_empresa_id_variante_id_idx on public.lineas_venta (empresa_id, variante_id);
create index if not exists movimientos_empresa_id_variante_id_idx on public.movimientos (empresa_id, variante_id);
create index if not exists movimientos_usuario_id_idx on public.movimientos (usuario_id);
create index if not exists pagos_anulado_por_idx on public.pagos (anulado_por);
create index if not exists pagos_usuario_id_idx on public.pagos (usuario_id);
create index if not exists rutas_chofer_id_idx on public.rutas (chofer_id);
create index if not exists rutas_empresa_id_camion_id_idx on public.rutas (empresa_id, camion_id);
create index if not exists variantes_empresa_id_producto_id_idx on public.variantes (empresa_id, producto_id);
create index if not exists ventas_anulada_por_idx on public.ventas (anulada_por);
create index if not exists ventas_creada_por_idx on public.ventas (creada_por);
create index if not exists ventas_empresa_id_cliente_id_idx on public.ventas (empresa_id, cliente_id);

create index if not exists auditoria_usuario_id_idx on routero_private.auditoria (usuario_id);
create index if not exists invitaciones_empresa_id_perfil_id_idx on routero_private.invitaciones (empresa_id, perfil_id);
create index if not exists legal_vigencia_cookies_id_idx on routero_private.legal_vigencia (cookies_id);
create index if not exists legal_vigencia_privacidad_id_idx on routero_private.legal_vigencia (privacidad_id);
create index if not exists legal_vigencia_reembolsos_id_idx on routero_private.legal_vigencia (reembolsos_id);
create index if not exists legal_vigencia_terminos_id_idx on routero_private.legal_vigencia (terminos_id);
create index if not exists ofertas_plan_id_idx on routero_private.ofertas (plan_id);
create index if not exists ofertas_canjeadas_empresa_id_idx on routero_private.ofertas_canjeadas (empresa_id);
create index if not exists operaciones_aplicadas_usuario_id_idx on routero_private.operaciones_aplicadas (usuario_id);
create index if not exists plan_historial_actor_idx on routero_private.plan_historial (actor);
create index if not exists suscripcion_dispositivos_usuario_id_idx on routero_private.suscripcion_dispositivos (usuario_id);
create index if not exists suscripcion_historial_actor_idx on routero_private.suscripcion_historial (actor);
create index if not exists suscripcion_pagos_actor_idx on routero_private.suscripcion_pagos (actor);
create index if not exists suscripciones_plan_id_idx on routero_private.suscripciones (plan_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.membresias'::regclass and contype = 'p') then
    alter table public.membresias add constraint membresias_pkey primary key (empresa_id, usuario_id);
  end if;
end $$;
