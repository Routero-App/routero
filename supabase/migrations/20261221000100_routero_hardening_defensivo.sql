-- Routero: additive defensive hardening migration (DoS / payload-bloat bounds).
-- Adds strict byte-length CHECK constraints on JSONB `datos` / `marca` columns and unbounded text columns
-- across tenant business tables. Limits sit comfortably above every legitimate domain cap (e.g. 60 KB inline
-- photos on productos/variantes, 200 KB delivery signature on paradas, custom fields on config) while blocking
-- multi-megabyte blob insertion attempts directly at the database engine layer.
-- Test: supabase/pruebas/pruebas_hardening_defensivo.sql (disposable PostgreSQL only).

do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('empresas',     'empresas_nombre_max_check',          'char_length(btrim(nombre)) <= 120'),
      ('empresas',     'empresas_marca_max_check',           'octet_length(marca::text) <= 131072'),
      ('bases',        'bases_datos_max_check',              'octet_length(datos::text) <= 32768'),
      ('camiones',     'camiones_datos_max_check',           'octet_length(datos::text) <= 32768'),
      ('clientes',     'clientes_datos_max_check',           'octet_length(datos::text) <= 65536'),
      ('config',       'config_datos_max_check',             'octet_length(datos::text) <= 262144'),
      ('productos',    'productos_datos_max_check',          'octet_length(datos::text) <= 131072'),
      ('variantes',    'variantes_datos_max_check',          'octet_length(datos::text) <= 131072'),
      ('rutas',        'rutas_datos_max_check',              'octet_length(datos::text) <= 65536'),
      ('ventas',       'ventas_datos_max_check',             'octet_length(datos::text) <= 65536'),
      ('ventas',       'ventas_motivo_anulacion_max_check',  'motivo_anulacion is null or char_length(motivo_anulacion) <= 500'),
      ('lineas_venta', 'lineas_venta_datos_max_check',       'octet_length(datos::text) <= 32768'),
      ('movimientos',  'movimientos_datos_max_check',        'octet_length(datos::text) <= 32768'),
      ('pagos',        'pagos_datos_max_check',              'octet_length(datos::text) <= 32768'),
      ('paradas',      'paradas_datos_max_check',            'octet_length(datos::text) <= 262144')
    ) as t(tabla, nombre, expr)
  loop
    if not exists (
      select 1
      from pg_constraint pc
      join pg_class cl on cl.oid = pc.conrelid
      join pg_namespace ns on ns.oid = cl.relnamespace
      where ns.nspname = 'public'
        and cl.relname = c.tabla
        and pc.conname = c.nombre
    ) then
      execute format(
        'alter table public.%I add constraint %I check (%s)',
        c.tabla, c.nombre, c.expr
      );
    end if;
  end loop;
end $$;
