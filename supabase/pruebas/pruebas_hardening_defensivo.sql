-- Routero: defensive payload-bloat CHECK constraints (migration 20261221000100).
-- Verifies that oversized JSONB `datos` / `marca` payloads and unbounded text columns are rejected by Postgres
-- with SQLSTATE 23514 (check_violation), while normal records and RLS InitPlan guarantees stay intact.
-- Run only against a disposable PostgreSQL (everything rolls back).
begin;

create function pg_temp.falla(q text, codigo text) returns void language plpgsql as $$
begin
  begin
    execute q;
    raise exception 'NO FALLO: %', left(q, 160);
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then
      raise exception 'Esperado %, recibido %: %', codigo, sqlstate, sqlerrm;
    end if;
  end;
end $$;

insert into auth.users(id, email) values
  ('a9900000-0000-4000-8000-000000000001', 'hardening1@test.invalid');

insert into public.empresas(id, nombre, creador_id) values
  ('e9900000-0000-4000-8000-000000000001', 'Hardening Co', 'a9900000-0000-4000-8000-000000000001');

-- 1. All 15 defensive CHECK constraints exist on public.*
do $$
declare
  total integer;
begin
  select count(*) into total
  from pg_constraint pc
  join pg_class cl on cl.oid = pc.conrelid
  join pg_namespace ns on ns.oid = cl.relnamespace
  where ns.nspname = 'public'
    and pc.contype = 'c'
    and pc.conname in (
      'empresas_nombre_max_check',
      'empresas_marca_max_check',
      'bases_datos_max_check',
      'camiones_datos_max_check',
      'clientes_datos_max_check',
      'config_datos_max_check',
      'productos_datos_max_check',
      'variantes_datos_max_check',
      'rutas_datos_max_check',
      'ventas_datos_max_check',
      'ventas_motivo_anulacion_max_check',
      'lineas_venta_datos_max_check',
      'movimientos_datos_max_check',
      'pagos_datos_max_check',
      'paradas_datos_max_check'
    );
  if total <> 15 then
    raise exception 'Expected 15 defensive constraints, found %', total;
  end if;
end $$;

-- 2. Verify no RLS policy in public schema calls bare auth.uid() outside a scalar subselect (InitPlan)
do $$
declare
  p record;
  limpio text;
begin
  for p in
    select tablename, policyname, coalesce(qual, '') as qual, coalesce(with_check, '') as wc
    from pg_policies
    where schemaname = 'public'
  loop
    limpio := replace(p.qual || ' ' || p.wc, '( SELECT auth.uid() AS uid)', '');
    if limpio like '%auth.uid()%' then
      raise exception 'Policy %.% calls bare auth.uid(): % / %', p.tablename, p.policyname, p.qual, p.wc;
    end if;
  end loop;
end $$;

-- 3. Oversized inserts/updates are rejected with 23514 (check_violation)
select pg_temp.falla(
  $q$update public.empresas set nombre = repeat('A', 121) where id = 'e9900000-0000-4000-8000-000000000001'$q$,
  '23514'
);
select pg_temp.falla(
  $q$update public.empresas set marca = jsonb_build_object('x', repeat('A', 140000)) where id = 'e9900000-0000-4000-8000-000000000001'$q$,
  '23514'
);
select pg_temp.falla(
  $q$insert into public.clientes(empresa_id, id, datos) values ('e9900000-0000-4000-8000-000000000001', 'c9900000-0000-4000-8000-000000000001', jsonb_build_object('n', repeat('x', 70000)))$q$,
  '23514'
);
select pg_temp.falla(
  $q$insert into public.productos(empresa_id, id, datos) values ('e9900000-0000-4000-8000-000000000001', 'd9900000-0000-4000-8000-000000000001', jsonb_build_object('n', repeat('x', 140000)))$q$,
  '23514'
);
select pg_temp.falla(
  $q$insert into public.config(empresa_id, id, datos) values ('e9900000-0000-4000-8000-000000000001', 'e9900000-0000-4000-8000-000000000001', jsonb_build_object('n', repeat('x', 270000)))$q$,
  '23514'
);
select pg_temp.falla(
  $q$insert into public.bases(empresa_id, id, datos) values ('e9900000-0000-4000-8000-000000000001', 'b9900000-0000-4000-8000-000000000001', jsonb_build_object('n', repeat('x', 40000)))$q$,
  '23514'
);
select pg_temp.falla(
  $q$insert into public.camiones(empresa_id, id, datos) values ('e9900000-0000-4000-8000-000000000001', 'f9900000-0000-4000-8000-000000000001', jsonb_build_object('n', repeat('x', 40000)))$q$,
  '23514'
);

-- 4. Normal-sized inserts succeed; ventas.motivo_anulacion > 500 rejected
insert into public.clientes(empresa_id, id, datos) values
  ('e9900000-0000-4000-8000-000000000001', 'c9900000-0000-4000-8000-000000000002', '{"nombre":"Bodega Norte"}'::jsonb);

select pg_temp.falla(
  $q$insert into public.ventas(empresa_id, id, cliente_id, motivo_anulacion) values ('e9900000-0000-4000-8000-000000000001', '09900000-0000-4000-8000-000000000001', 'c9900000-0000-4000-8000-000000000002', repeat('m', 501))$q$,
  '23514'
);

insert into public.ventas(empresa_id, id, cliente_id, datos, motivo_anulacion) values
  ('e9900000-0000-4000-8000-000000000001', '09900000-0000-4000-8000-000000000002', 'c9900000-0000-4000-8000-000000000002', '{"nota":"ok"}'::jsonb, 'duplicada');

rollback;
