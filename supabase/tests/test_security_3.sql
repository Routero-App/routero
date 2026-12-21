-- Independent review of security-1123b ("Security hardening" section of supabase/migrations/20261125000500_routero_esquema.sql; originally migration 20261123000900_routero_seguridad_3).
-- Only on a disposable PostgreSQL: everything is undone at the end.
begin;
insert into auth.users(id,email,email_confirmed_at)
 select ('af400000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, 'u' || n || '@seg3.test', now() from generate_series(1,20) n;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('af400000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.check_(ok boolean, msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%',msg; end if; end $$;
create function pg_temp.falla(sql text,codigo text) returns void language plpgsql as $$
begin begin execute sql; raise exception 'NO FALLO: %',sql;
exception when others then if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
  if sqlstate<>codigo then raise exception 'Esperado %, llegó %: % (%)',codigo,sqlstate,sqlerrm,left(sql,160); end if; end; end $$;
create function pg_temp.como(n integer) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, true) $$;
create function pg_temp.ip(h text) returns void language sql as $$ select set_config('request.headers', coalesce(h,''), true) $$;
create function pg_temp.perfil(nombre text, permisos text[], extra jsonb default '{}') returns jsonb language sql as
 $$ select jsonb_build_object('nombre', nombre, 'permisos', to_jsonb(permisos), 'alcance_ventas', 'propias_dia', 'pantalla_inicial', 'inicio') || extra $$;
create temp table ids(k text primary key, v uuid); grant all on ids to authenticated, service_role;
create function pg_temp.crear(u integer, k text) returns void language plpgsql as $$
begin perform pg_temp.como(u); insert into ids select k, (public.routero_crear_empresa('Seg3 ' || k)->>'empresa_id')::uuid; end $$;
create function pg_temp.e(k text) returns uuid language sql as $$ select v from ids where k = $1 $$;
grant execute on function pg_temp.crear(integer,text), pg_temp.e(text), pg_temp.u(integer) to authenticated, service_role;

-- ===== 1 and 5. A member whose profile already COVERS the Owner's permissions can't give themselves or others the Owner profile =====
set local role authenticated;
select pg_temp.crear(1,'P');
reset role;
create temp table pf(k text primary key, v uuid); grant all on pf to authenticated;
insert into pf select 'dueno', p.id from public.perfiles p where p.empresa_id = pg_temp.e('P') and p.plantilla = 'dueno';
-- "Almost owner": exact copy of the Owner's permissions, WITHOUT the template (the row is created by the administrator: the client can't)
insert into public.perfiles(empresa_id,id,nombre,permisos) select empresa_id, 'bf400000-0000-0000-0000-000000000001', 'Casi dueño', permisos from public.perfiles where id = (select v from pf where k='dueno');
insert into public.membresias(empresa_id,usuario_id,perfil_id,activa) values (pg_temp.e('P'), pg_temp.u(2), 'bf400000-0000-0000-0000-000000000001', true),
  (pg_temp.e('P'), pg_temp.u(3), (select p.id from public.perfiles p where p.empresa_id = pg_temp.e('P') and p.plantilla = 'vendedor'), true);
set local role authenticated;
select pg_temp.como(2);
select pg_temp.falla(format($q$select public.routero_asignar_perfil(%L,%L,%L,true)$q$, pg_temp.e('P'), pg_temp.u(2), (select v from pf where k='dueno')), '42501');
select pg_temp.falla(format($q$select public.routero_asignar_perfil(%L,%L,%L,true)$q$, pg_temp.e('P'), pg_temp.u(3), (select v from pf where k='dueno')), '42501');
select pg_temp.falla(format($q$select public.routero_cambiar_miembro(%L,%L,'dueno',true)$q$, pg_temp.e('P'), pg_temp.u(3)), '42501');
select pg_temp.falla(format($q$select public.routero_invitar_perfil(%L,'nuevo@seg3.test',%L)$q$, pg_temp.e('P'), (select v from pf where k='dueno')), '42501');
select pg_temp.falla(format($q$select public.routero_invitar_perfil(%L,'nuevo@seg3.test',%L)$q$, pg_temp.e('P'), (select id from public.perfiles where empresa_id = pg_temp.e('P') and plantilla = 'dueno')), '42501');
select pg_temp.falla(format($q$select public.routero_perfil_guardar(%L,%L)$q$, pg_temp.e('P'), pg_temp.perfil('Dueno', array['ver:inicio'], jsonb_build_object('id',(select v from pf where k='dueno'),'version',1))), '42501');
select pg_temp.falla(format($q$select public.routero_perfil_guardar(%L,%L)$q$, pg_temp.e('P'),
  (select (to_jsonb(p) - 'empresa_id' - 'revision' - 'plantilla') from public.perfiles p where p.id = (select v from pf where k='dueno'))), '42501');
select pg_temp.falla(format($q$select public.routero_perfil_eliminar(%L,%L)$q$, pg_temp.e('P'), (select v from pf where k='dueno')), '42501');
-- creating a profile with ALL the Owner's permissions does fit inside theirs (it isn't the template): it doesn't give the owner bypass
select pg_temp.check_(public.routero_perfil_guardar(pg_temp.e('P'), pg_temp.perfil('Copia', (select permisos from public.perfiles where id=(select v from pf where k='dueno'))))->>'estado' = 'aplicada', 'Una copia de permisos sin plantilla se puede crear');
reset role;
select pg_temp.check_(not exists(select 1 from public.perfiles where empresa_id = pg_temp.e('P') and plantilla = 'dueno' and id <> (select v from pf where k='dueno')), 'Solo hay un perfil de plantilla Dueño');
select pg_temp.check_(not routero_private.es_dueno_de(pg_temp.e('P'), pg_temp.u(2)) and routero_private.es_dueno_de(pg_temp.e('P'), pg_temp.u(1)), 'u2 no es dueño; el creador sí');
-- the owner does assign the Owner profile
set local role authenticated;
select pg_temp.como(1);
select pg_temp.check_(public.routero_asignar_perfil(pg_temp.e('P'), pg_temp.u(3), (select v from pf where k='dueno'), true)->>'estado' = 'aplicada', 'El dueño asigna el perfil Dueño');
select pg_temp.check_(public.routero_asignar_perfil(pg_temp.e('P'), pg_temp.u(3), (select p.id from public.perfiles p where p.empresa_id = pg_temp.e('P') and p.plantilla='vendedor'), true)->>'estado' = 'aplicada', 'y lo retira');

-- ===== 5. aceptar_invitacion checks the inviter again =====
create temp table inv(k text primary key, c text); grant all on inv to authenticated;
select pg_temp.como(1);
insert into inv select 'ok', public.routero_invitar_perfil(pg_temp.e('P'), 'u10@seg3.test', (select id from public.perfiles where empresa_id = pg_temp.e('P') and plantilla = 'vendedor'))->>'id';
insert into inv select 'degradado', public.routero_invitar_perfil(pg_temp.e('P'), 'u11@seg3.test', (select id from public.perfiles where empresa_id = pg_temp.e('P') and plantilla = 'despacho'))->>'id';
insert into inv select 'baja', public.routero_invitar_perfil(pg_temp.e('P'), 'u12@seg3.test', (select id from public.perfiles where empresa_id = pg_temp.e('P') and plantilla = 'despacho'))->>'id';
insert into inv select 'dueno', public.routero_invitar_perfil(pg_temp.e('P'),'u13@seg3.test',(select v from pf where k='dueno'))->>'id';
reset role;
select pg_temp.check_((select count(*) from routero_private.invitaciones where invitado_por = pg_temp.u(1)) = 4, 'La invitación recuerda quién invitó');
-- u2 (Almost owner, with equipo:gestionar) invites a seller; then loses permissions: the invitation no longer reaches
set local role authenticated;
select pg_temp.como(2);
insert into inv select 'u2', public.routero_invitar_perfil(pg_temp.e('P'), 'u14@seg3.test', (select id from public.perfiles where empresa_id = pg_temp.e('P') and plantilla = 'despacho'))->>'id';
reset role;
update public.perfiles set permisos = array['ver:inicio','equipo:gestionar'] where id = 'bf400000-0000-0000-0000-000000000001';
-- the owner (creator) moves the inviter of 'degradado' to a lower profile... (the inviter is the creator: always valid); u2 no longer covers 'despacho'
set local role authenticated;
select pg_temp.como(14);
select pg_temp.falla(format($q$select public.routero_aceptar_invitacion(%L::uuid)$q$, (select c from inv where k='u2')), '42501');
reset role;
select pg_temp.check_(not exists(select 1 from public.membresias where empresa_id = pg_temp.e('P') and usuario_id = pg_temp.u(14)), 'La invitación rechazada no crea membresía');
-- removed inviter
insert into public.membresias(empresa_id,usuario_id,perfil_id,activa) values (pg_temp.e('P'), pg_temp.u(5), (select p.id from public.perfiles p where p.empresa_id = pg_temp.e('P') and p.plantilla='despacho'), true);
update public.perfiles set permisos = (select permisos from public.perfiles where empresa_id = pg_temp.e('P') and plantilla = 'despacho') || array['equipo:gestionar'] where id = 'bf400000-0000-0000-0000-000000000001';
update public.perfiles set permisos = array['ver:inicio','equipo:gestionar'] where id = 'bf400000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.como(1);
insert into inv select 'u5', public.routero_invitar_perfil(pg_temp.e('P'), 'u15@seg3.test', (select id from public.perfiles where empresa_id = pg_temp.e('P') and plantilla = 'vendedor'))->>'id';
reset role;
update routero_private.invitaciones set invitado_por = pg_temp.u(2) where correo = 'u15@seg3.test';
update public.membresias set activa = false where empresa_id = pg_temp.e('P') and usuario_id = pg_temp.u(2);
set local role authenticated;
select pg_temp.como(15);
select pg_temp.falla(format($q$select public.routero_aceptar_invitacion(%L::uuid)$q$, (select c from inv where k='u5')), '42501');
-- the Owner invitation from an inviter who's no longer owner doesn't work; the legitimate ones are accepted
select pg_temp.como(10);
select pg_temp.check_(public.routero_aceptar_invitacion((select c::uuid from inv where k='ok'))->>'rol' = 'vendedor', 'Invitación legítima: se acepta');
reset role;
-- invitation without an inviter (can't be created through the API; only a tampered row): never
update routero_private.invitaciones set invitado_por = null where correo = 'u13@seg3.test';
set local role authenticated;
select pg_temp.como(13);
select pg_temp.falla(format($q$select public.routero_aceptar_invitacion(%L::uuid)$q$, (select c from inv where k='dueno')), '42501');
reset role;
-- invitation to Owner made by someone no longer owner (their Owner profile was removed on transfer): 42501
update routero_private.invitaciones set invitado_por = pg_temp.u(3) where correo = 'u13@seg3.test';
update public.membresias set perfil_id = (select p.id from public.perfiles p where p.empresa_id = pg_temp.e('P') and p.plantilla='vendedor') where empresa_id = pg_temp.e('P') and usuario_id = pg_temp.u(3);
set local role authenticated;
select pg_temp.como(13);
select pg_temp.falla(format($q$select public.routero_aceptar_invitacion(%L::uuid)$q$, (select c from inv where k='dueno')), '42501');
reset role;
update routero_private.invitaciones set invitado_por = pg_temp.u(1) where correo = 'u13@seg3.test';
set local role authenticated;
select pg_temp.como(13);
select pg_temp.check_(public.routero_aceptar_invitacion((select c::uuid from inv where k='dueno'))->>'rol' = 'dueno', 'El dueño sí invita al Dueño');
reset role;

-- ===== 2. Normalized email: +tag on every domain =====
select pg_temp.check_(routero_private.correo_normalizado('User+1@Outlook.com') = 'user@outlook.com', '+etiqueta fuera en Outlook');
select pg_temp.check_(routero_private.correo_normalizado('a.b+x@corp.com') = 'a.b@corp.com', 'En otros dominios los puntos se conservan');
select pg_temp.check_(routero_private.correo_normalizado(' Dot.Ted+Uno@GoogleMail.com ') = 'dotted@gmail.com', 'Gmail: puntos y etiqueta');
select pg_temp.check_(routero_private.correo_normalizado('+solo@corp.com') = '+solo@corp.com', 'Sin parte local antes del +: se conserva');
update auth.users set email = 'Mismo.Usuario+uno@outlook.com' where id = pg_temp.u(16);
update auth.users set email = 'mismo.usuario+DOS@outlook.com' where id = pg_temp.u(17);
update auth.users set email = 'mismo.usuario@outlook.com' where id = pg_temp.u(18);
update auth.users set email = 'otro.usuario+uno@outlook.com' where id = pg_temp.u(19);
set local role authenticated;
select pg_temp.crear(16,'M1'); select pg_temp.crear(17,'M2'); select pg_temp.crear(18,'M3'); select pg_temp.crear(19,'M4');
reset role;
select pg_temp.check_(routero_private.estado_suscripcion(pg_temp.e('M1'))->>'estado' = 'prueba', 'Primer registro: prueba');
select pg_temp.check_(routero_private.estado_suscripcion(pg_temp.e('M2'))->>'prueba_negada' = 'cuenta' and routero_private.estado_suscripcion(pg_temp.e('M3'))->>'prueba_negada' = 'cuenta', 'user+n@outlook.com y user@outlook.com comparten prueba');
select pg_temp.check_(routero_private.estado_suscripcion(pg_temp.e('M4'))->>'estado' = 'prueba', 'Otro usuario: con prueba');

-- ===== 3. ip_cliente: último x-forwarded-for, cubo desconocida =====
select pg_temp.ip('{"x-forwarded-for":"198.51.100.1, 203.0.113.60"}');
select pg_temp.check_(routero_private.ip_cliente() = '203.0.113.60', 'Sin Cloudflare: el ÚLTIMO x-forwarded-for, no el primero que escribe el cliente');
select pg_temp.ip('{"x-forwarded-for":"1.2.3.4, 203.0.113.60","cf-connecting-ip":"203.0.113.61"}');
select pg_temp.check_(routero_private.ip_cliente() = '203.0.113.61', 'cf-connecting-ip manda');
select pg_temp.ip('{"x-forwarded-for":"1.2.3.4","x-real-ip":"203.0.113.62"}');
select pg_temp.check_(routero_private.ip_cliente() = '1.2.3.4', 'x-forwarded-for antes que x-real-ip');
select pg_temp.ip('{"x-real-ip":"203.0.113.62"}');
select pg_temp.check_(routero_private.ip_cliente() = '203.0.113.62', 'x-real-ip');
select pg_temp.ip('{"x-forwarded-for":"basura, 10.0.0.1"}');
select pg_temp.check_(routero_private.ip_cliente() = 'desconocida', 'Nada utilizable: cubo desconocida');
select pg_temp.ip(null);
select pg_temp.check_(routero_private.ip_cliente() is null, 'Sin request.headers: sin control');
-- the bucket is limited like any IP: faking or removing headers doesn't give away trials
insert into auth.users(id,email,email_confirmed_at) select ('af400000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, 'u' || n || '@seg3.test', now() from generate_series(21,26) n;
set local role authenticated;
select pg_temp.ip('{"user-agent":"x"}');
select pg_temp.crear(21,'D1'); select pg_temp.crear(22,'D2'); select pg_temp.crear(23,'D3'); select pg_temp.crear(24,'D4'); select pg_temp.crear(25,'D5'); select pg_temp.crear(26,'D6');
select pg_temp.ip(null);
reset role;
select pg_temp.check_((select count(*) from ids where k in ('D1','D2','D3','D4','D5') and routero_private.estado_suscripcion(pg_temp.e(k))->>'estado' = 'prueba')=5
  and routero_private.estado_suscripcion(pg_temp.e('D6'))->>'prueba_negada' = 'ip', 'El cubo desconocida admite 5 pruebas y la sexta sale sin prueba');

-- ===== 4. guardar_marca: sitioWeb, email, telefono =====
set local role authenticated;
select pg_temp.como(1);
select pg_temp.check_(public.routero_guardar_marca(pg_temp.e('P'), '{"sitioWeb":"https://ejemplo.test/a?b=1","email":"ventas@ejemplo.test","telefono":"+1 (215) 555-0142"}')->>'estado' = 'aplicada', 'Sitio web, correo y teléfono válidos');
select pg_temp.check_(public.routero_guardar_marca(pg_temp.e('P'), '{"sitioWeb":"http://ejemplo.test","email":"","telefono":""}')->>'estado' = 'aplicada', 'http y vacíos');
select pg_temp.falla(format($q$select public.routero_guardar_marca(%L,%L)$q$, pg_temp.e('P'), m), '22023')
from (values ('{"sitioWeb":"javascript:alert(1)"}'),('{"sitioWeb":"data:text/html,x"}'),('{"sitioWeb":"ftp://x.test"}'),('{"sitioWeb":"ejemplo.test"}'),('{"sitioWeb":"https://x.test/\"a"}'),('{"sitioWeb":"https://x test"}'),
  ('{"email":"no-es-correo"}'),('{"email":"a@b"}'),('{"email":"a b@c.co"}'),('{"email":"<a@b.co>"}'),
  ('{"telefono":"215-555-0142 ext <b>"}'),('{"telefono":"abc"}'),('{"telefono":"215.555.0142"}')) as t(m);
reset role;
rollback;
select 'SEGURIDAD 3 OK' as resultado;
