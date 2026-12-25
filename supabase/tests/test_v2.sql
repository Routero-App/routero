-- Tests for the v2 schema (sale, payment, void, routes, cambios_desde, permissions, isolation).
-- Runs on routero_v1 + routero_login + routero_v2. Any failure raises an exception and stops the script.
begin;
insert into auth.users(id,email) values
 ('a1000000-0000-0000-0000-000000000001','dueno.a@x.com'),('a1000000-0000-0000-0000-000000000002','despacho.a@x.com'),
 ('a1000000-0000-0000-0000-000000000003','vendedor.a@x.com'),('a1000000-0000-0000-0000-000000000004','vendedor2.a@x.com'),
 ('a1000000-0000-0000-0000-000000000005','chofer.a@x.com'),('a1000000-0000-0000-0000-000000000006','chofer2.a@x.com'),
 ('a1000000-0000-0000-0000-000000000007','dueno.b@x.com'),('a1000000-0000-0000-0000-000000000008','vendedor.b@x.com'),
 ('a1000000-0000-0000-0000-000000000009','revocado.a@x.com'),('a1000000-0000-0000-0000-00000000000a','ajeno@x.com');
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns text language sql immutable as
  $$ select 'a1000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0') $$;
-- Companies A and B with their team and catalog (test data created as the database owner, without going through RPC)
insert into public.empresas(id,nombre) values (pg_temp.id('e0',1),'Empresa A'),(pg_temp.id('e0',2),'Empresa B');
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e0',1),pg_temp.u(1)::uuid,'dueno',true),(pg_temp.id('e0',1),pg_temp.u(2)::uuid,'despacho',true),
 (pg_temp.id('e0',1),pg_temp.u(3)::uuid,'vendedor',true),(pg_temp.id('e0',1),pg_temp.u(4)::uuid,'vendedor',true),
 (pg_temp.id('e0',1),pg_temp.u(5)::uuid,'chofer',true),(pg_temp.id('e0',1),pg_temp.u(6)::uuid,'chofer',true),
 (pg_temp.id('e0',1),pg_temp.u(9)::uuid,'vendedor',true),
 (pg_temp.id('e0',2),pg_temp.u(7)::uuid,'dueno',true),(pg_temp.id('e0',2),pg_temp.u(8)::uuid,'vendedor',true);
insert into public.clientes(empresa_id,id) values
 (pg_temp.id('e0',1),pg_temp.id('c1',1)),(pg_temp.id('e0',1),pg_temp.id('c1',2)),(pg_temp.id('e0',2),pg_temp.id('c1',3));
insert into public.clientes(empresa_id,id,datos) values (pg_temp.id('e0',1),pg_temp.id('c1',4),'{"activo":false}');
insert into public.productos(empresa_id,id) values (pg_temp.id('e0',1),pg_temp.id('b1',1)),(pg_temp.id('e0',2),pg_temp.id('b1',2));
insert into public.variantes(empresa_id,id,producto_id) values
 (pg_temp.id('e0',1),pg_temp.id('d1',1),pg_temp.id('b1',1)),(pg_temp.id('e0',1),pg_temp.id('d1',2),pg_temp.id('b1',1)),
 (pg_temp.id('e0',2),pg_temp.id('d1',3),pg_temp.id('b1',2));
insert into public.camiones(empresa_id,id) values (pg_temp.id('e0',1),pg_temp.id('f1',1)),(pg_temp.id('e0',2),pg_temp.id('f1',2));

set local role authenticated;
create function pg_temp.como(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true) $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', sql;
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: % (%)', sqlstate, codigo, sqlerrm, sql; end if;
  end;
end $$;
create function pg_temp.l(nl integer, var uuid, cant integer, precio bigint) returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('1a',nl), 'variante_id', var, 'cantidad', cant, 'precio_centavos', precio) $$;
create function pg_temp.v(nv integer, cli uuid, lineas jsonb, extra jsonb default '{}') returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('e1',nv), 'cliente_id', cli, 'lineas', lineas) || extra $$;
create function pg_temp.ab(na integer, venta uuid, monto bigint) returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('a2',na), 'venta_id', venta, 'monto_centavos', monto) $$;
create function pg_temp.q(sql text) returns bigint language plpgsql as $$   -- counts/sums as the database owner and goes back to the role
declare r bigint;
begin
  reset role; execute sql into r; set local role authenticated; return r;
end $$;

do $$
declare
  ea uuid := pg_temp.id('e0',1); eb uuid := pg_temp.id('e0',2);
  v1 uuid := pg_temp.id('e1',1); v2 uuid := pg_temp.id('e1',2); v3 uuid := pg_temp.id('e1',3); v4 uuid := pg_temp.id('e1',4);
  vb uuid := pg_temp.id('e1',20);
  x jsonb; y jsonb; op uuid;
begin
  -- ===== 1. SALE: happy path (seller) with initial collection =====
  perform pg_temp.como(pg_temp.u(3));
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',1), pg_temp.v(1, pg_temp.id('c1',1),
         jsonb_build_array(pg_temp.l(1,pg_temp.id('d1',1),3,1000), pg_temp.l(2,pg_temp.id('d1',2),2,2500)),
         jsonb_build_object('descuento_centavos',500,'cargos_centavos',300,'datos',jsonb_build_object('notas','prueba'),
                            'pago', jsonb_build_object('id',pg_temp.id('a3',1),'monto_centavos',3000))));
  if x->>'estado' <> 'aplicada' or (x->>'ticket')::int <> 1 or (x->>'total_centavos')::int <> 7800 or (x->>'subtotal_centavos')::int <> 8000
     or (x->>'saldo_centavos')::int <> 4800 or x#>>'{pago,recibo_texto}' <> 'REC-00001' then
    raise exception '1 venta feliz: %', x;
  end if;
  if pg_temp.q('select count(*) from public.lineas_venta') <> 2
     or pg_temp.q('select count(*) from public.movimientos where tipo=''venta'' and unidades<0') <> 2
     or pg_temp.q('select sum(unidades) from public.movimientos where variante_id='''||pg_temp.id('d1',1)||'''') <> -3
     or pg_temp.q('select pagado_centavos from public.ventas where id='''||v1||'''') <> 3000
     or pg_temp.q('select count(*) from public.pagos where recibo=1') <> 1 then
    raise exception '1b filas de la venta incorrectas';
  end if;

  -- ===== 2. Sale IDEMPOTENCY: the same op_id doesn't duplicate and returns the same =====
  y := public.routero_venta_confirmar(ea, pg_temp.id('0f',1), pg_temp.v(1, pg_temp.id('c1',1),
         jsonb_build_array(pg_temp.l(1,pg_temp.id('d1',1),3,1000), pg_temp.l(2,pg_temp.id('d1',2),2,2500)),
         jsonb_build_object('descuento_centavos',500,'cargos_centavos',300,'datos',jsonb_build_object('notas','prueba'),
                            'pago', jsonb_build_object('id',pg_temp.id('a3',1),'monto_centavos',3000))));
  if y <> x then raise exception '2 reintento distinto: % vs %', x, y; end if;
  if pg_temp.q('select count(*) from public.ventas where empresa_id='''||ea||'''') <> 1
     or pg_temp.q('select count(*) from public.movimientos where empresa_id='''||ea||'''') <> 2
     or pg_temp.q('select count(*) from public.pagos where empresa_id='''||ea||'''') <> 1
     or pg_temp.q('select ultimo from routero_private.contadores where tipo=''ticket'' and empresa_id='''||ea||'''') <> 1 then
    raise exception '2b el reintento duplico filas o consumio numeros';
  end if;
  -- same op_id with another request or another user: rejected
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',1),
    pg_temp.v(1, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(1,pg_temp.id('d1',1),9,1000)))), '22023');
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',1),
    pg_temp.v(1, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(1,pg_temp.id('d1',1),3,1000), pg_temp.l(2,pg_temp.id('d1',2),2,2500)),
      jsonb_build_object('descuento_centavos',500,'cargos_centavos',300,'datos',jsonb_build_object('notas','prueba'),
        'pago', jsonb_build_object('id',pg_temp.id('a3',1),'monto_centavos',3000)))), '22023');

  -- ===== 3. NUMBERING: consecutive per company, independent counters =====
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',2), pg_temp.v(2, pg_temp.id('c1',2),
         jsonb_build_array(pg_temp.l(3,pg_temp.id('d1',1),1,1000))));
  if (x->>'ticket')::int <> 2 or x->'pago' <> 'null'::jsonb or (x->>'saldo_centavos')::int <> 1000 then raise exception '3 ticket 2: %', x; end if;
  -- a sale that fails halfway leaves no rows and uses no number
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',3),
    pg_temp.v(9, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(10,pg_temp.id('d1',1),1,1000), pg_temp.l(11,pg_temp.id('d1',3),1,1000)))), '22023');
  if pg_temp.q('select count(*) from public.ventas where empresa_id='''||ea||'''') <> 2
     or pg_temp.q('select count(*) from public.movimientos where empresa_id='''||ea||'''') <> 3
     or pg_temp.q('select count(*) from routero_private.operaciones_aplicadas where op_id='''||pg_temp.id('0f',3)||'''') <> 0 then
    raise exception '3b venta parcial dejo rastros';
  end if;
  perform pg_temp.como(pg_temp.u(3));
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',4), pg_temp.v(3, pg_temp.id('c1',1),
         jsonb_build_array(pg_temp.l(4,pg_temp.id('d1',2),4,500))));
  if (x->>'ticket')::int <> 3 then raise exception '3c ticket consecutivo: %', x; end if;
  -- company B starts its own numbering (ticket 1 and receipt 1 again)
  perform pg_temp.como(pg_temp.u(7));
  x := public.routero_venta_confirmar(eb, pg_temp.id('0f',5), pg_temp.v(20, pg_temp.id('c1',3),
         jsonb_build_array(pg_temp.l(20,pg_temp.id('d1',3),1,700)), jsonb_build_object('pago', jsonb_build_object('id',pg_temp.id('a3',20),'monto_centavos',700))));
  if (x->>'ticket')::int <> 1 or (x#>>'{pago,recibo}')::int <> 1 or (x->>'saldo_centavos')::int <> 0 then raise exception '3d empresa B: %', x; end if;
  -- shape validations
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',6),
    pg_temp.v(30, pg_temp.id('c1',4), jsonb_build_array(pg_temp.l(30,pg_temp.id('d1',1),1,1000)))), '22023');      -- cliente inactivo
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',7),
    pg_temp.v(31, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(31,pg_temp.id('d1',1),0,1000)))), '22023');      -- cantidad 0
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',8),
    pg_temp.v(32, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(32,pg_temp.id('d1',1),1,1000)), '{"total_centavos":1}')), '22023'); -- campo ajeno
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',9),
    pg_temp.v(33, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(33,pg_temp.id('d1',1),1,1000)),
      jsonb_build_object('pago', jsonb_build_object('id',pg_temp.id('a3',33),'monto_centavos',1001)))), '22023');  -- initial collection larger than the total
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',10),
    pg_temp.v(34, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(34,pg_temp.id('d1',1),1,1000)), '{"descuento_centavos":5000}')), '22023'); -- total negativo
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',11),
    pg_temp.v(1, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(35,pg_temp.id('d1',1),1,1000)))), '22023');      -- sale id already used
  -- after so many rejections the next ticket is still 4
  x := public.routero_venta_confirmar(ea, pg_temp.id('0f',12), pg_temp.v(4, pg_temp.id('c1',2),
         jsonb_build_array(pg_temp.l(5,pg_temp.id('d1',1),2,600))));
  if (x->>'ticket')::int <> 4 then raise exception '3e ticket tras rechazos: %', x; end if;

  -- ===== 4. ABONO =====
  -- permissions: another seller and a driver without a stop can't; dispatch is tested in test_dispatch_credits.sql
  perform pg_temp.como(pg_temp.u(4));
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',1), pg_temp.ab(1,v1,100)), '42501');
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',1), pg_temp.ab(1,v1,100)), '42501');
  -- the seller who created the sale can; idempotent retry
  perform pg_temp.como(pg_temp.u(3));
  x := public.routero_abono_registrar(ea, pg_temp.id('0e',2), pg_temp.ab(2,v1,1000));
  if x->>'estado' <> 'aplicada' or (x->>'recibo')::int <> 2 or x->>'recibo_texto' <> 'REC-00002'
     or (x->>'saldo_centavos')::int <> 3800 or (x->>'pagado_centavos')::int <> 4000 then raise exception '4 abono: %', x; end if;
  y := public.routero_abono_registrar(ea, pg_temp.id('0e',2), pg_temp.ab(2,v1,1000));
  if y <> x or pg_temp.q('select count(*) from public.pagos where venta_id='''||v1||'''') <> 2
     or pg_temp.q('select ultimo from routero_private.contadores where tipo=''recibo'' and empresa_id='''||ea||'''') <> 2 then
    raise exception '4b reintento de abono duplico: %', y;
  end if;
  -- same op_id with another amount: rejected
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',2), pg_temp.ab(2,v1,1001)), '22023');
  -- overpayment rejected and without effects
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',3), pg_temp.ab(3,v1,3801)), '22023');
  if pg_temp.q('select count(*) from public.pagos where venta_id='''||v1||'''') <> 2
     or pg_temp.q('select pagado_centavos from public.ventas where id='''||v1||'''') <> 4000 then raise exception '4c sobrepago dejo rastros'; end if;
  x := public.routero_abono_registrar(ea, pg_temp.id('0e',4), pg_temp.ab(4,v1,3800));
  if (x->>'recibo')::int <> 3 or (x->>'saldo_centavos')::int <> 0 then raise exception '4d abono exacto: %', x; end if;
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',5), pg_temp.ab(5,v1,1)), '22023');  -- ya saldada
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',6), pg_temp.ab(6,v1,0)), '22023');  -- monto 0
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',7), pg_temp.ab(7,pg_temp.id('e1',99),5)), '22023'); -- venta inexistente
  -- another company's sale
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',8), pg_temp.ab(8,vb,5)), '22023');
  -- the payment id already used can't be reused with another op_id
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',9), pg_temp.ab(4,v2,5)), '22023');

  -- ===== 5. ROUTES AND STOPS (dispatch) =====
  perform pg_temp.como(pg_temp.u(2));
  x := public.routero_ruta_guardar(ea, pg_temp.id('0d',1), 0, jsonb_build_object('id',pg_temp.id('f2',1),'camion_id',pg_temp.id('f1',1),
         'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas',jsonb_build_array(
           jsonb_build_object('id',pg_temp.id('f3',1),'venta_id',v2), jsonb_build_object('id',pg_temp.id('f3',2),'venta_id',v3))));
  if x->>'estado' <> 'aplicada' or (x->>'version')::int <> 1 then raise exception '5 crear ruta: %', x; end if;
  y := public.routero_ruta_guardar(ea, pg_temp.id('0d',1), 0, jsonb_build_object('id',pg_temp.id('f2',1),'camion_id',pg_temp.id('f1',1),
         'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas',jsonb_build_array(
           jsonb_build_object('id',pg_temp.id('f3',1),'venta_id',v2), jsonb_build_object('id',pg_temp.id('f3',2),'venta_id',v3))));
  if y <> x or pg_temp.q('select count(*) from public.paradas') <> 2 then raise exception '5b reintento de ruta'; end if;
  -- permissions and references
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0d',2), jsonb_build_object('id',pg_temp.id('f2',9),
    'camion_id',pg_temp.id('f1',1),'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas','[]'::jsonb)), '42501');
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0d',2), jsonb_build_object('id',pg_temp.id('f2',9),
    'camion_id',pg_temp.id('f1',1),'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas','[]'::jsonb)), '42501');
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0d',3), jsonb_build_object('id',pg_temp.id('f2',9),
    'camion_id',pg_temp.id('f1',1),'chofer_id',pg_temp.u(3),'fecha','2026-11-19','paradas','[]'::jsonb)), '22023');   -- a seller isn't a driver
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0d',4), jsonb_build_object('id',pg_temp.id('f2',9),
    'camion_id',pg_temp.id('f1',2),'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas','[]'::jsonb)), '22023');   -- another company's truck
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0d',5), jsonb_build_object('id',pg_temp.id('f2',9),
    'camion_id',pg_temp.id('f1',1),'chofer_id',pg_temp.u(5),'fecha','2026-02-30','paradas','[]'::jsonb)), '22023');   -- fecha imposible
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0d',6), jsonb_build_object('id',pg_temp.id('f2',9),
    'camion_id',pg_temp.id('f1',1),'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas',
    jsonb_build_array(jsonb_build_object('id',pg_temp.id('f3',9),'venta_id',vb)))), '22023');                          -- another company's sale
  -- the driver pays toward a sale on their route; the other driver can't
  perform pg_temp.como(pg_temp.u(5));
  x := public.routero_abono_registrar(ea, pg_temp.id('0e',10), pg_temp.ab(10,v2,400));
  if (x->>'recibo')::int <> 4 or (x->>'saldo_centavos')::int <> 600 then raise exception '5c abono del chofer: %', x; end if;
  perform pg_temp.como(pg_temp.u(6));
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',11), pg_temp.ab(11,v2,100)), '42501');
  -- the driver delivers stop 1 (v1 RPC) and it can no longer be removed from the route
  perform pg_temp.como(pg_temp.u(5));
  x := public.routero_aplicar(ea, pg_temp.id('0c',1), 'paradas', pg_temp.id('f3',1), 1, '{"estado":"entregada"}');
  if x->>'estado' <> 'aplicada' then raise exception '5d entrega: %', x; end if;
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,1,%L)$f$, ea, pg_temp.id('0d',7), jsonb_build_object('id',pg_temp.id('f2',1),
    'camion_id',pg_temp.id('f1',1),'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas',
    jsonb_build_array(jsonb_build_object('id',pg_temp.id('f3',2),'venta_id',v3)))), '22023');
  -- old version: conflict (saved and nothing changes)
  x := public.routero_ruta_guardar(ea, pg_temp.id('0d',8), 7, jsonb_build_object('id',pg_temp.id('f2',1),'camion_id',pg_temp.id('f1',1),
         'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas','[]'::jsonb));
  if x->>'estado' <> 'conflicto' then raise exception '5e conflicto: %', x; end if;
  -- reorder and add: [P2(v3), P1(v2), P3(v4)]
  x := public.routero_ruta_guardar(ea, pg_temp.id('0d',9), 1, jsonb_build_object('id',pg_temp.id('f2',1),'camion_id',pg_temp.id('f1',1),
         'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas',jsonb_build_array(
           jsonb_build_object('id',pg_temp.id('f3',2),'venta_id',v3), jsonb_build_object('id',pg_temp.id('f3',1),'venta_id',v2),
           jsonb_build_object('id',pg_temp.id('f3',3),'venta_id',v4))));
  if x->>'estado' <> 'aplicada' or (x->>'version')::int <> 2 then raise exception '5f reordenar: %', x; end if;
  if pg_temp.q('select orden from public.paradas where id='''||pg_temp.id('f3',2)||'''') <> 1
     or pg_temp.q('select orden from public.paradas where id='''||pg_temp.id('f3',1)||'''') <> 2
     or pg_temp.q('select orden from public.paradas where id='''||pg_temp.id('f3',3)||'''') <> 3
     or pg_temp.q('select count(*) from public.paradas where estado=''entregada''') <> 1 then raise exception '5g orden de paradas'; end if;
  -- removing a pending one (P2) leaves a tombstone
  x := public.routero_ruta_guardar(ea, pg_temp.id('0d',10), 2, jsonb_build_object('id',pg_temp.id('f2',1),'camion_id',pg_temp.id('f1',1),
         'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas',jsonb_build_array(
           jsonb_build_object('id',pg_temp.id('f3',1),'venta_id',v2), jsonb_build_object('id',pg_temp.id('f3',3),'venta_id',v4))));
  if (x->>'version')::int <> 3 or pg_temp.q('select count(*) from public.paradas') <> 2
     or pg_temp.q('select count(*) from routero_private.bajas where entidad=''paradas'' and id='''||pg_temp.id('f3',2)||'''') <> 1
     or pg_temp.q('select orden from public.paradas where id='''||pg_temp.id('f3',3)||'''') <> 2 then raise exception '5h quitar parada: %', x; end if;

  -- ===== 6. VOID =====
  -- only the owner: seller (even the creator), dispatch and driver can't
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'duplicada por error')$f$, ea, pg_temp.id('0b',1), v1), '42501');
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'duplicada por error')$f$, ea, pg_temp.id('0b',1), v1), '42501');
  perform pg_temp.como(pg_temp.u(5));
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'duplicada por error')$f$, ea, pg_temp.id('0b',1), v1), '42501');
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'  ab ')$f$, ea, pg_temp.id('0b',1), v1), '22023');      -- motivo corto
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'duplicada por error')$f$, ea, pg_temp.id('0b',1), pg_temp.id('e1',99)), '22023');
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'duplicada por error')$f$, ea, pg_temp.id('0b',1), vb), '22023'); -- B's sale
  x := public.routero_venta_anular(ea, pg_temp.id('0b',2), v1, 'duplicada por error');
  if x->>'estado' <> 'aplicada' or (x->>'pagos_anulados')::int <> 3 or (x->>'movimientos_revertidos')::int <> 2 then raise exception '6 anulacion: %', x; end if;
  if pg_temp.q('select count(*) from public.ventas where id='''||v1||''' and estado=''anulada'' and anulada_por='''||pg_temp.u(1)||''' and anulada_en is not null and motivo_anulacion=''duplicada por error'' and pagado_centavos=0') <> 1
     or pg_temp.q('select count(*) from public.pagos where venta_id='''||v1||''' and estado=''anulado'' and anulado_por is not null') <> 3
     or pg_temp.q('select count(*) from public.movimientos where venta_id='''||v1||'''') <> 4                       -- 2 originales + 2 reversiones
     or pg_temp.q('select count(*) from public.movimientos where venta_id='''||v1||''' and tipo=''venta''') <> 2     -- they're kept
     or pg_temp.q('select coalesce(sum(unidades),0) from public.movimientos where venta_id='''||v1||'''') <> 0       -- inventario neto 0
     or pg_temp.q('select count(*) from public.movimientos r join public.movimientos o on o.id=r.revierte_id and o.unidades = -r.unidades') <> 2
     or pg_temp.q('select count(*) from routero_private.auditoria where accion=''venta.anular'' and entidad_id='''||v1||''' and usuario_id='''||pg_temp.u(1)||''' and motivo=''duplicada por error''') <> 1 then
    raise exception '6b efectos de la anulacion';
  end if;
  -- product 1's stock was left only with what was sold in the other sales (v2:1, v3:..., v4:2)
  if pg_temp.q('select sum(unidades) from public.movimientos where variante_id='''||pg_temp.id('d1',1)||'''') <> -(1+2) then raise exception '6c stock tras anular'; end if;
  -- idempotent: same op_id returns the same; another op_id on the already voided one is rejected; it isn't reverted twice
  y := public.routero_venta_anular(ea, pg_temp.id('0b',2), v1, 'duplicada por error');
  if y <> x or pg_temp.q('select count(*) from public.movimientos where venta_id='''||v1||'''') <> 4
     or pg_temp.q('select count(*) from routero_private.auditoria where entidad_id='''||v1||'''') <> 1 then raise exception '6d reintento de anulacion'; end if;
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'duplicada por error')$f$, ea, pg_temp.id('0b',3), v1), '22023');
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0e',12), pg_temp.ab(12,v1,1)), '22023');  -- no payments on a voided one
  -- voiding a sale with a pending stop turns it into an incident
  x := public.routero_venta_anular(ea, pg_temp.id('0b',4), v4, 'cliente cancelo el pedido');
  if pg_temp.q('select count(*) from public.paradas where venta_id='''||v4||''' and estado=''incidencia''') <> 1 then raise exception '6e parada de venta anulada'; end if;
  -- and a voided sale can't be added to a new route
  perform pg_temp.como(pg_temp.u(2));
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,3,%L)$f$, ea, pg_temp.id('0d',11), jsonb_build_object('id',pg_temp.id('f2',1),'camion_id',pg_temp.id('f1',1),
    'chofer_id',pg_temp.u(5),'fecha','2026-11-19','paradas',jsonb_build_array(jsonb_build_object('id',pg_temp.id('f3',1),'venta_id',v2),
    jsonb_build_object('id',pg_temp.id('f3',3),'venta_id',v4), jsonb_build_object('id',pg_temp.id('f3',7),'venta_id',v1)))), '22023');
  -- reassigning the route to the other driver: the previous one gets a removal
  x := public.routero_ruta_guardar(ea, pg_temp.id('0d',12), 3, jsonb_build_object('id',pg_temp.id('f2',1),'camion_id',pg_temp.id('f1',1),
         'chofer_id',pg_temp.u(6),'fecha','2026-11-20','paradas',jsonb_build_array(
           jsonb_build_object('id',pg_temp.id('f3',1),'venta_id',v2), jsonb_build_object('id',pg_temp.id('f3',3),'venta_id',v4))));
  if (x->>'version')::int <> 4 then raise exception '6f reasignar: %', x; end if;
end $$;

-- ===== 7. CAMBIOS_DESDE (cursor by revision) =====
do $$
declare
  ea uuid := pg_temp.id('e0',1); eb uuid := pg_temp.id('e0',2);
  c jsonb; todo jsonb; cur bigint := 0; pagina jsonb; n integer := 0; vistos text[] := '{}'; k text; fila jsonb; ult bigint; rev_senal bigint;
begin
  perform pg_temp.como(pg_temp.u(1));
  todo := public.routero_cambios_desde(ea, 0, 500);
  rev_senal := pg_temp.q('select revision from public.routero_senal where empresa_id='''||ea||'''');
  if todo->>'estado' <> 'ok' or (todo->>'hay_mas')::boolean or (todo->>'revision')::bigint <> rev_senal then raise exception '7 cambios del dueno: %', todo->>'revision'; end if;
  -- strictly increasing order and no repeated (entity,id)
  ult := 0;
  for fila in select * from jsonb_array_elements(todo->'cambios') loop
    if (fila->>'revision')::bigint <= ult then raise exception '7b revisiones fuera de orden'; end if;
    ult := (fila->>'revision')::bigint;
    k := (fila->>'entidad') || (fila->>'id');
    if k = any (vistos) then raise exception '7c fila repetida %', k; end if;
    vistos := vistos || k;
  end loop;
  if exists (select 1 from jsonb_array_elements(todo->'cambios') e where e->>'entidad' = 'ventas' and e->'fila'->>'empresa_id' is not null) then raise exception '7d empresa_id expuesto'; end if;
  -- the removed stop's tombstone and the void appear
  if not exists (select 1 from jsonb_array_elements(todo->'cambios') e where e->>'entidad' = 'paradas' and e->>'id' = pg_temp.id('f3',2)::text and (e->>'baja')::boolean)
     or not exists (select 1 from jsonb_array_elements(todo->'cambios') e where e->>'entidad' = 'ventas' and e->>'id' = pg_temp.id('e1',1)::text and e->'fila'->>'estado' = 'anulada')
     or (select count(*) from jsonb_array_elements(todo->'cambios') e where e->>'entidad' = 'movimientos') <> 8 then
    raise exception '7e faltan bajas o anulacion en cambios';
  end if;
  -- with pages of 4: exactly the same is rebuilt
  vistos := '{}'; cur := 0;
  loop
    pagina := public.routero_cambios_desde(ea, cur, 4);
    for fila in select * from jsonb_array_elements(pagina->'cambios') loop
      n := n + 1; vistos := vistos || ((fila->>'entidad') || (fila->>'id'));
    end loop;
    exit when not (pagina->>'hay_mas')::boolean;
    cur := (pagina->>'revision')::bigint;
  end loop;
  if n <> jsonb_array_length(todo->'cambios') or (pagina->>'revision')::bigint <> rev_senal then raise exception '7f paginacion: % de %', n, jsonb_array_length(todo->'cambios'); end if;
  -- up to date: no new changes
  c := public.routero_cambios_desde(ea, rev_senal, 10);
  if jsonb_array_length(c->'cambios') <> 0 or (c->>'revision')::bigint <> rev_senal then raise exception '7g sin cambios'; end if;
  c := public.routero_cambios_desde(ea, rev_senal + 5, 10);
  if c->>'estado' <> 'cursor_invalido' then raise exception '7h cursor futuro'; end if;
  perform pg_temp.falla(format($f$select public.routero_cambios_desde(%L,-1,10)$f$, ea), '22023');
  -- a new change advances the cursor by its block of 100 revisions (20261225000100) and is the only thing that arrives
  perform public.routero_aplicar(ea, gen_random_uuid(), 'clientes', pg_temp.id('c1',1), 1, '{"telefono":"555"}');
  c := public.routero_cambios_desde(ea, rev_senal, 10);
  if jsonb_array_length(c->'cambios') <> 1 or c->'cambios'->0->>'entidad' <> 'clientes' or (c->>'revision')::bigint <> rev_senal + 100 then raise exception '7i cambio incremental: %', c; end if;
  -- seller: no routes, stops or config; sees sales
  perform pg_temp.como(pg_temp.u(3));
  c := public.routero_cambios_desde(ea, 0, 500);
  if exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' in ('rutas','paradas','config') or (e->>'baja')::boolean)
     or not exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'ventas') then raise exception '7j vendedor'; end if;
  -- dispatch sees routes and stops
  perform pg_temp.como(pg_temp.u(2));
  c := public.routero_cambios_desde(ea, 0, 500);
  if not exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'rutas') then raise exception '7k despacho'; end if;
  -- driver 2 (new driver). v2: only their route and their stops. With 20261118000200 (catalog and driver) also the sales, lines,
  -- collections and customers of those stops (test_driver_catalog.sql tests it in depth); never inventory, catalog or trucks.
  perform pg_temp.como(pg_temp.u(6));
  c := public.routero_cambios_desde(ea, 0, 500);
  if to_regprocedure('public.routero_variante_guardar(uuid,uuid,integer,jsonb)') is null then
    if exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' not in ('rutas','paradas')) then raise exception '7l chofer nuevo: %', c; end if;
  elsif exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' not in ('rutas','paradas','ventas','lineas_venta','pagos','clientes','camiones')) then
    -- 'camiones' joined the list with 20261121000500 (bases): the driver receives the truck of HIS routes and no other
    -- (test_bases.sql: "the driver only receives the trucks of their routes"); inventory and catalogue stay out.
    raise exception '7l chofer nuevo (con catalogo y chofer): %', c;
  end if;
  if exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'camiones' and e->>'id' <> pg_temp.id('f1',1)::text) then
    raise exception '7l chofer nuevo recibe un camion que no es de su ruta: %', c;
  end if;
  if (select count(*) from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'rutas' and not (e->>'baja')::boolean) <> 1
     or (select count(*) from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'paradas' and not (e->>'baja')::boolean) <> 2 then raise exception '7l chofer nuevo: %', c; end if;
  -- driver 1 (previous): their removal notices of the reassigned route
  perform pg_temp.como(pg_temp.u(5));
  c := public.routero_cambios_desde(ea, 0, 500);
  if to_regprocedure('public.routero_variante_guardar(uuid,uuid,integer,jsonb)') is null then
    if exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' not in ('rutas','paradas')) then raise exception '7m chofer anterior: %', c; end if;
  elsif exists (select 1 from jsonb_array_elements(c->'cambios') e where not (e->>'baja')::boolean and e->>'entidad' not in ('rutas','paradas','ventas','lineas_venta','pagos','clientes','camiones')) then
    raise exception '7m chofer anterior (con catalogo y chofer): %', c;
  end if;
  if not exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'rutas' and (e->>'baja')::boolean) then raise exception '7m chofer anterior: %', c; end if;
  -- isolation: B's owner only sees their company
  perform pg_temp.como(pg_temp.u(7));
  c := public.routero_cambios_desde(eb, 0, 500);
  if (select count(*) from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'ventas') <> 1
     or exists (select 1 from jsonb_array_elements(c->'cambios') e where e->>'entidad' in ('rutas','paradas'))
     or (select count(*) from jsonb_array_elements(c->'cambios') e where e->>'entidad' = 'movimientos') <> 1 then raise exception '7n empresa B: %', c; end if;
  perform pg_temp.falla(format($f$select public.routero_cambios_desde(%L,0,10)$f$, ea), '42501');
end $$;

-- ===== 8. SECURITY: revoked, no session, anon and crossing companies =====
do $$
declare
  ea uuid := pg_temp.id('e0',1); eb uuid := pg_temp.id('e0',2);
  vc jsonb := pg_temp.v(40, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(40,pg_temp.id('d1',1),1,100)));
  vcb jsonb := pg_temp.v(41, pg_temp.id('c1',3), jsonb_build_array(pg_temp.l(41,pg_temp.id('d1',3),1,100)));
  ruta jsonb := jsonb_build_object('id',pg_temp.id('f2',5),'camion_id',pg_temp.id('f1',1),'chofer_id',pg_temp.u(5),'fecha','2026-11-21','paradas','[]'::jsonb);
begin
  -- B's owner against company A: no RPC (sale, payment, void, route, changes)
  perform pg_temp.como(pg_temp.u(7));
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0a',1), vc), '42501');
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0a',2), pg_temp.ab(40,pg_temp.id('e1',2),1)), '42501');
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'intento de otra empresa')$f$, ea, pg_temp.id('0a',3), pg_temp.id('e1',2)), '42501');
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',4), ruta), '42501');
  -- B's owner with A's data inside their own company: cross references rejected
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, eb, pg_temp.id('0a',5), vc), '22023');       -- A's customer and variant
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, eb, pg_temp.id('0a',6), pg_temp.ab(41,pg_temp.id('e1',2),1)), '22023');
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'venta de otra empresa')$f$, eb, pg_temp.id('0a',7), pg_temp.id('e1',2)), '22023');
  -- A's owner against company B
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, eb, pg_temp.id('0a',8), vcb), '42501');
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'intento de otra empresa')$f$, eb, pg_temp.id('0a',9), pg_temp.id('e1',20)), '42501');
  -- B's state stays intact
  if pg_temp.q('select count(*) from public.ventas where empresa_id='''||eb||''' and estado=''activa''') <> 1
     or pg_temp.q('select count(*) from public.ventas where empresa_id='''||ea||''' and ticket is null') <> 0 then raise exception '8 B alterada'; end if;
  -- authenticated user without a membership in any company
  perform pg_temp.como(pg_temp.u(10));
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0a',10), vc), '42501');
  perform pg_temp.falla(format($f$select public.routero_cambios_desde(%L,0,10)$f$, ea), '42501');
  -- session without identity (empty sub)
  perform pg_temp.como('');
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0a',11), vc), '42501');
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0a',12), pg_temp.ab(42,pg_temp.id('e1',2),1)), '42501');
  -- the client can't write directly or read what's private
  perform pg_temp.como(pg_temp.u(1));
  perform pg_temp.falla($f$update public.ventas set total_centavos = 0$f$, '42501');
  perform pg_temp.falla($f$insert into public.pagos(empresa_id,id,venta_id,monto_centavos) values (gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),1)$f$, '42501');
  perform pg_temp.falla($f$select * from routero_private.contadores$f$, '42501');
  perform pg_temp.falla($f$select * from routero_private.auditoria$f$, '42501');
  perform pg_temp.falla($f$select * from routero_private.bajas$f$, '42501');
  perform pg_temp.falla($f$select routero_private.siguiente_numero(gen_random_uuid(),'ticket')$f$, '42501');
  -- anon (no Supabase session): no execute permission on any new RPC
  reset role; set local role anon;
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0a',13), vc), '42501');
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0a',14), pg_temp.ab(43,pg_temp.id('e1',2),1)), '42501');
  perform pg_temp.falla(format($f$select public.routero_venta_anular(%L,%L,%L,'sin sesion alguna')$f$, ea, pg_temp.id('0a',15), pg_temp.id('e1',2)), '42501');
  perform pg_temp.falla(format($f$select public.routero_ruta_guardar(%L,%L,0,%L)$f$, ea, pg_temp.id('0a',16), ruta), '42501');
  perform pg_temp.falla(format($f$select public.routero_cambios_desde(%L,0,10)$f$, ea), '42501');
  reset role; set local role authenticated;
  -- revoked user: loses access to everything at once (also with a new op_id)
  reset role; update public.membresias set activa = false where usuario_id = pg_temp.u(9)::uuid; set local role authenticated;
  perform pg_temp.como(pg_temp.u(9));
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0a',17), vc), '42501');
  perform pg_temp.falla(format($f$select public.routero_abono_registrar(%L,%L,%L)$f$, ea, pg_temp.id('0a',18), pg_temp.ab(44,pg_temp.id('e1',2),1)), '42501');
  perform pg_temp.falla(format($f$select public.routero_cambios_desde(%L,0,10)$f$, ea), '42501');
  -- a revoked user can't even retry an operation that had been applied before their removal
  reset role; update public.membresias set activa = false where usuario_id = pg_temp.u(3)::uuid; set local role authenticated;
  perform pg_temp.como(pg_temp.u(3));
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',4), pg_temp.v(3, pg_temp.id('c1',1),
    jsonb_build_array(pg_temp.l(4,pg_temp.id('d1',2),4,500)))), '42501');
  -- at the end the counters reflect exactly what was applied: 4 tickets and 4 receipts in A; 1 and 1 in B
  if pg_temp.q('select ultimo from routero_private.contadores where tipo=''ticket'' and empresa_id='''||ea||'''') <> 4
     or pg_temp.q('select ultimo from routero_private.contadores where tipo=''recibo'' and empresa_id='''||ea||'''') <> 4
     or pg_temp.q('select ultimo from routero_private.contadores where tipo=''ticket'' and empresa_id='''||eb||'''') <> 1
     or pg_temp.q('select count(distinct ticket) from public.ventas where empresa_id='''||ea||'''') <> 4 then raise exception '8z contadores'; end if;
end $$;

-- ===== 9. DISPATCH AND SALES: with 20261118000300_despacho_vende dispatch sells (including the initial collection); without it, no =====
-- This test runs on two chains (v2 alone, in lp_v2, and the full chain, in lp_cc): it detects whether the migration is applied.
-- The driver never sells. Dispatch may sell depending on the migration; dispatch payments are tested in test_dispatch_credits.sql.
do $$
declare
  ea uuid := pg_temp.id('e0',1);
  vende boolean; t0 bigint; r0 bigint; x jsonb;
begin
  reset role;
  -- Since 20261120000200 a price typed at sale time that is neither the list price nor the customer's special price needs
  -- venta:cambiar_precio (a variant without list price ("por definir") is the exception since 20261126000200, see 9e): dispatch
  -- has no such permission, so it sells at a LIST price. Give d1/1 a list price of 1000 for this section.
  update public.variantes set precio_centavos = 1000 where empresa_id = ea and id = pg_temp.id('d1',1);
  -- up to 20261118000300 venta_confirmar lists the roles in the code; since 20261119 the profile's venta:crear permission decides (Dispatch's has it)
  select prosrc like '%''despacho''%' or exists (select 1 from pg_proc x join pg_namespace s on s.oid = x.pronamespace where s.nspname = 'routero_private' and x.proname = 'puede')
    into vende from pg_proc where oid = 'routero_private.venta_confirmar(uuid,uuid,jsonb)'::regprocedure;
  set local role authenticated;
  t0 := pg_temp.q('select max(ticket) from public.ventas where empresa_id='''||ea||'''');
  r0 := pg_temp.q('select max(recibo) from public.pagos where empresa_id='''||ea||'''');
  perform pg_temp.como(pg_temp.u(5));      -- driver: doesn't sell on any chain
  perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',90),
    pg_temp.v(90, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(90,pg_temp.id('d1',1),1,1000)))), '42501');
  perform pg_temp.como(pg_temp.u(2));      -- despacho
  if not vende then
    perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',91),
      pg_temp.v(91, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(91,pg_temp.id('d1',1),1,1000)))), '42501');
  else
    -- dispatch typing a price 0 on a variant without list price (d1/2) is refused (the accepted case is checked after 9d, so that
    -- the ticket numbers 9a/9c stay consecutive)
    perform pg_temp.falla(format($f$select public.routero_venta_confirmar(%L,%L,%L)$f$, ea, pg_temp.id('0f',93),
      pg_temp.v(93, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(93,pg_temp.id('d1',2),1,0)))), '42501');
    x := public.routero_venta_confirmar(ea, pg_temp.id('0f',91), pg_temp.v(91, pg_temp.id('c1',1),
           jsonb_build_array(pg_temp.l(91,pg_temp.id('d1',1),2,1000)),
           jsonb_build_object('pago', jsonb_build_object('id', pg_temp.id('a3',91), 'monto_centavos', 500))));
    if x->>'estado' <> 'aplicada' or (x->>'ticket')::bigint <> t0 + 1 or (x#>>'{pago,recibo}')::bigint <> r0 + 1
       or (x->>'saldo_centavos')::int <> 1500 then raise exception '9a despacho vende (ticket y recibo consecutivos): %', x; end if;
    if public.routero_venta_confirmar(ea, pg_temp.id('0f',91), pg_temp.v(91, pg_temp.id('c1',1),
           jsonb_build_array(pg_temp.l(91,pg_temp.id('d1',1),2,1000)),
           jsonb_build_object('pago', jsonb_build_object('id', pg_temp.id('a3',91), 'monto_centavos', 500)))) <> x then raise exception '9b reintento del despacho'; end if;
    if pg_temp.q('select count(*) from public.ventas where creada_por='''||pg_temp.u(2)||''' and ticket='||(t0+1)||' and empresa_id='''||ea||'''') <> 1 then
      raise exception '9b2 creada_por'; end if;
    -- another user's next sale follows the same sequence
    perform pg_temp.como(pg_temp.u(1));
    x := public.routero_venta_confirmar(ea, pg_temp.id('0f',92), pg_temp.v(92, pg_temp.id('c1',2), jsonb_build_array(pg_temp.l(92,pg_temp.id('d1',2),1,700))));
    if (x->>'ticket')::bigint <> t0 + 2 then raise exception '9c ticket tras la venta del despacho: %', x; end if;
    perform pg_temp.como(pg_temp.u(2));
    -- dispatch sees their sale through cambios_desde
    if not exists (select 1 from jsonb_array_elements(public.routero_cambios_desde(ea, 0, 500)->'cambios') e
                   where e->>'entidad' = 'ventas' and e->>'id' = pg_temp.id('e1',91)::text) then raise exception '9d el despacho no ve su venta'; end if;
    -- Since 20261126000200 dispatch may type a price on a variant that has no list price and no special price for the customer
    -- (before: 42501, a manual price change). The line is marked 'sin_lista' (a price alert for the owner), not 'manual'.
    x := public.routero_venta_confirmar(ea, pg_temp.id('0f',93), pg_temp.v(93, pg_temp.id('c1',1), jsonb_build_array(pg_temp.l(93,pg_temp.id('d1',2),2,700))));
    if x->>'estado' <> 'aplicada' or (x->>'total_centavos')::bigint <> 1400 or x#>>'{precios_lineas,0,origen}' is distinct from 'sin_lista' then raise exception '9e sin lista: %', x; end if;
  end if;
end $$;
rollback;

