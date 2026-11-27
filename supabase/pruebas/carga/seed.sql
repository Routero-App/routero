-- Load-test seed for Routero (LOCAL throwaway PostgreSQL only; never a hosted project).
-- Creates schema "carga" with helper tables (who is who, for the load driver) and function carga.sembrar_empresa(),
-- which builds one company with a realistic history in bulk (generate_series), as superuser.
--
-- How the data stays valid without the per-row triggers:
--   * empresas / membresias / auth users go in with triggers ON (default profiles, subscription row, revision bump).
--   * the big tables (clientes, productos, variantes, camiones, ventas, lineas_venta, pagos, movimientos, rutas, paradas,
--     operaciones_aplicadas) go in with session_replication_role = replica (no triggers, no FK triggers) for speed, so this
--     file does by hand what the triggers would do: every row gets a unique, increasing per-company revision (marcar_revision),
--     routero_senal.revision ends at the highest one, the counters (routero_private.contadores) end at the highest
--     ticket / receipt, totals = sum of lines, pagado = sum of valid payments, one 'venta' stock movement per line and a
--     reversal ('anulacion', revierte_id) for each voided sale, every FK target exists. carga.verificar() checks it afterwards.
--   * the subscription is moved to plan 'pro' (no user/device limit), estado 'activa', so plan checks pass as for a paying company.
-- The RPCs are never bypassed in the measured workload: this is only the starting history.

create schema if not exists carga;
create table if not exists carga.empresas (empresa_id uuid primary key, etiqueta text not null, tamano text not null,
  usuarios int, clientes int, variantes int, ventas int, meses int);
create table if not exists carga.personas (empresa_id uuid not null, usuario_id uuid not null, rol text not null,
  camion_id uuid, n int not null, primary key (empresa_id, usuario_id));
create table if not exists carga.clientes (empresa_id uuid not null, n int not null, id uuid not null, primary key (empresa_id, n));
create table if not exists carga.variantes (empresa_id uuid not null, n int not null, id uuid not null, precio bigint not null,
  primary key (empresa_id, n));

create or replace function carga.sembrar_empresa(p_etiqueta text, p_tamano text, p_usuarios int, p_clientes int, p_variantes int,
  p_ventas int, p_meses int) returns uuid language plpgsql set search_path to '' as $$
declare
  e uuid := gen_random_uuid(); v_rev bigint; v_n_chofer int; v_n_desp int; v_n_vend int; v_dias int := p_meses * 30;
  v_cli uuid[]; v_var uuid[]; v_pre bigint[]; v_vend uuid[]; v_chof uuid[]; v_cam uuid[]; v_ncli int; v_nvar int;
begin
  -- run it with PGOPTIONS='-c statement_timeout=0' (the large company takes minutes)
  -- roles: 1 owner, ~5% dispatch (at least 1 when >= 10 users), ~20% drivers (at least 1), the rest sellers
  v_n_chofer := greatest(1, round(p_usuarios * 0.2)::int);
  v_n_desp := case when p_usuarios >= 10 then greatest(1, round(p_usuarios * 0.05)::int) else 0 end;
  v_n_vend := p_usuarios - 1 - v_n_chofer - v_n_desp;

  perform set_config('session_replication_role', 'origin', true);
  insert into public.empresas(id, nombre) values (e, 'PRUEBA-CARGA ' || p_etiqueta);          -- triggers: 4 default profiles + subscription
  update routero_private.suscripciones set plan_id = 'pro', estado = 'activa', fin_prueba = null,
    proximo_cobro = now() + interval '1 year' where empresa_id = e;
  insert into carga.empresas values (e, p_etiqueta, p_tamano, p_usuarios, p_clientes, p_variantes, p_ventas, p_meses);

  -- people (auth users without the legal trigger: legal_vigencia is disabled in this schema anyway)
  perform set_config('session_replication_role', 'replica', true);
  insert into carga.personas(empresa_id, usuario_id, rol, n)
    select e, gen_random_uuid(), case when g = 1 then 'dueno' when g <= 1 + v_n_desp then 'despacho'
                                      when g <= 1 + v_n_desp + v_n_vend then 'vendedor' else 'chofer' end, g
    from generate_series(1, p_usuarios) g;
  insert into auth.users(id, email) select usuario_id, 'u' || n || '.' || replace(e::text, '-', '') || '@load.test'
    from carga.personas where empresa_id = e;
  perform set_config('session_replication_role', 'origin', true);
  insert into public.membresias(empresa_id, usuario_id, rol) select e, usuario_id, rol from carga.personas where empresa_id = e order by n;
  update public.empresas set creador_id = (select usuario_id from carga.personas where empresa_id = e and n = 1) where id = e;

  perform set_config('session_replication_role', 'replica', true);
  select revision into v_rev from public.routero_senal where empresa_id = e;
  v_rev := coalesce(v_rev, 0);

  insert into public.config(empresa_id, id, datos, revision) values (e, e, '{"zona_horaria":"America/New_York"}', v_rev + 1);
  v_rev := v_rev + 1;

  -- trucks: one per driver
  update carga.personas set camion_id = gen_random_uuid() where empresa_id = e and rol = 'chofer';
  insert into public.camiones(empresa_id, id, datos, revision)
    select e, camion_id, jsonb_build_object('nombre', 'Truck ' || n, 'activo', true, 'chofer_id', usuario_id), v_rev + row_number() over (order by n)
    from carga.personas where empresa_id = e and rol = 'chofer';
  v_rev := v_rev + v_n_chofer;

  -- customers (10% with 3 special prices are added after the variants exist)
  insert into carga.clientes select e, g, gen_random_uuid() from generate_series(1, p_clientes) g;
  insert into public.clientes(empresa_id, id, datos, revision)
    select e, c.id, jsonb_build_object('nombre', 'Customer ' || c.n, 'telefono', '555-' || lpad(c.n::text, 4, '0'),
      'direccion', c.n || ' Main St', 'zona', 'Z' || (c.n % 12), 'activo', true, 'limite_credito', 50000), v_rev + c.n
    from carga.clientes c where c.empresa_id = e;
  v_rev := v_rev + p_clientes;

  -- catalogue: one product per 3 variants
  insert into carga.variantes select e, g, gen_random_uuid(), 100 + (hashint4(g) & 4095)::bigint from generate_series(1, p_variantes) g;
  insert into public.productos(empresa_id, id, datos, revision)
    select e, (md5(e::text || 'p' || ((v.n - 1) / 3))::uuid), jsonb_build_object('nombre', 'Product ' || ((v.n - 1) / 3), 'activo', true,
      'categoria', 'Cat ' || (((v.n - 1) / 3) % 20)), v_rev + v.n
    from carga.variantes v where v.empresa_id = e and (v.n - 1) % 3 = 0;
  v_rev := v_rev + p_variantes;
  insert into public.variantes(empresa_id, id, producto_id, datos, precio_centavos, revision)
    select e, v.id, md5(e::text || 'p' || ((v.n - 1) / 3))::uuid,
      jsonb_build_object('nombre', 'Variant ' || v.n, 'sku', 'SKU' || v.n, 'unidades', 12, 'activo', true), v.precio, v_rev + v.n
    from carga.variantes v where v.empresa_id = e;
  v_rev := v_rev + p_variantes;
  update public.clientes c set datos = c.datos || jsonb_build_object('precios_especiales', jsonb_build_object(
      (select id from carga.variantes where empresa_id = e and n = 1 + (hashint4(k.n) & 2147483647) % p_variantes)::text, 99))
    from carga.clientes k where k.empresa_id = e and c.empresa_id = e and c.id = k.id and k.n % 10 = 0;

  select array_agg(id order by n) into v_cli from carga.clientes where empresa_id = e;
  select array_agg(id order by n), array_agg(precio order by n) into v_var, v_pre from carga.variantes where empresa_id = e;
  select array_agg(usuario_id order by n) into v_vend from carga.personas where empresa_id = e and rol in ('vendedor', 'despacho', 'dueno');
  select array_agg(usuario_id order by n), array_agg(camion_id order by n) into v_chof, v_cam from carga.personas where empresa_id = e and rol = 'chofer';
  v_ncli := array_length(v_cli, 1); v_nvar := array_length(v_var, 1);

  -- opening stock: one 'entrada' per variant, at the start of the history
  insert into public.movimientos(empresa_id, id, variante_id, unidades, tipo, usuario_id, creado_en, datos, revision)
    select e, gen_random_uuid(), v_var[g], 1000000, 'entrada', v_vend[1], now() - make_interval(days => v_dias + 1), '{}', v_rev + g
    from generate_series(1, v_nvar) g;
  v_rev := v_rev + v_nvar;

  -- sales, oldest first; ticket = order. ~1% voided; payment state depends on age
  create temp table t_v on commit drop as
    select g as k, gen_random_uuid() as id, v_cli[1 + (hashint4(g * 7 + 1) & 2147483647) % v_ncli] as cliente,
           v_vend[1 + (hashint4(g * 7 + 2) & 2147483647) % array_length(v_vend, 1)] as vendedor,
           now() - make_interval(secs => (v_dias * 86400.0) * (1 - g::float8 / p_ventas)) as creada,
           case when (hashint4(g * 7 + 4) & 2147483647) % 1000 < 10 then 1 else 3 + (hashint4(g * 7 + 3) & 2147483647) % 6 end as nl,
           (hashint4(g * 7 + 4) & 2147483647) % 1000 as dado
    from generate_series(1, p_ventas) g;
  -- (voided sales get a single line, so one reversal movement each keeps one revision per row)
  create temp table t_l on commit drop as
    select v.k, v.id as venta_id, gen_random_uuid() as id, j as orden,
           1 + (hashint4(v.k * 31 + j) & 2147483647) % v_nvar as vi,
           1 + (hashint4(v.k * 37 + j) & 2147483647) % 12 as cantidad
    from t_v v cross join lateral generate_series(1, v.nl) j;
  create temp table t_tot on commit drop as
    select v.k, v.id, v.cliente, v.vendedor, v.creada, sum(l.cantidad * v_pre[l.vi])::bigint as total,
      case when v.dado < 10 then 'anulada' else 'activa' end as estado,
      case when v.dado < 10 then 0::bigint
           when v.creada < now() - interval '45 days' and v.dado < 960 then sum(l.cantidad * v_pre[l.vi])::bigint
           when v.creada < now() - interval '45 days' then 0
           when v.dado < 500 then sum(l.cantidad * v_pre[l.vi])::bigint
           when v.dado < 700 then (sum(l.cantidad * v_pre[l.vi]) / 2)::bigint
           else 0 end as pagado
    from t_v v join t_l l on l.k = v.k group by v.k, v.id, v.cliente, v.vendedor, v.creada, v.dado;
  create index on t_l (k); create index on t_tot (k); analyze t_v; analyze t_l; analyze t_tot;

  insert into public.ventas(empresa_id, id, datos, cliente_id, ticket, estado, subtotal_centavos, total_centavos, pagado_centavos,
                            creada_por, creada_en, anulada_en, anulada_por, motivo_anulacion, revision)
    select e, t.id, jsonb_build_object('fecha', t.creada, 'cliente', 'Customer', 'vendedor', 'Seller', 'iva', 0, 'sodaTax', 0, 'otrosCargos', 0,
             'descuentoModo', 'monto', 'descuentoValor', 0, 'notas', '', 'precio_especial_aplicado', false, 'cambio_manual_precio', false,
             'precio_sin_lista', false),
           t.cliente, t.k, t.estado, t.total, t.total, t.pagado, t.vendedor, t.creada,
           case when t.estado = 'anulada' then t.creada + interval '1 hour' end, case when t.estado = 'anulada' then t.vendedor end,
           case when t.estado = 'anulada' then 'load test void' end, v_rev + t.k * 20
    from t_tot t;
  -- revisions: sale k owns the block (v_rev + k*20 .. v_rev + k*20 + 19): sale, its lines (+1..+8), movements (+9..), payment (+19)
  insert into public.lineas_venta(empresa_id, id, datos, venta_id, variante_id, cantidad, precio_centavos, precio_lista_centavos, revision)
    select e, l.id, jsonb_build_object('productoId', 'p', 'descripcion', 'Variant ' || l.vi, 'unidades', 12, 'aplicaSodaTax', false,
             'especial', false, 'sku', 'SKU' || l.vi, 'origen_precio', 'lista', 'precio_especial_centavos', null),
           l.venta_id, v_var[l.vi], l.cantidad, v_pre[l.vi], v_pre[l.vi], v_rev + l.k * 20 + l.orden
    from t_l l;
  insert into public.movimientos(empresa_id, id, variante_id, unidades, tipo, venta_id, usuario_id, creado_en, datos, revision)
    select e, md5(l.id::text || 'm')::uuid, v_var[l.vi], -l.cantidad, 'venta', l.venta_id, t.vendedor, t.creada,
           jsonb_build_object('linea_id', l.id, 'ticket', l.k), v_rev + l.k * 20 + 8 + l.orden
    from t_l l join t_tot t on t.k = l.k;
  insert into public.movimientos(empresa_id, id, variante_id, unidades, tipo, venta_id, revierte_id, usuario_id, creado_en, datos, revision)
    select e, md5(l.id::text || 'a')::uuid, v_var[l.vi], l.cantidad, 'anulacion', l.venta_id, md5(l.id::text || 'm')::uuid, t.vendedor,
           t.creada + interval '1 hour', jsonb_build_object('linea_id', l.id, 'ticket', l.k), v_rev + l.k * 20 + 16 + least(l.orden, 3)
    from t_l l join t_tot t on t.k = l.k where t.estado = 'anulada';
  insert into public.pagos(empresa_id, id, datos, venta_id, monto_centavos, recibo, usuario_id, creado_en, revision)
    select e, md5(t.id::text || 'pg')::uuid, jsonb_build_object('metodo', 'efectivo', 'referencia', '', 'vendedor', 'Seller', 'fecha', t.creada),
           t.id, t.pagado, row_number() over (order by t.k), t.vendedor, t.creada + interval '2 hours', v_rev + t.k * 20 + 19
    from t_tot t where t.pagado > 0;
  -- the op log the RPCs would have written (reclamar_op): one per sale, with a request of realistic size
  insert into routero_private.operaciones_aplicadas(empresa_id, op_id, usuario_id, solicitud, respuesta, aplicada_en)
    select e, gen_random_uuid(), t.vendedor, jsonb_build_array('venta', jsonb_build_object('id', t.id, 'cliente_id', t.cliente,
             'relleno', repeat('x', 900))), jsonb_build_object('estado', 'aplicada', 'ticket', t.k), t.creada
    from t_tot t;
  -- deliveries: half the sales go on the route of a driver for that day; stops of past days are delivered, today's pending
  create temp table t_p on commit drop as
    select t.k, t.id as venta_id, ((hashint4(t.k * 7 + 5) & 2147483647) % array_length(v_chof, 1)) + 1 as ci,
           (t.creada at time zone 'America/New_York')::date as fecha
    from t_tot t where t.estado = 'activa' and (hashint4(t.k * 7 + 6) & 1) = 0;
  create temp table t_r on commit drop as
    select ci, fecha, gen_random_uuid() as id, row_number() over (order by fecha, ci) as rn from (select distinct ci, fecha from t_p) d;
  insert into public.rutas(empresa_id, id, datos, camion_id, chofer_id, fecha, revision)
    select e, r.id, '{}', v_cam[r.ci], v_chof[r.ci], r.fecha, v_rev + (p_ventas + 1) * 20 + r.rn from t_r r;
  insert into public.paradas(empresa_id, id, datos, ruta_id, venta_id, orden, estado, revision)
    select e, md5(p.venta_id::text || 'st')::uuid,
           case when p.fecha < (now() at time zone 'America/New_York')::date then '{"recibido_por":"Front desk"}'::jsonb else '{}' end,
           r.id, p.venta_id, row_number() over (partition by r.id order by p.k),
           case when p.fecha < (now() at time zone 'America/New_York')::date then 'entregada' else 'pendiente' end,
           v_rev + (p_ventas + 1) * 20 + (select count(*) from t_r) + row_number() over (order by p.k)
    from t_p p join t_r r on r.ci = p.ci and r.fecha = p.fecha;
  select greatest(max(revision), v_rev) into v_rev from public.paradas where empresa_id = e;
  drop table t_v; drop table t_l; drop table t_tot; drop table t_p; drop table t_r;
  v_rev := greatest(v_rev, (select max(revision) from public.rutas where empresa_id = e), (select coalesce(max(revision), 0) from public.pagos where empresa_id = e));

  perform set_config('session_replication_role', 'origin', true);
  update public.routero_senal set revision = v_rev where empresa_id = e;
  insert into routero_private.contadores(empresa_id, tipo, ultimo) values
    (e, 'ticket', p_ventas), (e, 'recibo', (select count(*) from public.pagos where empresa_id = e))
    on conflict (empresa_id, tipo) do update set ultimo = excluded.ultimo;
  return e;
end $$;

-- Consistency checks the RPCs rely on (run after seeding; every count must be 0).
create or replace function carga.verificar() returns table(chequeo text, malas bigint) language sql set search_path to '' as $$
  select 'venta total <> sum(lines)', count(*) from public.ventas v
    where v.total_centavos <> (select coalesce(sum(cantidad * precio_centavos), 0) from public.lineas_venta l where l.empresa_id = v.empresa_id and l.venta_id = v.id)
  union all select 'pagado <> sum(valid payments)', count(*) from public.ventas v
    where v.pagado_centavos <> (select coalesce(sum(monto_centavos), 0) from public.pagos p where p.empresa_id = v.empresa_id and p.venta_id = v.id and p.estado = 'vigente')
  union all select 'revision above signal', count(*) from (
      select empresa_id, max(revision) r from (select empresa_id, revision from public.ventas union all select empresa_id, revision from public.lineas_venta
        union all select empresa_id, revision from public.pagos union all select empresa_id, revision from public.movimientos
        union all select empresa_id, revision from public.paradas union all select empresa_id, revision from public.rutas
        union all select empresa_id, revision from public.clientes union all select empresa_id, revision from public.variantes) x group by empresa_id) m
      join public.routero_senal s using (empresa_id) where m.r > s.revision
  union all select 'duplicate revision (ventas/lineas/pagos/movimientos)', count(*) from (
      select empresa_id, revision from (select empresa_id, revision from public.ventas union all select empresa_id, revision from public.lineas_venta
        union all select empresa_id, revision from public.pagos union all select empresa_id, revision from public.movimientos) x
      group by 1, 2 having count(*) > 1) d
  union all select 'ticket counter below max', count(*) from routero_private.contadores c
    where c.tipo = 'ticket' and c.ultimo < (select coalesce(max(ticket), 0) from public.ventas v where v.empresa_id = c.empresa_id)
  union all select 'receipt counter below max', count(*) from routero_private.contadores c
    where c.tipo = 'recibo' and c.ultimo < (select coalesce(max(recibo), 0) from public.pagos v where v.empresa_id = c.empresa_id)
  union all select 'line without sale', count(*) from public.lineas_venta l where not exists (select 1 from public.ventas v where v.empresa_id = l.empresa_id and v.id = l.venta_id)
  union all select 'line with unknown variant', count(*) from public.lineas_venta l where not exists (select 1 from public.variantes v where v.empresa_id = l.empresa_id and v.id = l.variante_id)
  union all select 'sale with unknown customer', count(*) from public.ventas l where not exists (select 1 from public.clientes v where v.empresa_id = l.empresa_id and v.id = l.cliente_id)
  union all select 'stop without route', count(*) from public.paradas p where not exists (select 1 from public.rutas r where r.empresa_id = p.empresa_id and r.id = p.ruta_id)
  union all select 'membership without profile', count(*) from public.membresias m where not exists (select 1 from public.perfiles p where p.empresa_id = m.empresa_id and p.id = m.perfil_id)
$$;

-- Orphans left behind: rows whose single-column foreign key to public.empresas(id) or auth.users(id) points at nothing.
-- (Deleting with session_replication_role = replica skips the FK triggers, so this is the proof that nothing was left.)
create or replace function carga.huerfanos() returns table(tabla text, columna text, filas bigint) language plpgsql set search_path to '' as $$
declare r record; n bigint;
begin
  for r in select c.conrelid::regclass::text as t, a.attname::text as col, c.confrelid::regclass::text as ref
             from pg_catalog.pg_constraint c join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
            where c.contype = 'f' and array_length(c.conkey, 1) = 1 and c.confrelid in ('public.empresas'::regclass, 'auth.users'::regclass)
  loop
    execute format('select count(*) from %s x where x.%I is not null and not exists (select 1 from %s y where y.id = x.%I)', r.t, r.col, r.ref, r.col) into n;
    if n > 0 then tabla := r.t; columna := r.col; filas := n; return next; end if;
  end loop;
end $$;

-- Removes EVERYTHING the load test created: every row of every table with an empresa_id of a seeded company (also what the measured
-- RPCs wrote afterwards: sales, payments, op log, audit trail, devices...), the companies, and the seeded auth users (their identities,
-- sessions and tokens go with them through GoTrue's own ON DELETE CASCADE). Returns what it deleted. Then: drop schema carga cascade.
create or replace function carga.limpiar() returns table(tabla text, filas bigint) language plpgsql set search_path to '' as $$
declare r record; n bigint;
begin
  perform set_config('session_replication_role', 'replica', true);      -- no per-row triggers (tombstones, audit, revision bumps) for test data
  for r in select format('%I.%I', c.table_schema, c.table_name) as t
             from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
            where c.column_name = 'empresa_id' and c.table_schema in ('public', 'routero_private') and t.table_type = 'BASE TABLE'
            order by 1
  loop
    execute format('delete from %s x where x.empresa_id in (select empresa_id from carga.empresas)', r.t);
    get diagnostics n = row_count;
    if n > 0 then tabla := r.t; filas := n; return next; end if;
  end loop;
  delete from public.empresas e where e.id in (select empresa_id from carga.empresas);
  get diagnostics n = row_count; tabla := 'public.empresas'; filas := n; return next;
  perform set_config('session_replication_role', 'origin', true);       -- users: with triggers, so auth's cascades run
  delete from auth.users u where u.id in (select usuario_id from carga.personas) and u.email like '%@load.test';
  get diagnostics n = row_count; tabla := 'auth.users'; filas := n; return next;
  delete from carga.clientes; delete from carga.variantes; delete from carga.personas; delete from carga.empresas;
end $$;

