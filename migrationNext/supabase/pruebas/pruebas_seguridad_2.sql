-- Segunda revisión de seguridad (sección "Security hardening" de supabase/migrations/20261125000500_routero_esquema.sql; originalmente la migración 20261123000800_routero_seguridad_2): S-14 perfiles:editar no es "dueño",
-- S-15 prueba gratis por correo + ip_cliente(), S-07 validación de la marca, tope de empresas por creador.
-- Solo en un PostgreSQL desechable: todo se deshace al final.
begin;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
insert into auth.users(id,email,email_confirmed_at)
 select ('af300000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, 'u' || n || '@seg2.test', now() from generate_series(1,40) n;
update auth.users set email = 'Dot.Ted+Uno@Gmail.com' where id = 'af300000-0000-0000-0000-000000000020';
create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('af300000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.check_(ok boolean, msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%',msg; end if; end $$;
create function pg_temp.falla(sql text,codigo text) returns void language plpgsql as $$
begin begin execute sql; raise exception 'NO FALLO: %',sql;
exception when others then if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
  if sqlstate<>codigo then raise exception 'Esperado %, llegó %: % (%)',codigo,sqlstate,sqlerrm,left(sql,160); end if; end; end $$;
create function pg_temp.como(n integer) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, true) $$;
create function pg_temp.ip(h text) returns void language sql as $$ select set_config('request.headers', coalesce(h,''), true) $$;
create function pg_temp.perfil(nombre text, permisos text[], extra jsonb default '{}') returns jsonb language sql as
 $$ select jsonb_build_object('nombre', nombre, 'permisos', to_jsonb(permisos), 'alcance_ventas', 'propias_dia', 'pantalla_inicial', 'inicio') || extra $$;
create temp table ids(k text primary key, v uuid);
grant all on ids to authenticated, service_role;
create function pg_temp.crear(u integer, k text) returns void language plpgsql as $$
begin perform pg_temp.como(u); insert into ids select k, (public.routero_crear_empresa('Seg2 ' || k)->>'empresa_id')::uuid; end $$;
create function pg_temp.e(k text) returns uuid language sql as $$ select v from ids where k = $1 $$;
grant execute on function pg_temp.crear(integer,text), pg_temp.e(text), pg_temp.u(integer) to authenticated, service_role;

-- ===== S-14. perfiles:editar no es "dueño" =====
set local role authenticated;
select pg_temp.crear(1,'P');                                  -- u1 = creador (dueño)
create temp table pf(k text primary key, v uuid); grant all on pf to authenticated;
select pg_temp.como(1);
insert into pf select 'admin', (public.routero_perfil_guardar(pg_temp.e('P'), pg_temp.perfil('Admin de perfiles', array['ver:inicio','equipo:gestionar','perfiles:editar','catalogo:editar']))->>'perfil_id')::uuid;
insert into pf select 'menor', (public.routero_perfil_guardar(pg_temp.e('P'), pg_temp.perfil('Solo catalogo', array['ver:inicio','catalogo:editar']))->>'perfil_id')::uuid;
insert into pf select 'poderoso', (public.routero_perfil_guardar(pg_temp.e('P'), pg_temp.perfil('Con costos', array['ver:inicio','costos:ver','venta:anular']))->>'perfil_id')::uuid;
reset role;
insert into pf select 'dueno', p.id from public.perfiles p where p.empresa_id = pg_temp.e('P') and p.plantilla = 'dueno';
insert into public.membresias(empresa_id,usuario_id,perfil_id,activa) values
  (pg_temp.e('P'), pg_temp.u(2), (select v from pf where k='admin'), true),
  (pg_temp.e('P'), pg_temp.u(3), (select v from pf where k='menor'), true);
set local role authenticated;
select pg_temp.como(2);                                       -- u2: perfiles:editar + equipo:gestionar, pero NO es el dueño
-- darse (o dar) el perfil Dueño o uno más poderoso
select pg_temp.falla(format($q$select public.routero_asignar_perfil(%L,%L,%L,true)$q$, pg_temp.e('P'), pg_temp.u(2), (select v from pf where k='dueno')), '42501');
select pg_temp.falla(format($q$select public.routero_asignar_perfil(%L,%L,%L,true)$q$, pg_temp.e('P'), pg_temp.u(3), (select v from pf where k='dueno')), '42501');
select pg_temp.falla(format($q$select public.routero_asignar_perfil(%L,%L,%L,true)$q$, pg_temp.e('P'), pg_temp.u(3), (select v from pf where k='poderoso')), '42501');
select pg_temp.falla(format($q$select public.routero_cambiar_miembro(%L,%L,'dueno',true)$q$, pg_temp.e('P'), pg_temp.u(2)), '42501');
select pg_temp.falla(format($q$select public.routero_invitar_perfil(%L,'x@seg2.test',%L)$q$, pg_temp.e('P'), (select v from pf where k='dueno')), '42501');
select pg_temp.falla(format($q$select public.routero_invitar(%L,'x@seg2.test','dueno')$q$, pg_temp.e('P')), '42501');
-- agregarse permisos al perfil que tiene
select pg_temp.falla(format($q$select public.routero_perfil_guardar(%L,%L)$q$, pg_temp.e('P'),
  (select (to_jsonb(p) - 'empresa_id' - 'revision' - 'plantilla' - 'permisos') || jsonb_build_object('permisos', to_jsonb(p.permisos || array['costos:ver'])) from public.perfiles p where p.id = (select v from pf where k='admin'))), '42501');
-- crear un perfil con permisos que no tiene, o editar uno que no cabe en los suyos (Dueño, "Con costos")
select pg_temp.falla(format($q$select public.routero_perfil_guardar(%L,%L)$q$, pg_temp.e('P'), pg_temp.perfil('Mas', array['ver:inicio','costos:ver'])), '42501');
select pg_temp.falla(format($q$select public.routero_perfil_guardar(%L,%L)$q$, pg_temp.e('P'), pg_temp.perfil('Copia', (select permisos from public.perfiles where id=(select v from pf where k='dueno')))), '42501');
select pg_temp.falla(format($q$select public.routero_perfil_guardar(%L,%L)$q$, pg_temp.e('P'),
  pg_temp.perfil('Con costos', array['ver:inicio'], jsonb_build_object('id', (select v from pf where k='poderoso'), 'version', 1))), '42501');
select pg_temp.falla(format($q$select public.routero_perfil_guardar(%L,%L)$q$, pg_temp.e('P'),
  pg_temp.perfil('Dueno', array['ver:inicio'], jsonb_build_object('id', (select v from pf where k='dueno'), 'version', 1))), '42501');
select pg_temp.falla(format($q$select public.routero_perfil_eliminar(%L,%L)$q$, pg_temp.e('P'), (select v from pf where k='poderoso')), '42501');
select pg_temp.falla(format($q$select public.routero_perfil_eliminar(%L,%L)$q$, pg_temp.e('P'), (select v from pf where k='dueno')), '42501');
-- lo que sí cabe en sus permisos
select pg_temp.check_(public.routero_asignar_perfil(pg_temp.e('P'), pg_temp.u(3), (select v from pf where k='menor'), true)->>'estado' = 'aplicada', 'u2 asigna un perfil menor');
select pg_temp.check_(public.routero_invitar_perfil(pg_temp.e('P'),'x@seg2.test',(select v from pf where k='menor'))->>'perfil' = 'Solo catalogo', 'u2 invita con un perfil menor');
create temp table pf2(v uuid); grant all on pf2 to authenticated;
insert into pf2 select (public.routero_perfil_guardar(pg_temp.e('P'), pg_temp.perfil('Hecho por u2', array['ver:inicio','catalogo:editar']))->>'perfil_id')::uuid;
select pg_temp.check_(public.routero_perfil_guardar(pg_temp.e('P'), pg_temp.perfil('Hecho por u2 (b)', array['ver:inicio'], jsonb_build_object('id',(select v from pf2),'version',1)))->>'estado' = 'aplicada', 'u2 edita un perfil que cabe en los suyos');
select pg_temp.check_(public.routero_perfil_eliminar(pg_temp.e('P'), (select v from pf2))->>'estado' = 'aplicada', 'u2 elimina un perfil libre que cabe en los suyos');
-- el creador sigue pudiendo todo
select pg_temp.como(1);
select pg_temp.check_(public.routero_asignar_perfil(pg_temp.e('P'), pg_temp.u(3), (select v from pf where k='poderoso'), true)->>'estado' = 'aplicada', 'El creador asigna cualquier perfil');
select pg_temp.check_(public.routero_perfil_guardar(pg_temp.e('P'), pg_temp.perfil('Con todo', array['ver:inicio','costos:ver','venta:anular','equipo:gestionar']))->>'estado' = 'aplicada', 'El creador crea perfiles con cualquier permiso');
select pg_temp.check_(public.routero_perfil_guardar(pg_temp.e('P'), pg_temp.perfil('Con costos 2', array['ver:inicio','costos:ver'], jsonb_build_object('id',(select v from pf where k='poderoso'),'version',1)))->>'estado' = 'aplicada', 'El creador edita cualquier perfil');
reset role;
-- Empresa sin creador registrado: quien tiene el perfil Dueño (plantilla) sigue siendo el dueño; quien solo tiene perfiles:editar no
insert into public.empresas(id,nombre,creador_id) values ('ef300000-0000-0000-0000-000000000001','Sin creador',null);
insert into public.membresias(empresa_id,usuario_id,rol,activa) values ('ef300000-0000-0000-0000-000000000001', pg_temp.u(11), 'dueno', true);
insert into public.perfiles(empresa_id,id,nombre,permisos) values ('ef300000-0000-0000-0000-000000000001','bf300000-0000-0000-0000-000000000001','Gestor',array['ver:inicio','equipo:gestionar','perfiles:editar']);
insert into public.membresias(empresa_id,usuario_id,perfil_id,activa) values ('ef300000-0000-0000-0000-000000000001', pg_temp.u(12), 'bf300000-0000-0000-0000-000000000001', true);
set local role authenticated;
select pg_temp.como(11);
select pg_temp.check_(public.routero_perfil_guardar('ef300000-0000-0000-0000-000000000001', pg_temp.perfil('Todo', array['ver:inicio','costos:ver','venta:anular']))->>'estado' = 'aplicada', 'El titular del perfil Dueño crea perfiles con cualquier permiso');
select pg_temp.como(12);
select pg_temp.falla($q$select public.routero_perfil_guardar('ef300000-0000-0000-0000-000000000001', '{"nombre":"Mas","permisos":["ver:inicio","costos:ver"],"alcance_ventas":"propias_dia","pantalla_inicial":"inicio"}')$q$, '42501');
reset role;
select pg_temp.check_(not has_function_privilege('authenticated','routero_private.perfil_guardar_sin_tope(uuid,jsonb)','execute') and not has_function_privilege('authenticated','routero_private.perfil_eliminar_sin_tope(uuid,uuid)','execute')
  and not has_function_privilege('authenticated','routero_private.es_dueno(uuid)','execute'), 'Las funciones sin tope y es_dueno no son ejecutables por authenticated');

-- ===== Tope de empresas por creador =====
set local role authenticated;
select pg_temp.crear(30,'T1'); select pg_temp.crear(30,'T2'); select pg_temp.crear(30,'T3'); select pg_temp.crear(30,'T4'); select pg_temp.crear(30,'T5');
select pg_temp.falla($q$select public.routero_crear_empresa('Una más')$q$, '22023');
select pg_temp.como(31);
select pg_temp.crear(31,'T6');                                -- el tope es por creador
reset role;
select pg_temp.check_((select count(*) from public.empresas where creador_id = pg_temp.u(30)) = 5, 'El creador tiene exactamente 5 empresas');

-- ===== S-15. Prueba gratis también por correo =====
select pg_temp.check_(routero_private.correo_normalizado('  Dot.Ted+Uno@GoogleMail.com ') = 'dotted@gmail.com', 'Gmail: sin puntos, sin +etiqueta, googlemail = gmail');
select pg_temp.check_(routero_private.correo_normalizado('A.B+x@Corp.com') = 'a.b@corp.com', 'Otros dominios: sin +etiqueta, con puntos');
select pg_temp.check_(routero_private.correo_normalizado('  ') is null and routero_private.correo_normalizado(null) is null, 'Sin correo: null');
insert into routero_private.politica_borrado(unico,evidencia_dias,fundamento) values(true,2,'Política ficticia, exclusivamente para la prueba') on conflict do nothing;
set local role authenticated;
select pg_temp.crear(20,'M1');
reset role;
select pg_temp.check_(routero_private.estado_suscripcion(pg_temp.e('M1'))->>'estado' = 'prueba', 'Primera cuenta con ese correo: prueba');
select pg_temp.check_(exists(select 1 from routero_private.pruebas_usadas where usuario_huella = routero_private.huella('usuario', pg_temp.u(20)::text) and correo_huella = routero_private.huella('correo','dotted@gmail.com')), 'Se guarda la huella del correo normalizado junto a la del usuario');
select pg_temp.check_(not exists(select 1 from routero_private.pruebas_usadas p where to_jsonb(p)::text ilike '%dotted%' or to_jsonb(p)::text ilike '%gmail%' or correo_huella !~ '^[0-9a-f]{64}$'), 'El correo no aparece en claro: solo huella hexadecimal');
select pg_temp.check_(routero_private.huella('correo','dotted@gmail.com') <> encode(sha256(convert_to('dotted@gmail.com','utf8')),'hex'), 'La huella del correo lleva sal');
-- eliminar CUENTA (flujo real: borrado de datos + Auth Admin) y registrarse de nuevo con el mismo correo (otro id, otra escritura)
create temp table borrado(id uuid); grant all on borrado to authenticated, service_role;
create temp table lease(l uuid); grant all on lease to service_role;
set local role authenticated;
select pg_temp.como(20);
insert into borrado select (public.routero_solicitar_borrado('cuenta','ELIMINAR MI CUENTA')->>'id')::uuid;
set local role service_role;
do $$ declare b uuid := (select id from borrado); t jsonb;
begin t := public.routero_borrado_tomar(b); insert into lease values ((t->>'lease')::uuid); perform public.routero_borrado_datos(b,(t->>'lease')::uuid); end $$;
reset role;
select count(*) as filas_antes from routero_private.pruebas_usadas \gset
delete from auth.users where id = pg_temp.u(20);
set local role service_role;
select public.routero_borrado_completar((select id from borrado),(select l from lease));
reset role;
select pg_temp.check_(not exists(select 1 from auth.users where id = pg_temp.u(20)), 'La cuenta se eliminó');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas) = :filas_antes, 'Eliminar la cuenta no borra el libro de pruebas (uid ni correo)');
update auth.users set email = v.e from (values (21,'DOTTED@googlemail.com'),(22,'otra.persona@gmail.com'),(23,'dotted@corp.test')) v(n,e) where id = pg_temp.u(v.n);
set local role authenticated;
select pg_temp.crear(21,'M2');       -- mismo Gmail (otra grafía, otro uid)
select pg_temp.crear(22,'M3');       -- correo distinto
select pg_temp.crear(23,'M4');       -- mismo local, otro dominio
reset role;
select pg_temp.check_(routero_private.estado_suscripcion(pg_temp.e('M2'))->>'estado' = 'vencida' and routero_private.estado_suscripcion(pg_temp.e('M2'))->>'prueba_negada' = 'cuenta', 'Misma persona (mismo correo normalizado) tras borrar la cuenta: sin prueba');
select pg_temp.check_(routero_private.estado_suscripcion(pg_temp.e('M3'))->>'estado' = 'prueba', 'Otro correo: con prueba');
select pg_temp.check_(routero_private.estado_suscripcion(pg_temp.e('M4'))->>'estado' = 'prueba', 'Mismo texto antes de @ pero otro dominio: con prueba');
select pg_temp.check_(not exists(select 1 from routero_private.pruebas_usadas where usuario_huella = routero_private.huella('usuario', pg_temp.u(21)::text)), 'Una cuenta rechazada por correo no agrega filas');
-- cambiar el correo de una cuenta nueva a uno ya usado tampoco da prueba; una cuenta con correo nulo se rige solo por su id
update auth.users set email = null where id = pg_temp.u(24) ;
set local role authenticated;
select pg_temp.crear(24,'M5');
reset role;
select pg_temp.check_(routero_private.estado_suscripcion(pg_temp.e('M5'))->>'estado' = 'prueba' and exists(select 1 from routero_private.pruebas_usadas where usuario_huella = routero_private.huella('usuario', pg_temp.u(24)::text) and correo_huella is null), 'Sin correo (p. ej. teléfono): se controla solo por id');

-- ===== ip_cliente(): cf-connecting-ip manda; sin él, x-real-ip y el PRIMER x-forwarded-for =====
select pg_temp.ip('{"cf-connecting-ip":"203.0.113.10","x-forwarded-for":"198.51.100.1, 203.0.113.99","x-real-ip":"198.51.100.2"}');
select pg_temp.check_(routero_private.ip_cliente() = '203.0.113.10', 'cf-connecting-ip tiene prioridad sobre cabeceras que escribe el cliente');
select pg_temp.ip('{"CF-Connecting-IP":"203.0.113.11"}');
select pg_temp.check_(routero_private.ip_cliente() = '203.0.113.11', 'Mayúsculas en el nombre de la cabecera');
select pg_temp.ip('{"cf-connecting-ip":"10.0.0.5","x-forwarded-for":"198.51.100.1"}');
select pg_temp.check_(routero_private.ip_cliente() = 'desconocida', 'cf-connecting-ip presente pero privada: no se cae a cabeceras falsificables (cubo desconocida)');
select pg_temp.ip('{"cf-connecting-ip":"no-es-ip","x-real-ip":"198.51.100.1"}');
select pg_temp.check_(routero_private.ip_cliente() = 'desconocida', 'cf-connecting-ip presente pero inválida: cubo desconocida');
select pg_temp.ip('{"cf-connecting-ip":"","x-real-ip":"198.51.100.2"}');
select pg_temp.check_(routero_private.ip_cliente() = '198.51.100.2', 'cf-connecting-ip vacía: se usa x-real-ip');
select pg_temp.ip('{"x-real-ip":"198.51.100.2","x-forwarded-for":"198.51.100.3"}');
select pg_temp.check_(routero_private.ip_cliente() = '198.51.100.3', 'Sin Cloudflare: x-forwarded-for (último valor) antes que x-real-ip');
select pg_temp.ip('{"x-forwarded-for":"198.51.100.3, 203.0.113.50, 10.0.0.1"}');
select pg_temp.check_(routero_private.ip_cliente() = '203.0.113.50', 'x-forwarded-for: el último valor público (el del proxy de confianza), no el primero que escribe el cliente');
select pg_temp.ip('{"x-real-ip":"192.168.1.1","x-forwarded-for":"198.51.100.4"}');
select pg_temp.check_(routero_private.ip_cliente() = '198.51.100.4', 'Sin Cloudflare: x-real-ip privada, sigue x-forwarded-for');
select pg_temp.ip('{"cf-connecting-ip":"2001:db8:1:2:abcd::5"}');
select pg_temp.check_(routero_private.ip_cliente() = '2001:db8:1:2::/64', 'IPv6 por /64');
select pg_temp.ip('{"x-real-ip":"198.51.100.8"}');
select pg_temp.check_(routero_private.ip_cliente() = '198.51.100.8', 'Solo x-real-ip');
select pg_temp.ip('{"user-agent":"x"}');
select pg_temp.check_(routero_private.ip_cliente() = 'desconocida', 'Cabeceras sin ninguna IP: cubo desconocida (falla cerrado)');
select pg_temp.ip('{"x-forwarded-for":"198.51.100.20, 198.51.100.21"}');
select pg_temp.check_(routero_private.ip_cliente() = '198.51.100.21', 'Dos valores: el último');
select pg_temp.ip(null);
select pg_temp.check_(routero_private.ip_cliente() is null, 'Sin request.headers (SQL administrativo): null');

-- ===== S-07. routero_guardar_marca =====
set local role authenticated;
select pg_temp.como(1);
select pg_temp.check_(public.routero_guardar_marca(pg_temp.e('P'), '{"nombre":"Mi Empresa & Hijos","nombreCorto":"MEH","eslogan":"Lo mejor","colorPrincipal":"#0B3D2E","colorAcento":"#c2410c","telefono":"+1 (555) 123-4567","email":"a@b.co","sitioWeb":"https://x.test","ciudad":"Camden","estado":"NJ","logo":"data:image/png;base64,iVBORw0KGgo=","logoEnRecibo":true}')->>'estado' = 'aplicada', 'Marca válida');
select pg_temp.check_((select nombre from public.empresas where id = pg_temp.e('P')) = 'Mi Empresa & Hijos', 'El nombre de la empresa sigue a la marca');
select pg_temp.check_(public.routero_guardar_marca(pg_temp.e('P'), '{"logo":"data:image/jpeg;base64,/9j/4AAQ"}')->>'estado' = 'aplicada', 'Logo jpeg');
select pg_temp.check_(public.routero_guardar_marca(pg_temp.e('P'), '{"logo":"data:image/webp;base64,UklGRg=="}')->>'estado' = 'aplicada', 'Logo webp');
select pg_temp.check_(public.routero_guardar_marca(pg_temp.e('P'), '{"logo":"https://cdn.ejemplo.test/logo.png?v=2"}')->>'estado' = 'aplicada', 'Logo con URL https');
select pg_temp.check_(public.routero_guardar_marca(pg_temp.e('P'), '{"nombre":"Mi Empresa","logo":"","colorPrincipal":"","telefono":null,"logoEnRecibo":false}')->>'estado' = 'aplicada', 'Logo vacío, color vacío y null se aceptan');
select pg_temp.falla(format($q$select public.routero_guardar_marca(%L,%L)$q$, pg_temp.e('P'), m), '22023')
from (values
 ('{"nombre":"<script>alert(1)</script>"}'), ('{"nombre":"a>b"}'), ('{"eslogan":"<img src=x onerror=alert(1)>"}'), ('{"ciudad":"a\u0007b"}'), ('{"nombre":"línea\nnueva"}'),
 ('{"nombre":"' || repeat('a',121) || '"}'), ('{"nombreCorto":"' || repeat('a',41) || '"}'), ('{"eslogan":"' || repeat('a',201) || '"}'),
 ('{"nombre":123}'), ('{"nombre":["x"]}'), ('{"nombre":{"a":1}}'), ('{"logoEnRecibo":"si"}'), ('{"logoEnRecibo":1}'),
 ('{"logo":"javascript:alert(1)"}'), ('{"logo":"data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="}'), ('{"logo":"data:text/html;base64,PHNjcmlwdD4="}'),
 ('{"logo":"http://x.test/logo.png"}'), ('{"logo":"https://x.test/\"onerror=alert(1)"}'), ('{"logo":"https://x.test/a b"}'), ('{"logo":"data:image/png;base64,AAAA\"><script>"}'),
 ('{"logo":"data:image/png,AAAA"}'), ('{"logo":123}'), ('{"logo":{"a":1}}'),
 ('{"logo":"data:image/png;base64,' || repeat('A',280000) || '"}'), ('{"logo":"https://x.test/' || repeat('a',500) || '"}'),
 ('{"colorPrincipal":"red"}'), ('{"colorPrincipal":"#12345"}'), ('{"colorAcento":"#GGGGGG"}'), ('{"colorAcento":"url(javascript:1)"}'),
 ('{"hack":1}'), ('[1]'), ('"texto"')) as t(m);
select pg_temp.check_((select marca->>'nombre' from public.empresas where id = pg_temp.e('P')) = 'Mi Empresa', 'Las marcas rechazadas no cambiaron nada');
select pg_temp.como(3);
select pg_temp.falla(format($q$select public.routero_guardar_marca(%L,'{"nombre":"x"}')$q$, pg_temp.e('P')), '42501');
reset role;
rollback;
select 'SEGURIDAD 2 OK' as resultado;
