-- Pruebas de PERFILES y permisos en el servidor (20261119000100). Corre sobre el esquema consolidado.
-- Cualquier fallo lanza una excepción y detiene el script. Todo dentro de una transacción que se revierte.
begin;
insert into auth.users(id,email,email_confirmed_at)
  select ('a1000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid, 'u' || n || '@p.com', now() from generate_series(1, 16) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('a1000000-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
-- Empresa A: u1 dueño (creador), u2 despacho, u3 y u4 vendedores, u5 chofer. Empresa B: u9 dueño (creador) y u10 vendedor. Empresa C: u11 dueño sin creador.
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e0',1),'Empresa A',pg_temp.u(1)),(pg_temp.id('e0',2),'Empresa B',pg_temp.u(9)),(pg_temp.id('e0',3),'Empresa C',null);
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e0',1),pg_temp.u(1),'dueno',true),(pg_temp.id('e0',1),pg_temp.u(2),'despacho',true),(pg_temp.id('e0',1),pg_temp.u(3),'vendedor',true),
 (pg_temp.id('e0',1),pg_temp.u(4),'vendedor',true),(pg_temp.id('e0',1),pg_temp.u(5),'chofer',true),
 (pg_temp.id('e0',2),pg_temp.u(9),'dueno',true),(pg_temp.id('e0',2),pg_temp.u(10),'vendedor',true),
 (pg_temp.id('e0',3),pg_temp.u(11),'dueno',true);
insert into public.clientes(empresa_id,id) values (pg_temp.id('e0',1),pg_temp.id('c1',1)),(pg_temp.id('e0',1),pg_temp.id('c1',2));
insert into public.productos(empresa_id,id) values (pg_temp.id('e0',1),pg_temp.id('b1',1));
insert into public.variantes(empresa_id,id,producto_id,precio_centavos) values
 (pg_temp.id('e0',1),pg_temp.id('d1',1),pg_temp.id('b1',1),1000),(pg_temp.id('e0',1),pg_temp.id('d1',3),pg_temp.id('b1',1),null);
insert into public.camiones(empresa_id,id,datos) values (pg_temp.id('e0',1),pg_temp.id('f1',1),'{"activo":true}');
insert into public.bases(empresa_id,id,datos) values (pg_temp.id('e0',1),pg_temp.id('b1',1),'{"nombre":"Base","tipos":["salida"],"direccion":"X","activo":true}');

set local role authenticated;
create function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, true) $$;
create function pg_temp.q(sql text) returns bigint language plpgsql as $$
declare r bigint; begin reset role; execute sql into r; set local role authenticated; return r; end $$;
create function pg_temp.x(sql text) returns void language plpgsql as $$ begin reset role; execute sql; set local role authenticated; end $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', left(sql, 160);
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: % (%)', sqlstate, codigo, sqlerrm, left(sql, 160); end if;
  end;
end $$;
create function pg_temp.venta(n integer, cli uuid, var uuid, cant integer, precio bigint, extra jsonb default '{}') returns jsonb language sql as
  $$ select jsonb_build_object('id', pg_temp.id('e1',n), 'cliente_id', cli,
       'lineas', jsonb_build_array(jsonb_build_object('id', pg_temp.id('1a',n), 'variante_id', var, 'cantidad', cant, 'precio_centavos', precio))) || extra $$;
create function pg_temp.perfil(nombre text, permisos text[], alcance text default 'propias_dia', pantalla text default 'inicio', extra jsonb default '{}') returns jsonb language sql as
  $$ select jsonb_build_object('nombre', nombre, 'permisos', to_jsonb(permisos), 'alcance_ventas', alcance, 'pantalla_inicial', pantalla) || extra $$;
-- ids de ventas que ve la persona de la sesión: por RLS y por cambios_desde (deben coincidir)
create function pg_temp.ventas_rls(e uuid) returns text language sql as
  $$ select coalesce(string_agg(id::text, ',' order by id), '') from public.ventas where empresa_id = e $$;
create function pg_temp.ventas_cambios(e uuid) returns text language sql as
  $$ select coalesce(string_agg(distinct x->>'id', ',' order by x->>'id'), '') from jsonb_array_elements(public.routero_cambios_desde(e, 0, 500)->'cambios') x where x->>'entidad' = 'ventas' $$;


-- Todas las eliminaciones de esta prueba ocurren en una transacción DESECHABLE.
select pg_temp.como(pg_temp.u(1));
select pg_temp.falla($q$select public.routero_solicitar_borrado('cuenta','ELIMINAR MI CUENTA')$q$,'55000');
reset role;
insert into routero_private.politica_borrado(unico,evidencia_dias,fundamento) values(true,2,'Política ficticia, exclusivamente para la prueba');
alter table storage.objects add column owner_id text;
insert into public.ventas(empresa_id,id,cliente_id,creada_por,total_centavos,datos)
values(pg_temp.id('e0',1),pg_temp.id('e1',1),pg_temp.id('c1',1),pg_temp.u(3),1000,'{"vendedor":"Otra persona"}');
insert into public.lineas_venta(empresa_id,id,venta_id,variante_id,cantidad,precio_centavos)
values(pg_temp.id('e0',1),pg_temp.id('1a',1),pg_temp.id('e1',1),pg_temp.id('d1',1),1,1000);
insert into public.rutas(empresa_id,id,camion_id,chofer_id,fecha)
values(pg_temp.id('e0',1),pg_temp.id('bb',1),pg_temp.id('f1',1),pg_temp.u(5),current_date);
insert into public.paradas(empresa_id,id,ruta_id,venta_id,orden)
values(pg_temp.id('e0',1),pg_temp.id('cc',1),pg_temp.id('bb',1),pg_temp.id('e1',1),1);
insert into public.legal_documentos(id,tipo,version,contenido,sha256) values
 ('borrado-t','terminos','test','Contenido de prueba',encode(sha256(convert_to('Contenido de prueba','UTF8')),'hex')),
 ('borrado-p','privacidad','test','Contenido de prueba',encode(sha256(convert_to('Contenido de prueba','UTF8')),'hex'));
insert into public.legal_aceptaciones(id,usuario_id,empresa_id,contexto,terminos_id,privacidad_id,documentos,acepto_terminos,reconocio_privacidad,correo_confirmado,documentos_vigentes_al_recibir,origen)
values(pg_temp.id('ac',1),pg_temp.u(5),pg_temp.id('e0',1),'sesion','borrado-t','borrado-p','{}',true,true,true,false,'formulario');
insert into public.movimientos(empresa_id,id,variante_id,unidades,venta_id,usuario_id,tipo) values(pg_temp.id('e0',1),pg_temp.id('dd',1),pg_temp.id('d1',1),-1,pg_temp.id('e1',1),pg_temp.u(3),'venta');
insert into routero_private.costos(empresa_id,variante_id,costo_centavos) values(pg_temp.id('e0',1),pg_temp.id('d1',1),500);
set local role authenticated;
select pg_temp.como(pg_temp.u(1));
do $$
declare ea uuid:=pg_temp.id('e0',1); b jsonb; trabajo jsonb; id uuid; lease uuid; eb uuid:=pg_temp.id('e0',2);
begin
 perform pg_temp.falla($q$select public.routero_solicitar_borrado('cuenta','ELIMINAR')$q$,'22023');
 perform pg_temp.falla($q$select public.routero_solicitar_borrado('cuenta','ELIMINAR MI CUENTA')$q$,'23514');
 perform pg_temp.falla(format('select public.routero_solicitar_borrado(''empresa'',''ELIMINAR EMPRESA'',%L)',eb),'42501');
 perform pg_temp.como(pg_temp.u(3));
 perform pg_temp.falla(format('select public.routero_solicitar_borrado(''empresa'',''ELIMINAR EMPRESA'',%L)',ea),'42501');
 perform pg_temp.como(pg_temp.u(5));
 b:=public.routero_solicitar_borrado('cuenta','ELIMINAR MI CUENTA');id:=(b->>'id')::uuid;
 if b->>'estado'<>'pendiente' then raise exception 'Solicitud no persistida';end if;
 if public.routero_solicitar_borrado('cuenta','ELIMINAR MI CUENTA')->>'id'<>id::text then raise exception 'Reintento duplicado';end if;
 if pg_temp.q(format('select count(*) from public.membresias where usuario_id=%L and activa',pg_temp.u(5)))<>0 then raise exception 'Cuenta no congelada';end if;
 perform pg_temp.falla(format('select public.routero_borrado_tomar(%L)',id),'42501');
 perform pg_temp.falla(format('select routero_private.empresa_en_borrado(%L)',ea),'42501');
 perform pg_temp.como(pg_temp.u(1));
 if public.routero_estado_borrado(id) is not null then raise exception 'Se filtra solicitud ajena';end if;
 set local role service_role;
 trabajo:=public.routero_borrado_tomar(id);lease:=(trabajo->>'lease')::uuid;
 if public.routero_borrado_tomar(id) is not null then raise exception 'Lease no evita dos workers';end if;
 perform pg_temp.falla(format('select public.routero_borrado_datos(%L,%L)',id,gen_random_uuid()),'42501');
 perform public.routero_borrado_datos(id,lease);
 perform pg_temp.falla(format('select public.routero_borrado_completar(%L,%L)',id,lease),'55000');
 if pg_temp.q(format('select count(*) from public.rutas where empresa_id=%L and chofer_id is null',ea))<>1
   or pg_temp.q(format('select count(*) from public.ventas where empresa_id=%L',ea))<>1
   or pg_temp.q(format('select count(*) from public.membresias where usuario_id=%L',pg_temp.u(5)))<>0 then raise exception 'Historia o membresías';end if;
 if pg_temp.q('select count(*) from routero_private.evidencia_retenida')<>1 or pg_temp.q('select count(*) from public.legal_aceptaciones')<>0 then raise exception 'Retención mínima separada';end if;
 -- Simula Auth Admin deleteUser; la función pública no permite borrar a otro usuario.
 perform pg_temp.x(format('delete from auth.users where id=%L',pg_temp.u(5)));set local role service_role;
 perform public.routero_borrado_completar(id,lease);
 -- Stripe (política §8): B tiene suscripción y un cliente que A también usa; ese cliente no se borra mientras A exista.
 perform pg_temp.x(format('insert into routero_private.suscripciones(empresa_id,stripe_cliente,stripe_suscripcion) values(%L,''cus_compartido'',''sub_pruebaB'') on conflict(empresa_id) do update set stripe_cliente=excluded.stripe_cliente,stripe_suscripcion=excluded.stripe_suscripcion',eb));
 -- Registro de pago de B (política §7: se guarda hasta 6 años).
 perform pg_temp.x(format('insert into routero_private.suscripcion_pagos(empresa_id,id,monto_centavos,moneda,fecha,referencia) values(%L,''f1000000-0000-0000-0000-000000000001'',6900,''USD'',now(),''in_pruebaB'')',eb));
 perform pg_temp.x(format('insert into routero_private.suscripciones(empresa_id,stripe_cliente) values(%L,''cus_compartido'') on conflict(empresa_id) do update set stripe_cliente=excluded.stripe_cliente,stripe_suscripcion=null',ea));
 set local role authenticated;perform pg_temp.como(pg_temp.u(9));
 b:=public.routero_solicitar_borrado('empresa','ELIMINAR EMPRESA',eb);id:=(b->>'id')::uuid;
 -- Storage debe desaparecer por API antes de permitir el paso SQL.
 perform pg_temp.x(format('insert into storage.objects(bucket_id,name) values(''routero-fotos'',%L)',eb::text||'/foto.png'));
 set local role service_role;trabajo:=public.routero_borrado_tomar(id);lease:=(trabajo->>'lease')::uuid;
 if jsonb_array_length(trabajo->'fotos')<>1 then raise exception 'Manifiesto fotos';end if;
 if trabajo->'stripe' is distinct from '[{"suscripcion":"sub_pruebaB","cliente":null}]'::jsonb then raise exception 'Stripe de B: %',trabajo->'stripe';end if;
 perform pg_temp.falla(format('select public.routero_borrado_datos(%L,%L)',id,lease),'55000');
 perform pg_temp.x(format('delete from storage.objects where name=%L',eb::text||'/foto.png'));set local role service_role;
 perform public.routero_borrado_datos(id,lease);perform public.routero_borrado_completar(id,lease);
 if pg_temp.q(format('select count(*) from public.empresas where id=%L',eb))<>0 or pg_temp.q(format('select count(*) from auth.users where id=%L',pg_temp.u(9)))<>1 then raise exception 'Empresa vs cuenta';end if;
 if pg_temp.q(format('select count(*) from routero_private.suscripcion_pagos where empresa_id=%L',eb))<>0
    or pg_temp.q(format('select count(*) from routero_private.pagos_retenidos r join routero_private.borrados j on j.id=%L where r.empresa_id=%L and r.monto_centavos=6900 and r.moneda=''USD'' and r.referencia=''in_pruebaB'' and r.vence=j.creada_en+interval ''6 years''',id,eb))<>1
   then raise exception 'Pago de B no retenido 6 años';end if;
 -- Un miembro único acepta borrar también su empresa.
 set local role authenticated;perform pg_temp.como(pg_temp.u(11));
 b:=public.routero_solicitar_borrado('cuenta','ELIMINAR MI CUENTA');id:=(b->>'id')::uuid;
 if jsonb_array_length(b->'locales')<>1 then raise exception 'Único miembro';end if;
 set local role service_role;trabajo:=public.routero_borrado_tomar(id);lease:=(trabajo->>'lease')::uuid;
 perform public.routero_borrado_datos(id,lease);
 perform pg_temp.x(format('delete from auth.users where id=%L',pg_temp.u(11)));set local role service_role;
 perform public.routero_borrado_completar(id,lease);
 if pg_temp.q(format('select count(*) from public.empresas where id=%L',pg_temp.id('e0',3)))<>0 then raise exception 'Empresa vacía huérfana';end if;
 -- El creador puede salir si otro miembro ya tiene ambos permisos; la propiedad pasa a ese gestor.
 perform pg_temp.x(format('update public.membresias set perfil_id=(select id from public.perfiles where empresa_id=%L and plantilla=''dueno'') where empresa_id=%L and usuario_id=%L',ea,ea,pg_temp.u(2)));
 set local role authenticated;perform pg_temp.como(pg_temp.u(1));
 b:=public.routero_solicitar_borrado('cuenta','ELIMINAR MI CUENTA');id:=(b->>'id')::uuid;
 if pg_temp.q(format('select count(*) from public.empresas where id=%L and creador_id=%L',ea,pg_temp.u(2)))<>1 then raise exception 'Traspaso a gestor';end if;
 set local role service_role;trabajo:=public.routero_borrado_tomar(id);lease:=(trabajo->>'lease')::uuid;
 if trabajo->'stripe' is distinct from '[]'::jsonb then raise exception 'Salir de una empresa compartida no toca su Stripe';end if;
 perform public.routero_borrado_datos(id,lease);perform pg_temp.x(format('delete from auth.users where id=%L',pg_temp.u(1)));set local role service_role;
 perform public.routero_borrado_completar(id,lease);
 if pg_temp.q(format('select count(*) from public.ventas where empresa_id=%L',ea))<>1 then raise exception 'Borró ventas de la empresa compartida';end if;
 -- Eliminar una empresa con historia y todas sus dependencias, sin tocar las cuentas.
 set local role authenticated;perform pg_temp.como(pg_temp.u(2));
 b:=public.routero_solicitar_borrado('empresa','ELIMINAR EMPRESA',ea);id:=(b->>'id')::uuid;
 set local role service_role;trabajo:=public.routero_borrado_tomar(id);lease:=(trabajo->>'lease')::uuid;
 if trabajo->'stripe' is distinct from '[{"suscripcion":null,"cliente":"cus_compartido"}]'::jsonb then raise exception 'Stripe de A: %',trabajo->'stripe';end if;
 perform public.routero_borrado_datos(id,lease);perform public.routero_borrado_completar(id,lease);
 if pg_temp.q(format('select count(*) from public.empresas where id=%L',ea))<>0 or
    pg_temp.q(format('select count(*) from public.ventas where empresa_id=%L',ea))<>0 or
    pg_temp.q(format('select count(*) from routero_private.bajas where empresa_id=%L',ea))<>0 or
    pg_temp.q(format('select count(*) from public.bases where empresa_id=%L',ea))<>0 or
    pg_temp.q(format('select count(*) from auth.users where id=%L',pg_temp.u(2)))<>1 then raise exception 'Dependencias de empresa';end if;
 -- Vencimiento: el mantenimiento no requiere que haya trabajos pendientes.
 perform pg_temp.x('update routero_private.evidencia_retenida set vence=now()-interval ''1 second''');
 perform pg_temp.x('update routero_private.pagos_retenidos set vence=now()-interval ''1 second''');set local role service_role;
 perform public.routero_borrado_tomar(null);
 if pg_temp.q('select count(*) from routero_private.pagos_retenidos')<>0 then raise exception 'No vence el registro de pago';end if;
 if pg_temp.q('select count(*) from routero_private.evidencia_retenida')<>0 then raise exception 'No vence evidencia';end if;
end $$;
reset role;
set local role anon;
select pg_temp.falla($q$select public.routero_solicitar_borrado('cuenta','ELIMINAR MI CUENTA')$q$,'42501');
select pg_temp.falla($q$select public.routero_borrado_tomar(null)$q$,'42501');
reset role;
set local role authenticated;
select pg_temp.falla($q$select count(*) from routero_private.pagos_retenidos$q$,'42501');
rollback;
