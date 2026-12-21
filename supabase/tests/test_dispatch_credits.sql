-- Dispatch: payments on any sale of THEIR company, with the same rules as the owner.
-- Run after all migrations; keeps no test data.
begin;
insert into auth.users(id,email) values
 ('ab000000-0000-4000-8000-000000000001','owner@test.invalid'),
 ('ab000000-0000-4000-8000-000000000002','dispatch@test.invalid'),
 ('ab000000-0000-4000-8000-000000000003','seller@test.invalid'),
 ('ab000000-0000-4000-8000-000000000004','other@test.invalid'),
 ('ab000000-0000-4000-8000-000000000005','driver@test.invalid'),
 ('ab000000-0000-4000-8000-000000000006','revoked@test.invalid');
insert into public.empresas(id,nombre) values
 ('ab100000-0000-4000-8000-000000000001','Abonos A'),
 ('ab100000-0000-4000-8000-000000000002','Abonos B');
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 ('ab100000-0000-4000-8000-000000000001','ab000000-0000-4000-8000-000000000001','dueno',true),
 ('ab100000-0000-4000-8000-000000000001','ab000000-0000-4000-8000-000000000002','despacho',true),
 ('ab100000-0000-4000-8000-000000000001','ab000000-0000-4000-8000-000000000003','vendedor',true),
 ('ab100000-0000-4000-8000-000000000001','ab000000-0000-4000-8000-000000000004','vendedor',true),
 ('ab100000-0000-4000-8000-000000000001','ab000000-0000-4000-8000-000000000005','chofer',true),
 ('ab100000-0000-4000-8000-000000000001','ab000000-0000-4000-8000-000000000006','despacho',false),
 ('ab100000-0000-4000-8000-000000000002','ab000000-0000-4000-8000-000000000001','dueno',true);
insert into public.clientes(empresa_id,id) values
 ('ab100000-0000-4000-8000-000000000001','ab200000-0000-4000-8000-000000000001'),
 ('ab100000-0000-4000-8000-000000000002','ab200000-0000-4000-8000-000000000002');
-- Sales by dispatch, owner and two sellers, plus a sale from another company.
insert into public.ventas(empresa_id,id,cliente_id,total_centavos,subtotal_centavos,creada_por)
 select 'ab100000-0000-4000-8000-000000000001',
        ('ab300000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
        'ab200000-0000-4000-8000-000000000001',1000,1000,
        ('ab000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
 from generate_series(1,4) n;
insert into public.ventas(empresa_id,id,cliente_id,total_centavos,subtotal_centavos,creada_por) values
 ('ab100000-0000-4000-8000-000000000002','ab300000-0000-4000-8000-000000000005',
  'ab200000-0000-4000-8000-000000000002',1000,1000,'ab000000-0000-4000-8000-000000000001');
set local role authenticated;
create function pg_temp.como(u integer) returns void language sql as
 $$ select set_config('request.jwt.claim.sub','ab000000-0000-4000-8000-'||lpad(u::text,12,'0'),true) $$;
create function pg_temp.ab(n integer, venta integer, monto integer) returns jsonb language sql as
 $$ select jsonb_build_object('id',('ab400000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
    'venta_id',('ab300000-0000-4000-8000-'||lpad(venta::text,12,'0'))::uuid,'monto_centavos',monto) $$;
create function pg_temp.cobrar(n integer, venta integer, monto integer, emp integer default 1) returns jsonb language sql as
 $$ select public.routero_abono_registrar(('ab100000-0000-4000-8000-'||lpad(emp::text,12,'0'))::uuid,
    ('ab500000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,pg_temp.ab(n,venta,monto)) $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', sql;
  exception when others then if sqlstate <> codigo then raise; end if; end;
end $$;
do $$
declare x jsonb; y jsonb; ea uuid := 'ab100000-0000-4000-8000-000000000001'; n integer;
begin
  perform pg_temp.como(2);
  for n in 1..4 loop
    x := pg_temp.cobrar(n,n,100);
    if x->>'estado' <> 'aplicada' or (x->>'saldo_centavos')::int <> 900
       or (x->>'recibo')::int <> n then raise exception 'despacho no cobro venta %: %',n,x; end if;
    y := pg_temp.cobrar(n,n,100);
    if x <> y then raise exception 'reintento duplicado'; end if;
  end loop;
  if (select count(*) from public.pagos where empresa_id=ea) <> 4
     or exists(select 1 from public.pagos where empresa_id=ea and usuario_id <> auth.uid()) then
    raise exception 'pago duplicado o cobrador incorrecto'; end if;
  -- Same operation with a changed amount; insufficient balance; zero/negative.
  perform pg_temp.falla('select pg_temp.cobrar(1,1,101)','22023');
  perform pg_temp.falla('select pg_temp.cobrar(10,1,901)','22023');
  perform pg_temp.falla('select pg_temp.cobrar(11,1,0)','22023');
  perform pg_temp.falla('select pg_temp.cobrar(12,1,-1)','22023');
  -- Another tenant with both a foreign company and the foreign ID inside its own.
  perform pg_temp.falla('select pg_temp.cobrar(13,5,100,2)','42501');
  perform pg_temp.falla('select pg_temp.cobrar(14,5,100)','22023');
  -- Another seller, a driver without a route and revoked dispatch still have no permission.
  perform pg_temp.como(4);
  perform pg_temp.falla('select pg_temp.cobrar(15,3,100)','42501');
  perform pg_temp.como(5);
  perform pg_temp.falla('select pg_temp.cobrar(16,3,100)','42501');
  perform pg_temp.como(6);
  perform pg_temp.falla('select pg_temp.cobrar(17,3,100)','42501');
  perform set_config('request.jwt.claim.sub','',true);
  perform pg_temp.falla('select pg_temp.cobrar(18,3,100)','42501');
  perform pg_temp.como(2);
  -- Rejections don't use up numbering; settle and reject another collection.
  x := pg_temp.cobrar(19,1,900);
  if (x->>'recibo')::int <> 5 or (x->>'saldo_centavos')::int <> 0 then raise exception 'saldo/recibo incorrecto: %',x; end if;
  perform pg_temp.falla('select pg_temp.cobrar(20,1,1)','22023');
  -- Dispatch can't void; the owner voids another sale and it no longer accepts payments.
  perform pg_temp.falla(format('select public.routero_venta_anular(%L,%L,%L,%L)',ea,
    'ab500000-0000-4000-8000-000000000021','ab300000-0000-4000-8000-000000000002','Prueba'),'42501');
  perform pg_temp.como(1);
  perform public.routero_venta_anular(ea,'ab500000-0000-4000-8000-000000000022',
    'ab300000-0000-4000-8000-000000000002','Prueba');
  perform pg_temp.como(2);
  perform pg_temp.falla('select pg_temp.cobrar(23,2,100)','22023');
end $$;
rollback;
