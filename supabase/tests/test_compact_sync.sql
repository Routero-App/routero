-- Tests of 20261126000100_routero_sync_compacto.sql: compact initial sync (routero_sync_compacto).
-- Runs on top of every migration. Everything inside one transaction that is rolled back.
--   1. what the first sync sends with a 90-day window (recent / open / recently paid / recently voided / pending stop) and what it leaves out
--   2. stock: aggregate of the older movements + the recent rows = the server total; only revision <= tope is aggregated
--   3. same visibility as routero_cambios_desde for every role: with an unlimited window the rows (entity, id, row) are IDENTICAL,
--      with the 90-day window they are a subset, and first sync + history = the old path
--   4. paging: small pages give the same rows; a sale never arrives without its lines and payments
--   5. isolation and permissions: another company, an inactive member, no session, a seller (own sales of the day, no costs),
--      a driver (only his routes, no stock), a suspended plan (the old path does not gate reads on the plan: neither does the new one)
--   6. hand-over to routero_cambios_desde(tope), validation, and function privileges
--   7. mode 'ventas' (complete an old sale the incremental feed brought back): same visibility, every line and payment, validation
--   8. price with no list price (20261126000200): origen_precio 'sin_lista' / precio_sin_lista travel exactly as in cambios_desde
begin;
insert into auth.users(id,email,email_confirmed_at)
  select ('a9000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid, 'sc' || n || '@c.com', now() from generate_series(1, 9) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a9000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
-- Company A: u1 owner, u2 dispatch, u3 seller, u5 and u6 drivers, u4 inactive member, u8 and u9 custom profiles (below).
-- Company B: u7 owner.
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e9',1),'Compacto A',pg_temp.u(1)),(pg_temp.id('e9',2),'Compacto B',pg_temp.u(7));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e9',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e9',1),pg_temp.u(2),'despacho',true),(pg_temp.id('e9',1),pg_temp.u(3),'vendedor',true),
 (pg_temp.id('e9',1),pg_temp.u(4),'vendedor',false),(pg_temp.id('e9',1),pg_temp.u(5),'chofer',true),(pg_temp.id('e9',1),pg_temp.u(6),'chofer',true),
 (pg_temp.id('e9',2),pg_temp.u(7),'dueno',true);

-- Fixture (as the table owner: dates in the past cannot be created through the RPCs)
do $$
declare ea uuid := pg_temp.id('e9',1); eb uuid := pg_temp.id('e9',2); p uuid := pg_temp.id('b9',1); v1 uuid := pg_temp.id('d9',1); v2 uuid := pg_temp.id('d9',2);
        cam uuid := pg_temp.id('f9',1); n integer;
begin
  insert into public.config(empresa_id,id,datos) values (ea, ea, '{"zona_horaria":"America/New_York","moneda":"USD"}');
  insert into public.clientes(empresa_id,id,datos) values (ea,pg_temp.id('c9',1),'{"nombre":"Uno"}'),(ea,pg_temp.id('c9',2),'{"nombre":"Dos"}'),
    (ea,pg_temp.id('c9',3),'{"nombre":"Tres"}'),(eb,pg_temp.id('c9',9),'{"nombre":"Ajeno"}');
  insert into public.productos(empresa_id,id,datos) values (ea,p,'{"nombre":"Agua"}'),(eb,pg_temp.id('b9',9),'{"nombre":"Ajeno"}');
  insert into public.variantes(empresa_id,id,producto_id,precio_centavos,datos) values (ea,v1,p,500,'{"tamano":"1L"}'),(ea,v2,p,900,'{"tamano":"2L"}'),
    (eb,pg_temp.id('d9',9),pg_temp.id('b9',9),100,'{}');
  insert into routero_private.costos(empresa_id,variante_id,costo_centavos) values (ea,v1,300);
  insert into public.camiones(empresa_id,id,datos) values (ea,cam,jsonb_build_object('nombre','Camion','capacidad',100,'chofer_id',pg_temp.u(5)));
  -- sales: n = 1..9, see the comments; creada_por u1 unless said
  insert into public.ventas(empresa_id,id,cliente_id,ticket,total_centavos,subtotal_centavos,pagado_centavos,creada_por,creada_en,estado,anulada_en) values
    (ea,pg_temp.id('a9',1),pg_temp.id('c9',1),1,1000,1000,1000,pg_temp.u(1),now()-interval '200 days','activa',null),   -- 1 old, paid long ago: history
    (ea,pg_temp.id('a9',2),pg_temp.id('c9',1),2,1000,1000, 400,pg_temp.u(1),now()-interval '200 days','activa',null),   -- 2 old, still owing: first sync
    (ea,pg_temp.id('a9',3),pg_temp.id('c9',2),3,1000,1000,1000,pg_temp.u(1),now()-interval '150 days','activa',null),   -- 3 old, paid 5 days ago: first sync
    (ea,pg_temp.id('a9',4),pg_temp.id('c9',2),4,1000,1000,   0,pg_temp.u(1),now()-interval '150 days','anulada',now()-interval '3 days'), -- 4 voided recently
    (ea,pg_temp.id('a9',5),pg_temp.id('c9',3),5,2000,2000,   0,pg_temp.u(1),now()-interval '5 days','activa',null),     -- 5 recent
    (ea,pg_temp.id('a9',6),pg_temp.id('c9',3),6,1000,1000,1000,pg_temp.u(1),now()-interval '120 days','activa',null),   -- 6 old, paid, stop still pending on an old route
    (ea,pg_temp.id('a9',7),pg_temp.id('c9',3),7,1000,1000,1000,pg_temp.u(1),now()-interval '120 days','activa',null),   -- 7 old, paid, delivered on an old route: history
    (ea,pg_temp.id('a9',8),pg_temp.id('c9',1),8, 700, 700,   0,pg_temp.u(3),now(),'activa',null),                       -- 8 the seller's sale of today
    (ea,pg_temp.id('a9',9),pg_temp.id('c9',1),9, 700, 700, 700,pg_temp.u(3),now()-interval '100 days','activa',null),   -- 9 the seller's, old and paid
    (eb,pg_temp.id('a9',99),pg_temp.id('c9',9),1, 100, 100, 0,pg_temp.u(7),now(),'activa',null);
  for n in 1..9 loop
    insert into public.lineas_venta(empresa_id,id,venta_id,variante_id,cantidad,precio_centavos) values
      (ea,pg_temp.id('1a',n*10+1),pg_temp.id('a9',n),v1,1,500),(ea,pg_temp.id('1a',n*10+2),pg_temp.id('a9',n),v2,1,500);
  end loop;
  insert into public.pagos(empresa_id,id,venta_id,monto_centavos,recibo,creado_en,estado,anulado_en) values
    (ea,pg_temp.id('a3',1),pg_temp.id('a9',1),1000,101,now()-interval '200 days','vigente',null),
    (ea,pg_temp.id('a3',2),pg_temp.id('a9',2), 400,102,now()-interval '199 days','vigente',null),
    (ea,pg_temp.id('a3',3),pg_temp.id('a9',3), 600,103,now()-interval '150 days','vigente',null),
    (ea,pg_temp.id('a3',4),pg_temp.id('a9',3), 400,104,now()-interval '5 days','vigente',null),
    (ea,pg_temp.id('a3',5),pg_temp.id('a9',4), 500,105,now()-interval '150 days','anulado',now()-interval '3 days'),
    (ea,pg_temp.id('a3',6),pg_temp.id('a9',6),1000,106,now()-interval '120 days','vigente',null),
    (ea,pg_temp.id('a3',7),pg_temp.id('a9',7),1000,107,now()-interval '120 days','vigente',null),
    (ea,pg_temp.id('a3',9),pg_temp.id('a9',9), 700,109,now()-interval '100 days','vigente',null);
  -- routes of driver u5: an old one (sale 6 pending, sale 7 delivered) and a recent one (sale 5)
  insert into public.rutas(empresa_id,id,camion_id,chofer_id,fecha) values
    (ea,pg_temp.id('77',1),cam,pg_temp.u(5),(now()-interval '120 days')::date),(ea,pg_temp.id('77',2),cam,pg_temp.u(5),(now()-interval '4 days')::date);
  insert into public.paradas(empresa_id,id,ruta_id,venta_id,orden,estado) values
    (ea,pg_temp.id('88',1),pg_temp.id('77',1),pg_temp.id('a9',6),1,'pendiente'),(ea,pg_temp.id('88',2),pg_temp.id('77',1),pg_temp.id('a9',7),2,'entregada'),
    (ea,pg_temp.id('88',3),pg_temp.id('77',2),pg_temp.id('a9',5),1,'pendiente');
  -- stock of v1: +100 (300 days ago), -2 and -3 (old sales), +5 (10 days ago, adjustment), -1 (recent sale); v2: only old (-4)
  insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo,venta_id,creado_en) values
    (ea,pg_temp.id('6a',1),v1,100,'entrada',null,now()-interval '300 days'),(ea,pg_temp.id('6a',2),v1,-2,'venta',pg_temp.id('a9',1),now()-interval '200 days'),
    (ea,pg_temp.id('6a',3),v1,-3,'venta',pg_temp.id('a9',2),now()-interval '200 days'),(ea,pg_temp.id('6a',4),v1,5,'ajuste',null,now()-interval '10 days'),
    (ea,pg_temp.id('6a',5),v1,-1,'venta',pg_temp.id('a9',5),now()-interval '5 days'),(ea,pg_temp.id('6a',6),v2,-4,'venta',pg_temp.id('a9',7),now()-interval '120 days'),
    (eb,pg_temp.id('6a',9),pg_temp.id('d9',9),50,'entrada',null,now()-interval '300 days');
  -- price with no list price (20261126000200): what venta_confirmar writes, on a recent sale (5) and an old paid one (1)
  update public.ventas set datos = datos || '{"precio_sin_lista":true}' where id in (pg_temp.id('a9',5), pg_temp.id('a9',1));
  update public.lineas_venta set datos = datos || '{"origen_precio":"sin_lista"}', precio_lista_centavos = null where id in (pg_temp.id('1a',51), pg_temp.id('1a',11));
  -- custom profiles: u8 sells and collects, scope "propias" (all of his own sales, any day); u9 sees deliveries and stock only
  insert into public.perfiles(empresa_id,id,nombre,permisos,alcance_ventas) values
    (ea,pg_temp.id('9f',8),'Own sales',array['ver:ventas','ver:clientes','venta:crear','cobro:registrar'],'propias'),
    (ea,pg_temp.id('9f',9),'Deliveries',array['ver:entregas','ver:inventario'],'propias_dia');
  insert into public.membresias(empresa_id,usuario_id,rol,activa,perfil_id) values
    (ea,pg_temp.u(8),null,true,pg_temp.id('9f',8)),(ea,pg_temp.u(9),null,true,pg_temp.id('9f',9));
  update public.ventas set creada_por = pg_temp.u(8) where id in (pg_temp.id('a9',3), pg_temp.id('a9',7));   -- u8: an old one paid recently, an old paid one
end $$;

set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(u::text, ''), true) $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', left(sql, 200);
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: % (%)', sqlstate, codigo, sqlerrm, left(sql, 200); end if;
  end;
end $$;
create function pg_temp.check_(ok boolean, msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%', msg; end if; end $$;
-- every page of a mode, concatenated: {cambios, paginas, tope, corte, numeracion}
create function pg_temp.todo(emp uuid, modo text, dias integer, lim integer, tope bigint default null, corte date default null) returns jsonb language plpgsql as $$
declare r jsonb; filas jsonb := '[]'; ent text := null; desp uuid := null; n integer := 0; num jsonb;
begin
  loop
    r := public.routero_sync_compacto(emp, modo, tope, corte, dias, ent, desp, lim);
    if r->>'estado' <> 'ok' then return r; end if;
    if n = 0 then num := r->'numeracion'; end if;
    tope := (r->>'tope')::bigint; corte := (r->>'corte')::date; filas := filas || (r->'cambios'); n := n + 1;
    exit when r->'siguiente' is null or jsonb_typeof(r->'siguiente') = 'null';
    ent := r->'siguiente'->>'entidad'; desp := (r->'siguiente'->>'despues')::uuid;
    if n > 500 then raise exception 'too many pages'; end if;
  end loop;
  return jsonb_build_object('estado','ok','cambios',filas,'paginas',n,'tope',tope,'corte',corte,'numeracion',num);
end $$;
-- the (entity, id, row) set of a change list, without tombstones and without the stock aggregates
create function pg_temp.conj(c jsonb) returns table(entidad text, id text, fila jsonb) language sql as $$
  select distinct e->>'entidad', e->>'id', e->'fila' from jsonb_array_elements(c) e where not (e->>'baja')::boolean and e->>'entidad' <> 'existencias' $$;
create function pg_temp.ids(c jsonb, ent text) returns text language sql as $$
  select coalesce(string_agg(distinct right(e->>'id', 2), ',' order by right(e->>'id', 2)), '') from jsonb_array_elements(c) e where e->>'entidad' = ent $$;
create function pg_temp.viejo(emp uuid) returns jsonb language sql as $$ select public.routero_cambios_desde(emp, 0, 500)->'cambios' $$;
-- A = B as sets of (entity, id, row)
create function pg_temp.iguales(a jsonb, b jsonb) returns boolean language sql as $$
  select not exists (select * from pg_temp.conj(a) except select * from pg_temp.conj(b)) and not exists (select * from pg_temp.conj(b) except select * from pg_temp.conj(a)) $$;
create function pg_temp.subconjunto(a jsonb, b jsonb) returns boolean language sql as $$
  select not exists (select * from pg_temp.conj(a) except select * from pg_temp.conj(b)) $$;

-- ===== 1. What the first sync sends (owner, 90-day window)
do $$
declare ea uuid := pg_temp.id('e9',1); x jsonb; c jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  x := pg_temp.todo(ea, 'inicial', 90, 1000); c := x->'cambios';
  perform pg_temp.check_(x->>'paginas' = '1', '1a one page: ' || (x->>'paginas'));
  perform pg_temp.check_((x->>'corte')::date = (now() at time zone 'America/New_York')::date - 90, '1b cut-off = today - 90 in the company time zone: ' || (x->>'corte'));
  perform pg_temp.check_(pg_temp.ids(c, 'ventas') = '02,03,04,05,06,08', '1c recent/open/recently paid/voided/pending-stop sales: ' || pg_temp.ids(c, 'ventas'));
  perform pg_temp.check_(pg_temp.ids(c, 'lineas_venta') = '21,22,31,32,41,42,51,52,61,62,81,82', '1d every line of those sales: ' || pg_temp.ids(c, 'lineas_venta'));
  perform pg_temp.check_(pg_temp.ids(c, 'pagos') = '02,03,04,05,06', '1e every payment of those sales, old ones too: ' || pg_temp.ids(c, 'pagos'));
  perform pg_temp.check_(pg_temp.ids(c, 'rutas') = '01,02', '1f the old route with a pending stop and the recent route: ' || pg_temp.ids(c, 'rutas'));
  perform pg_temp.check_(pg_temp.ids(c, 'paradas') = '01,02,03', '1g their stops: ' || pg_temp.ids(c, 'paradas'));
  perform pg_temp.check_(pg_temp.ids(c, 'movimientos') = '', '1h no movements: they wait until a screen lists them: ' || pg_temp.ids(c, 'movimientos'));
  perform pg_temp.check_(pg_temp.ids(c, 'clientes') = '01,02,03' and pg_temp.ids(c, 'productos') = '01' and pg_temp.ids(c, 'variantes') = '01,02'
    and pg_temp.ids(c, 'camiones') = '01' and pg_temp.ids(c, 'config') = '01', '1i every customer, the catalog, trucks and config');
  perform pg_temp.check_((select (e->'fila'->>'costo_centavos')::int from jsonb_array_elements(c) e where e->>'entidad' = 'variantes' and e->>'id' = pg_temp.id('d9',1)::text) = 300,
    '1j the owner gets costs');
  perform pg_temp.check_((x->'numeracion'->>'ticket_max')::int = 9 and (x->'numeracion'->>'recibo_max')::int = 109, '1k highest visible ticket and receipt: ' || (x->'numeracion')::text);
  perform pg_temp.check_(x->>'tope' = (select revision::text from public.routero_senal where empresa_id = ea), '1l tope = current revision');
end $$;

-- ===== 2. Stock: aggregate + recent rows = server total; only revision <= tope is aggregated
do $$
declare ea uuid := pg_temp.id('e9',1); x jsonb; c jsonb; a1 jsonb; a2 jsonb; t bigint; r jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  x := pg_temp.todo(ea, 'inicial', 90, 1000); c := x->'cambios'; t := (x->>'tope')::bigint;
  select e->'fila' into a1 from jsonb_array_elements(c) e where e->>'entidad' = 'existencias' and e->>'id' = pg_temp.id('d9',1)::text;
  select e->'fila' into a2 from jsonb_array_elements(c) e where e->>'entidad' = 'existencias' and e->>'id' = pg_temp.id('d9',2)::text;
  perform pg_temp.check_((a1->>'unidades')::int = 99 and (a1->>'cargado')::boolean, '2a v1 = the server total: ' || a1::text);
  perform pg_temp.check_((a1->>'unidades_anteriores')::int = 95 and (a1->>'anteriores')::int = 3, '2b of which before the cut-off = 100-2-3: ' || a1::text);
  perform pg_temp.check_((a2->>'unidades_anteriores')::int = -4 and not (a2->>'cargado')::boolean, '2b v2: one old sale, stock never loaded: ' || a2::text);
  r := pg_temp.todo(ea, 'movimientos', null, 1000, t, (x->>'corte')::date);
  perform pg_temp.check_(pg_temp.ids(r->'cambios', 'movimientos') = '04,05', '2c mode movimientos: only the ones since the cut-off: ' || pg_temp.ids(r->'cambios', 'movimientos'));
  perform pg_temp.check_((select sum((e->'fila'->>'recientes')::int) from jsonb_array_elements(c) e where e->>'entidad' = 'existencias') = 2, '2c the stock rows announce them');
  perform pg_temp.check_((a1->>'unidades_anteriores')::int + (select sum((e->'fila'->>'unidades')::int) from jsonb_array_elements(r->'cambios') e
      where e->'fila'->>'variante_id' = pg_temp.id('d9',1)::text) = 99, '2c before the cut-off + recent rows = 99 (server total)');
  perform pg_temp.check_((select array_agg(q.e->'fila'->>'creado_en' order by q.n) = array_agg(q.e->'fila'->>'creado_en' order by (q.e->'fila'->>'creado_en')::timestamptz desc, q.e->>'id' desc)
      from jsonb_array_elements(pg_temp.todo(ea, 'movimientos', null, 1, t, (x->>'corte')::date)->'cambios') with ordinality q(e, n)), '2c newest first, page after page');
  perform pg_temp.check_(public.routero_sync_compacto(ea, 'movimientos', t, (x->>'corte')::date, 90, 'movimientos', pg_temp.id('6a',99), 1000)->>'estado' = 'cursor_invalido',
    '2c a page that starts from a row that no longer exists is refused, not empty');
  -- an old-dated movement written AFTER the snapshot (revision > tope): not in the aggregate of that tope, but cambios_desde(tope) sends it
  reset role;
  perform routero_private.bloquear_senal(ea); -- a later write is another operation, with its own block of revisions
  insert into public.movimientos(empresa_id,id,variante_id,unidades,tipo,creado_en) values (ea,pg_temp.id('6a',7),pg_temp.id('d9',1),7,'entrada',now()-interval '400 days');
  set local role authenticated; perform pg_temp.como(pg_temp.u(1));
  r := public.routero_sync_compacto(ea, 'inicial', t, (x->>'corte')::date, 90, 'existencias', null, 1000);
  perform pg_temp.check_((select (e->'fila'->>'unidades')::int from jsonb_array_elements(r->'cambios') e where e->>'entidad' = 'existencias' and e->>'id' = pg_temp.id('d9',1)::text) = 99,
    '2d the aggregate of the old tope does not include the newer movement');
  perform pg_temp.check_(pg_temp.ids(public.routero_cambios_desde(ea, t, 500)->'cambios', 'movimientos') = '07', '2e cambios_desde(tope) sends it');
  reset role; delete from public.movimientos where id = pg_temp.id('6a',7); set local role authenticated;
end $$;

-- ===== 3. Same visibility as routero_cambios_desde, for every role
do $$
declare ea uuid := pg_temp.id('e9',1); u integer; viejo jsonb; todo jsonb; ini jsonb; his jsonb; mov jsonb;
begin
  foreach u in array array[1, 2, 3, 5, 6, 8, 9] loop
    perform pg_temp.como(pg_temp.u(u));
    viejo := pg_temp.viejo(ea);
    todo := pg_temp.todo(ea, 'inicial', 36600, 1000);
    mov := pg_temp.todo(ea, 'movimientos', null, 1000, (todo->>'tope')::bigint, (todo->>'corte')::date);
    perform pg_temp.check_(pg_temp.iguales((todo->'cambios') || (mov->'cambios'), viejo), '3a user ' || u || ': unlimited window = the old path, row by row');
    ini := pg_temp.todo(ea, 'inicial', 90, 1000);
    perform pg_temp.check_(pg_temp.subconjunto(ini->'cambios', viejo), '3b user ' || u || ': the 90-day first sync never sends a row the old path would not');
    mov := pg_temp.todo(ea, 'movimientos', null, 1000, (ini->>'tope')::bigint, (ini->>'corte')::date);
    perform pg_temp.check_(pg_temp.subconjunto(mov->'cambios', viejo), '3b user ' || u || ': nor do the recent movements');
    his := pg_temp.todo(ea, 'historial', null, 1000, (ini->>'tope')::bigint, (ini->>'corte')::date);
    perform pg_temp.check_(pg_temp.subconjunto(his->'cambios', viejo), '3c user ' || u || ': history never sends a row the old path would not');
    perform pg_temp.check_(pg_temp.iguales((ini->'cambios') || (mov->'cambios') || (his->'cambios'), viejo), '3d user ' || u || ': first sync + recent movements + history = the old path');
  end loop;
end $$;

-- ===== 4. Paging: small pages, same rows; a sale arrives with all its lines and payments
do $$
declare ea uuid := pg_temp.id('e9',1); big jsonb; small jsonb; r jsonb; e jsonb; vid text;
begin
  perform pg_temp.como(pg_temp.u(1));
  big := pg_temp.todo(ea, 'inicial', 90, 1000); small := pg_temp.todo(ea, 'inicial', 90, 3);
  perform pg_temp.check_((small->>'paginas')::int > 5, '4a pages of 3 rows: ' || (small->>'paginas'));
  perform pg_temp.check_(pg_temp.iguales(big->'cambios', small->'cambios'), '4b same rows with small pages');
  perform pg_temp.check_(jsonb_array_length(big->'cambios') = jsonb_array_length(small->'cambios'), '4c no row repeated across pages');
  -- every page with a sale holds all of that sale's lines and payments
  r := public.routero_sync_compacto(ea, 'inicial', (big->>'tope')::bigint, (big->>'corte')::date, 90, 'ventas', null, 5);
  perform pg_temp.check_(pg_temp.ids(r->'cambios', 'ventas') = '02', '4d a page of 5 rows holds one sale: ' || pg_temp.ids(r->'cambios', 'ventas'));
  perform pg_temp.check_(pg_temp.ids(r->'cambios', 'lineas_venta') = '21,22' and pg_temp.ids(r->'cambios', 'pagos') = '02', '4e with its lines and payment');
  perform pg_temp.check_(r->'siguiente'->>'entidad' = 'ventas' and r->'siguiente'->>'despues' = pg_temp.id('a9',2)::text, '4f next page continues after it: ' || (r->'siguiente')::text);
end $$;

-- ===== 5. Isolation and permissions
do $$
declare ea uuid := pg_temp.id('e9',1); x jsonb; c jsonb; viejo jsonb;
begin
  -- another company's owner, an inactive member, no session: nothing (same error as cambios_desde)
  foreach x in array array[to_jsonb(pg_temp.u(7)::text), to_jsonb(pg_temp.u(4)::text), to_jsonb(''::text)] loop
    perform set_config('request.jwt.claim.sub', x #>> '{}', true);
    perform pg_temp.falla(format('select public.routero_cambios_desde(%L, 0, 500)', ea), '42501');
    perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L)', ea, 'inicial'), '42501');
    perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L, 1, current_date)', ea, 'historial'), '42501');
    perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L, 1, current_date)', ea, 'movimientos'), '42501');
  end loop;
  -- company B's owner gets only company B
  perform pg_temp.como(pg_temp.u(7));
  c := pg_temp.todo(pg_temp.id('e9',2), 'inicial', 90, 1000)->'cambios';
  perform pg_temp.check_(not exists (select 1 from jsonb_array_elements(c) e where e->>'id' in (select q.i::text from unnest(array[pg_temp.id('a9',2),pg_temp.id('c9',1),pg_temp.id('d9',1)]) q(i))),
    '5a company B gets nothing of company A');
  perform pg_temp.check_(pg_temp.ids(c, 'ventas') = '99' and pg_temp.ids(c, 'clientes') = '09' and pg_temp.ids(c, 'existencias') = '09', '5b company B rows: ' || pg_temp.ids(c, 'ventas'));
  -- seller (own sales of the day): only sale 8, no costs
  perform pg_temp.como(pg_temp.u(3));
  c := pg_temp.todo(ea, 'inicial', 36600, 1000)->'cambios';
  perform pg_temp.check_(pg_temp.ids(c, 'ventas') = '08', '5c seller: only his sale of today, even with an unlimited window: ' || pg_temp.ids(c, 'ventas'));
  perform pg_temp.check_(not exists (select 1 from jsonb_array_elements(c) e where e->>'entidad' = 'variantes' and e->'fila' ? 'costo_centavos'), '5d seller: no costs');
  perform pg_temp.check_((pg_temp.todo(ea, 'inicial', 90, 1000)->'numeracion'->>'ticket_max')::int = 8, '5e seller: highest ticket among HIS visible sales only');
  -- dispatch: no costs either
  perform pg_temp.como(pg_temp.u(2));
  c := pg_temp.todo(ea, 'inicial', 90, 1000)->'cambios';
  perform pg_temp.check_(not exists (select 1 from jsonb_array_elements(c) e where e->>'entidad' = 'variantes' and e->'fila' ? 'costo_centavos'), '5f dispatch: no costs');
  -- driver u5: only the sales of his stops, no stock at all; driver u6: nothing
  perform pg_temp.como(pg_temp.u(5));
  c := pg_temp.todo(ea, 'inicial', 90, 1000)->'cambios';
  perform pg_temp.check_(pg_temp.ids(c, 'ventas') = '05,06', '5g driver: pending/recent stops of HIS routes: ' || pg_temp.ids(c, 'ventas'));
  perform pg_temp.check_(pg_temp.ids(c, 'movimientos') = '' and pg_temp.ids(c, 'existencias') = '' and pg_temp.ids(c, 'productos') = '', '5h driver: no stock, no catalog');
  perform pg_temp.check_(pg_temp.todo(ea, 'movimientos', null, 1000, 1, current_date - 90)->'cambios' = '[]', '5h driver: no recent movements either');
  perform pg_temp.check_(pg_temp.ids(c, 'clientes') = '03', '5i driver: only the customers of his stops');
  perform pg_temp.check_(pg_temp.ids(c, 'camiones') = '01', '5j driver: only the trucks of his routes');
  perform pg_temp.como(pg_temp.u(6));
  c := pg_temp.todo(ea, 'inicial', 36600, 1000)->'cambios';
  perform pg_temp.check_(pg_temp.ids(c, 'ventas') = '' and pg_temp.ids(c, 'rutas') = '' and pg_temp.ids(c, 'clientes') = '', '5k other driver: nothing of u5');
  -- suspended plan: the old path still reads (read-only means view and export stay available); the new one behaves the same
  reset role;
  update routero_private.suscripciones set estado = 'suspendida' where empresa_id = ea;
  set local role authenticated; perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.check_((public.routero_acceso_plan(ea)->>'solo_lectura')::boolean, '5l the plan is read-only now');
  viejo := pg_temp.viejo(ea);
  perform pg_temp.check_(jsonb_array_length(viejo) > 0, '5m suspended: the old path still reads');
  perform pg_temp.check_(pg_temp.iguales((pg_temp.todo(ea, 'inicial', 36600, 1000)->'cambios')
    || (pg_temp.todo(ea, 'movimientos', null, 1000, (select revision from public.routero_senal where empresa_id = ea), current_date - 36600)->'cambios'), viejo), '5n suspended: the new path sends exactly the same');
  reset role; update routero_private.suscripciones set estado = 'prueba' where empresa_id = ea; set local role authenticated;
end $$;

-- ===== 6. Hand-over to cambios_desde(tope), validation, privileges
do $$
declare ea uuid := pg_temp.id('e9',1); x jsonb; t bigint; r jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  x := pg_temp.todo(ea, 'inicial', 90, 1000); t := (x->>'tope')::bigint;
  -- a payment on the old open sale and a new sale after the snapshot arrive through cambios_desde(tope)
  r := public.routero_abono_registrar(ea, pg_temp.id('0a',1), jsonb_build_object('id', pg_temp.id('a3',20), 'venta_id', pg_temp.id('a9',2), 'monto_centavos', 600));
  perform pg_temp.check_(r->>'estado' = 'aplicada', '6a payment applied: ' || r::text);
  r := public.routero_cambios_desde(ea, t, 500);
  perform pg_temp.check_(pg_temp.ids(r->'cambios', 'pagos') = '20' and pg_temp.ids(r->'cambios', 'ventas') = '02', '6b cambios_desde(tope) brings the payment and the sale: ' || (r->'cambios')::text);
  -- pages of a snapshot keep working after more changes (same tope); a tope ahead of the server is cursor_invalido
  r := public.routero_sync_compacto(ea, 'inicial', t, (x->>'corte')::date, 90, 'ventas', null, 1000);
  perform pg_temp.check_(r->>'estado' = 'ok' and (r->>'tope')::bigint = t, '6c later page with the same tope');
  r := public.routero_sync_compacto(ea, 'inicial', t + 1000, (x->>'corte')::date, 90, null, null, 1000);
  perform pg_temp.check_(r->>'estado' = 'cursor_invalido', '6d tope ahead of the server: ' || r::text);
  perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L)', ea, 'todo'), '22023');
  perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L)', ea, 'historial'), '22023');
  perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L, 1, null)', ea, 'inicial'), '22023');
  perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L, null, null, 90, %L)', ea, 'inicial', 'perfiles'), '22023');
  perform pg_temp.falla('select public.routero_sync_compacto(null, ''inicial'')', '22023');
  -- the helpers are not callable directly (routero_private.sync_compacto is, like routero_private.cambios_desde: the public wrapper
  -- runs as the caller; it checks the membership itself, so a non-member gets 42501 there too)
  perform pg_temp.como(pg_temp.u(7));
  perform pg_temp.falla(format('select routero_private.sync_compacto(%L, %L, null, null, 90, null, null, 10, null)', ea, 'inicial'), '42501');
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla('select routero_private.sync_fila(''x'', null, 1, ''{}'')', '42501');
end $$;
reset role;
do $$ begin
  if has_function_privilege('anon', 'public.routero_sync_compacto(uuid,text,bigint,date,integer,text,uuid,integer,uuid[])', 'execute') then raise exception '6e anon can call routero_sync_compacto'; end if;
  if has_function_privilege('authenticated', 'routero_private.sync_venta_reciente(public.ventas,date,timestamp with time zone,bigint)', 'execute') then raise exception '6f helper open to authenticated'; end if;
  if not has_function_privilege('authenticated', 'public.routero_sync_compacto(uuid,text,bigint,date,integer,text,uuid,integer,uuid[])', 'execute') then raise exception '6g authenticated cannot call it'; end if;
end $$;

-- ===== 7. Mode 'ventas': the given sales with all their lines and payments, visibility of cambios_desde
do $$
declare ea uuid := pg_temp.id('e9',1); u integer; r jsonb; viejo jsonb; todas uuid[]; c jsonb; x jsonb;
begin
  select array_agg(pg_temp.id('a9', n) order by n) into todas from generate_series(1, 9) n;
  perform pg_temp.como(pg_temp.u(1));
  r := public.routero_sync_compacto(ea, 'ventas', p_ventas => array[pg_temp.id('a9',1), pg_temp.id('a9',7)]);
  perform pg_temp.check_(r->>'estado' = 'ok' and pg_temp.ids(r->'cambios', 'ventas') = '01,07', '7a owner: the two old paid sales: ' || pg_temp.ids(r->'cambios', 'ventas'));
  perform pg_temp.check_(pg_temp.ids(r->'cambios', 'lineas_venta') = '11,12,71,72' and pg_temp.ids(r->'cambios', 'pagos') = '01,07', '7b with every line and payment');
  perform pg_temp.check_(not exists (select 1 from jsonb_array_elements(r->'cambios') e where e->>'entidad' not in ('ventas','lineas_venta','pagos')), '7c nothing else');
  -- for every profile: all ids asked = exactly the visible sales (with lines and payments) of the old path
  foreach u in array array[1, 2, 3, 5, 6, 8, 9] loop
    perform pg_temp.como(pg_temp.u(u));
    viejo := (select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements(pg_temp.viejo(ea)) e where e->>'entidad' in ('ventas','lineas_venta','pagos'));
    c := '[]'; x := null;
    loop       -- small pages: the paging of this mode is exercised too
      r := public.routero_sync_compacto(ea, 'ventas', null, null, 90, x->>'entidad', (x->>'despues')::uuid, 4, todas);
      c := c || (r->'cambios'); x := r->'siguiente';
      exit when x is null or jsonb_typeof(x) = 'null';
    end loop;
    perform pg_temp.check_(pg_temp.iguales(c, viejo), '7d user ' || u || ': mode ventas = the sales, lines and payments of the old path');
  end loop;
  -- another company: its owner cannot read company A (42501), and asking company A ids through his own company gives nothing
  perform pg_temp.como(pg_temp.u(7));
  perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L, p_ventas => %L::uuid[])', ea, 'ventas', todas), '42501');
  r := public.routero_sync_compacto(pg_temp.id('e9',2), 'ventas', p_ventas => todas);
  perform pg_temp.check_(jsonb_array_length(r->'cambios') = 0, '7e company B gets nothing of company A: ' || (r->'cambios')::text);
  perform set_config('request.jwt.claim.sub', pg_temp.u(4)::text, true);
  perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L, p_ventas => %L::uuid[])', ea, 'ventas', todas), '42501');
  -- validation
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L)', ea, 'ventas'), '22023');
  perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L, p_ventas => %L::uuid[])', ea, 'ventas', '{}'), '22023');
  perform pg_temp.falla(format('select public.routero_sync_compacto(%L, %L, p_ventas => (select array_agg(gen_random_uuid()) from generate_series(1, 201)))', ea, 'ventas'), '22023');
end $$;

-- ===== 8. Price with no list price: the snapshot, the history and mode 'ventas' carry the same fields as cambios_desde
do $$
declare ea uuid := pg_temp.id('e9',1); viejo jsonb; ini jsonb; his jsonb; r jsonb;
begin
  perform pg_temp.como(pg_temp.u(1));
  viejo := pg_temp.viejo(ea);
  ini := pg_temp.todo(ea, 'inicial', 90, 1000);
  his := pg_temp.todo(ea, 'historial', null, 1000, (ini->>'tope')::bigint, (ini->>'corte')::date);
  r := public.routero_sync_compacto(ea, 'ventas', p_ventas => array[pg_temp.id('a9',1)]);
  perform pg_temp.check_((select e->'fila'->'datos'->>'precio_sin_lista' from jsonb_array_elements(ini->'cambios') e where e->>'id' = pg_temp.id('a9',5)::text) = 'true'
    and (select e->'fila'->'datos'->>'origen_precio' from jsonb_array_elements(ini->'cambios') e where e->>'id' = pg_temp.id('1a',51)::text) = 'sin_lista',
    '8a first sync: sale 5 is marked and its line is sin_lista');
  perform pg_temp.check_((select e->'fila'->'datos'->>'precio_sin_lista' from jsonb_array_elements(his->'cambios') e where e->>'id' = pg_temp.id('a9',1)::text) = 'true'
    and (select e->'fila'->'datos'->>'origen_precio' from jsonb_array_elements(his->'cambios') e where e->>'id' = pg_temp.id('1a',11)::text) = 'sin_lista'
    and (select e->'fila' ? 'precio_lista_centavos' and e->'fila'->'precio_lista_centavos' = 'null'::jsonb from jsonb_array_elements(his->'cambios') e where e->>'id' = pg_temp.id('1a',11)::text),
    '8b history: the old sale 1 is marked and its line is sin_lista with no list price');
  perform pg_temp.check_((select count(*) from jsonb_array_elements((ini->'cambios') || (his->'cambios') || (r->'cambios')) e
                            where e->>'id' in (pg_temp.id('a9',5)::text, pg_temp.id('a9',1)::text, pg_temp.id('1a',51)::text, pg_temp.id('1a',11)::text)
                              and not exists (select 1 from jsonb_array_elements(viejo) o where o->>'id' = e->>'id' and o->'fila' = e->'fila')) = 0,
    '8c every copy of those rows is byte-for-byte the row cambios_desde sends');
end $$;
rollback;
