-- Key layout change: on 16 tenant tables the primary key goes from (empresa_id, id) to (id), and (empresa_id, id) becomes a named
-- unique constraint <table>_empresa_id_id_key. The composite foreign keys keep pointing at (empresa_id, id) (now backed by the unique
-- constraint), so tenant isolation, functions and "on conflict (empresa_id, id)" are unchanged.
-- Use: (1) upgrade path for a database built from the 40 original migrations; (2) verificar_esquema.sh applies it on top of them so the
-- proof compares "originals + this delta" with the consolidated file. Needs id to be unique across tenants (true for uuid ids).
begin;
do $$
declare
  t text; fk record;
  tablas text[] := array['public.bases','public.camiones','public.clientes','public.config','public.lineas_venta','public.movimientos','public.pagos',
    'public.paradas','public.perfiles','public.productos','public.rutas','public.variantes','public.ventas',
    'routero_private.auditoria','routero_private.invitaciones','routero_private.suscripcion_pagos'];
begin
  create temp table _fks on commit drop as
    select c.conrelid::regclass::text as tabla, c.conname, pg_get_constraintdef(c.oid) as def
    from pg_constraint c where c.contype = 'f' and c.confrelid = any (select to_regclass(x) from unnest(tablas) x) and array_length(c.confkey, 1) = 2;
  for fk in select * from _fks loop execute format('alter table %s drop constraint %I', fk.tabla, fk.conname); end loop;
  foreach t in array tablas loop
    execute format('alter table %s drop constraint %I', t, split_part(t, '.', 2) || '_pkey');
    execute format('alter table %s add constraint %I primary key (id)', t, split_part(t, '.', 2) || '_pkey');
    execute format('alter table %s add constraint %I unique (empresa_id, id)', t, split_part(t, '.', 2) || '_empresa_id_id_key');
  end loop;
  for fk in select * from _fks loop execute format('alter table %s add constraint %I %s', fk.tabla, fk.conname, fk.def); end loop;
end $$;
commit;
