-- S-03: una sola prueba gratis por cuenta y máximo 5 por IP cada 30 días (opción C, 20261205000300; antes 2 cada 180 días) y el operador puede conceder una prueba rechazada (sección "Free trial control" de supabase/migrations/20261125000500_routero_esquema.sql; originalmente la migración 20261123000300_routero_prueba_unica).
-- Solo en un PostgreSQL desechable: todo se deshace al final.
begin;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
insert into auth.users(id,email,email_confirmed_at)
 select ('af200000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, 'u' || n || '@unica.test', now() from generate_series(1,60) n;
insert into routero_private.operadores(usuario_id) values('af200000-0000-0000-0000-000000000019');
create function pg_temp.check_(ok boolean, msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%',msg; end if; end $$;
create function pg_temp.falla(sql text,codigo text) returns void language plpgsql as $$
begin begin execute sql; raise exception 'NO FALLO: %',sql;
exception when others then if sqlstate<>codigo then raise exception 'Esperado %, llegó %: %',codigo,sqlstate,sqlerrm; end if; end; end $$;
create function pg_temp.actor(u integer) returns void language sql as $$ select set_config('request.jwt.claim.sub','af200000-0000-0000-0000-'||lpad(u::text,12,'0'),true) $$;
create function pg_temp.ip(h text) returns void language sql as $$ select set_config('request.headers', coalesce(h,''), true) $$;
create temp table ids(k text primary key, v uuid);
grant all on ids to authenticated, service_role, anon;
-- Crea una empresa como la persona u y guarda su id con la clave k.
create function pg_temp.crear(u integer, k text) returns void language plpgsql as $$
begin perform pg_temp.actor(u); insert into ids select k, (public.routero_crear_empresa('Prueba ' || k)->>'empresa_id')::uuid; end $$;
create function pg_temp.e(k text) returns uuid language sql as $$ select v from ids where k = $1 $$;
create function pg_temp.plan(k text) returns jsonb language sql as $$ select routero_private.estado_suscripcion(pg_temp.e(k)) $$;
grant execute on function pg_temp.crear(integer,text), pg_temp.e(text) to authenticated, service_role, anon;

-- ===== Cuenta: crea, usa la prueba, borra la empresa y vuelve a crear =====
set local role authenticated;
select pg_temp.crear(1,'A1');
reset role;
select pg_temp.check_(pg_temp.plan('A1')->>'estado' = 'prueba' and not (pg_temp.plan('A1')->>'solo_lectura')::boolean and pg_temp.plan('A1')->>'prueba_negada' is null,'La primera empresa de una cuenta recibe prueba');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where creada_en >= now() - interval '1 minute' and ip_huella is null)=1,'Se registró la prueba (sin cabecera de IP: sin huella de IP)');
-- El dueño borra su empresa (flujo real de eliminación) y la huella de la prueba se queda.
insert into routero_private.politica_borrado(unico,evidencia_dias,fundamento) values(true,2,'Política ficticia, exclusivamente para la prueba');
set local role authenticated;
select pg_temp.actor(1);
create temp table borrado(id uuid); grant all on borrado to authenticated, service_role;
insert into borrado select (public.routero_solicitar_borrado('empresa','ELIMINAR EMPRESA',pg_temp.e('A1'))->>'id')::uuid;
set local role service_role;
do $$ declare b uuid := (select id from borrado); t jsonb; l uuid;
begin t := public.routero_borrado_tomar(b); l := (t->>'lease')::uuid; perform public.routero_borrado_datos(b,l); perform public.routero_borrado_completar(b,l); end $$;
reset role;
select pg_temp.check_(not exists(select 1 from public.empresas where id=pg_temp.e('A1')),'La empresa A1 se eliminó');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where creada_en >= now() - interval '1 minute')=1,'Eliminar la empresa no borra el registro de la prueba usada');
set local role authenticated;
select pg_temp.crear(1,'A2');
reset role;
select pg_temp.check_(pg_temp.plan('A2')->>'estado' = 'vencida' and (pg_temp.plan('A2')->>'solo_lectura')::boolean and pg_temp.plan('A2')->>'prueba_negada' = 'cuenta','La misma cuenta, empresa nueva: sin prueba (vencida, solo lectura, motivo cuenta)');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where creada_en >= now() - interval '1 minute')=1,'Una cuenta sin prueba no agrega filas');
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.check_(public.routero_acceso_plan(pg_temp.e('A2'))->>'prueba_negada' = 'cuenta' and (public.routero_acceso_plan(pg_temp.e('A2'))->>'solo_lectura')::boolean,'Los miembros ven el motivo (routero_acceso_plan)');
select pg_temp.check_(public.routero_mi_plan(pg_temp.e('A2'))->>'prueba_negada' = 'cuenta','El dueño ve el motivo en "My plan"');
select pg_temp.falla(format($q$select public.routero_guardar_personalizacion(%L,'{}')$q$,pg_temp.e('A2')),'P0402');
-- Una tercera y cuarta empresa tampoco reciben prueba
select pg_temp.crear(1,'A3');
select pg_temp.check_(public.routero_mi_plan(pg_temp.e('A3'))->>'prueba_negada' = 'cuenta','Cada empresa nueva de la misma cuenta sigue sin prueba');

-- ===== El dueño no puede saltarse el control =====
select pg_temp.falla($q$update routero_private.suscripciones set estado='prueba', fin_prueba=now()+interval '14 days', prueba_negada=null$q$,'42501');
select pg_temp.falla($q$select * from routero_private.pruebas_usadas$q$,'42501');
select pg_temp.falla($q$select * from routero_private.secretos$q$,'42501');
select pg_temp.falla($q$delete from routero_private.pruebas_usadas$q$,'42501');
select pg_temp.falla($q$select routero_private.consumir_prueba('af200000-0000-0000-0000-000000000005')$q$,'42501');
select pg_temp.falla($q$select routero_private.huella('usuario','x')$q$,'42501');
select pg_temp.falla(format($q$select public.routero_operador_cambiar(%L,1,'0f200000-0000-0000-0000-000000000001','{"estado":"prueba","fin_prueba":"2030-01-01T00:00:00Z"}','Trampa')$q$,pg_temp.e('A2')),'42501');
select pg_temp.falla(format($q$update public.empresas set creador_id=null where id=%L$q$,pg_temp.e('A2')),'42501');
-- Cabeceras mentirosas no cambian nada para quien ya gastó su prueba
select pg_temp.ip('{"x-forwarded-for":"198.51.100.250"}');
select pg_temp.crear(1,'A4');
select pg_temp.check_(public.routero_mi_plan(pg_temp.e('A4'))->>'prueba_negada' = 'cuenta','Cambiar la IP no devuelve la prueba a una cuenta que ya la usó');
select pg_temp.ip(null);

-- ===== El operador sí concede y extiende =====
select pg_temp.actor(19);
select pg_temp.check_(public.routero_soy_operador(),'Operador de la prueba');
select public.routero_operador_cambiar(pg_temp.e('A2'),1,'0f200000-0000-0000-0000-000000000002',jsonb_build_object('estado','prueba','fin_prueba',now()+interval '14 days'),'Concesión manual de prueba');
select pg_temp.actor(1);
select pg_temp.check_(public.routero_mi_plan(pg_temp.e('A2'))->>'estado' = 'prueba' and not (public.routero_mi_plan(pg_temp.e('A2'))->>'solo_lectura')::boolean and public.routero_mi_plan(pg_temp.e('A2'))->>'prueba_negada' is null,'El operador concedió: prueba activa, escritura permitida, sin motivo de rechazo');
select public.routero_guardar_personalizacion(pg_temp.e('A2'),'{}');
select pg_temp.actor(19);
select public.routero_operador_cambiar(pg_temp.e('A2'),2,'0f200000-0000-0000-0000-000000000003',jsonb_build_object('fin_prueba',now()+interval '30 days'),'Extensión manual');
select pg_temp.check_((public.routero_operador_empresas('Prueba A2')->0->>'dias_prueba')::int >= 29,'El operador extendió la prueba');
-- Al vencer esa prueba concedida, el motivo ya no es "sin prueba"
reset role;
update routero_private.suscripciones set fin_prueba = now() - interval '1 day' where empresa_id = pg_temp.e('A2');
select pg_temp.check_(pg_temp.plan('A2')->>'estado' = 'vencida' and pg_temp.plan('A2')->>'prueba_negada' is null,'Una prueba concedida que vence no muestra el motivo "sin prueba"');

-- ===== IP: 6 cuentas desde la misma IP → la sexta sin prueba (límite 5 cada 30 días) =====
set local role authenticated;
select pg_temp.ip('{"x-forwarded-for":"203.0.113.7, 10.0.0.1"}');
select pg_temp.crear(2,'B1');
select pg_temp.ip('{"x-forwarded-for":"203.0.113.7"}');
select pg_temp.crear(3,'B2');
select pg_temp.ip('{"cf-connecting-ip":"203.0.113.7"}');   -- la misma IP por otra cabecera
select pg_temp.crear(4,'B3');
select pg_temp.ip('{"x-forwarded-for":"203.0.113.7"}');
select pg_temp.crear(5,'B4');
select pg_temp.crear(26,'B5');
select pg_temp.crear(27,'B6');
select pg_temp.ip('{"x-forwarded-for":"203.0.113.8"}');    -- otra IP
select pg_temp.crear(28,'B7');
select pg_temp.ip(null);
reset role;
select pg_temp.check_((select count(*) from ids where k in ('B1','B2','B3','B4','B5') and pg_temp.plan(k)->>'estado' = 'prueba')=5,'Las cinco primeras cuentas de una IP reciben prueba');
select pg_temp.check_(pg_temp.plan('B6')->>'estado' = 'vencida' and pg_temp.plan('B6')->>'prueba_negada' = 'ip' and (pg_temp.plan('B6')->>'solo_lectura')::boolean,'La sexta cuenta desde la misma IP se crea sin prueba (motivo ip)');
select pg_temp.check_(pg_temp.plan('B7')->>'estado' = 'prueba','Otra IP: con prueba');
select pg_temp.check_(not exists(select 1 from routero_private.pruebas_usadas p where p.usuario_huella = routero_private.huella('usuario','af200000-0000-0000-0000-000000000027')),'La cuenta rechazada por IP no gastó su prueba personal');
-- Esa misma cuenta, desde otra red, sí puede recibirla (nunca tuvo una)
set local role authenticated;
select pg_temp.ip('{"x-real-ip":"203.0.113.50"}');
select pg_temp.crear(27,'B3b');
select pg_temp.ip(null);
reset role;
select pg_temp.check_(pg_temp.plan('B3b')->>'estado' = 'prueba','Quien fue rechazado por IP puede recibir su prueba desde otra red');
-- Solo hay huellas: ni la IP ni el id de usuario en claro
select pg_temp.check_(not exists(select 1 from routero_private.pruebas_usadas where ip_huella !~ '^[0-9a-f]{64}$' or usuario_huella !~ '^[0-9a-f]{64}$'),'Solo huellas SHA-256 hexadecimales');
select pg_temp.check_(not exists(select 1 from routero_private.pruebas_usadas p where to_jsonb(p)::text like '%203.0.113%' or to_jsonb(p)::text like '%af200000%'),'Ni la IP ni el id de usuario aparecen en claro');
select pg_temp.check_((select ip_huella from routero_private.pruebas_usadas where usuario_huella = routero_private.huella('usuario','af200000-0000-0000-0000-000000000002')) = routero_private.huella('ip','203.0.113.7'),'La huella de IP usa la sal y la IP normalizada');
select pg_temp.check_(routero_private.huella('ip','203.0.113.7') <> encode(sha256(convert_to('203.0.113.7','utf8')),'hex'),'La huella no es un SHA-256 sin sal');

-- ===== Sin cabecera, cabecera inválida o IP interna: sin cabecera no se bloquea; el cubo "desconocida" tiene el mismo límite (5) =====
set local role authenticated;
select pg_temp.ip(null);
select pg_temp.crear(6,'C1'); select pg_temp.crear(7,'C2'); select pg_temp.crear(8,'C3'); select pg_temp.crear(9,'C4');
select pg_temp.crear(29,'C5'); select pg_temp.crear(30,'C6'); select pg_temp.crear(31,'C7');
select pg_temp.ip('{"x-forwarded-for":"no-es-una-ip"}');
select pg_temp.crear(10,'D1');
select pg_temp.ip('{"x-forwarded-for":"10.1.2.3"}'); select pg_temp.crear(11,'D2');
select pg_temp.ip('{"x-real-ip":"192.168.1.1"}');    select pg_temp.crear(12,'D3');
select pg_temp.ip('{"x-forwarded-for":"127.0.0.1"}'); select pg_temp.crear(13,'D4');
select pg_temp.ip('{"x-forwarded-for":"otra-cosa"}'); select pg_temp.crear(32,'D5');
select pg_temp.ip('{"x-forwarded-for":"172.16.0.9"}'); select pg_temp.crear(33,'D6');
select pg_temp.ip('{"x-forwarded-for":"203.0.113.9:5555"}'); select pg_temp.crear(14,'E1');   -- con puerto
select pg_temp.ip('{"x-forwarded-for":"203.0.113.9"}');       select pg_temp.crear(15,'E2');
select pg_temp.ip('{"X-Forwarded-For":"203.0.113.9"}');       select pg_temp.crear(16,'E3');   -- mayúsculas
select pg_temp.ip('{"x-forwarded-for":"203.0.113.9"}');       select pg_temp.crear(34,'E4'); select pg_temp.crear(35,'E5');
select pg_temp.ip('{"X-Forwarded-For":"203.0.113.9:80"}');    select pg_temp.crear(36,'E6');
select pg_temp.ip('{"x-forwarded-for":"2001:db8:1:2::1"}');   select pg_temp.crear(17,'F1');
select pg_temp.ip('{"x-forwarded-for":"2001:db8:1:2:ffff::9"}'); select pg_temp.crear(18,'F2');
select pg_temp.ip('{"x-forwarded-for":"2001:db8:1:2:abcd::5"}'); select pg_temp.crear(20,'F3');
select pg_temp.ip('{"x-forwarded-for":"2001:db8:1:2::7"}'); select pg_temp.crear(37,'F4'); select pg_temp.crear(38,'F5');
select pg_temp.ip('{"x-forwarded-for":"2001:db8:1:2:1::1"}'); select pg_temp.crear(39,'F6');
select pg_temp.ip(null);
reset role;
select pg_temp.check_((select count(*) from ids where k in ('C1','C2','C3','C4','C5','C6','C7','D1','D2','D3','D4','D5') and pg_temp.plan(k)->>'estado'='prueba')=12,'Sin request.headers (SQL administrativo): todas con prueba; inválida o interna: las cinco primeras del cubo desconocida');
select pg_temp.check_(pg_temp.plan('D6')->>'prueba_negada'='ip','Cabecera inválida o interna: falla cerrado, el cubo desconocida también tiene límite (5)');
select pg_temp.check_((select count(*) from ids where k in ('E1','E2','E3','E4','E5') and pg_temp.plan(k)->>'estado'='prueba')=5 and pg_temp.plan('E6')->>'prueba_negada'='ip','Con puerto y con otra capitalización cuenta como la misma IP (5 con prueba, la sexta ip)');
select pg_temp.check_((select count(*) from ids where k in ('F1','F2','F3','F4','F5') and pg_temp.plan(k)->>'estado'='prueba')=5 and pg_temp.plan('F6')->>'prueba_negada'='ip','IPv6: el mismo /64 cuenta como una red (límite 5)');

-- ===== Ventana de 30 días: a los 29 días la IP sigue en el límite, a los 31 vuelve a estar disponible; la huella de IP se borra a los 180 =====
update routero_private.pruebas_usadas set creada_en = now() - interval '29 days' where ip_huella = routero_private.huella('ip','203.0.113.7');
insert into auth.users(id,email) values('af200000-0000-0000-0000-000000000099','u99@unica.test');
set local role authenticated;
select pg_temp.ip('{"x-forwarded-for":"203.0.113.7"}');
select pg_temp.actor(99);
select pg_temp.check_(public.routero_prueba_disponible() = 'ip','A los 29 días la IP sigue en el límite');
select pg_temp.ip(null);
reset role;
update routero_private.pruebas_usadas set creada_en = now() - interval '31 days' where ip_huella = routero_private.huella('ip','203.0.113.7');
set local role authenticated;
select pg_temp.ip('{"x-forwarded-for":"203.0.113.7"}');
select pg_temp.check_(public.routero_prueba_disponible() is null,'A los 31 días la IP ya no cuenta');
select pg_temp.crear(99,'G1');
select pg_temp.ip(null);
reset role;
select pg_temp.check_(pg_temp.plan('G1')->>'estado'='prueba','A los 31 días la IP puede recibir pruebas otra vez');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where creada_en < now() - interval '30 days' and ip_huella is not null)=5,'La huella de IP se conserva hasta los 180 días (la ventana es de 30)');
update routero_private.pruebas_usadas set creada_en = now() - interval '181 days' where ip_huella = routero_private.huella('ip','203.0.113.7') and creada_en < now() - interval '30 days';
insert into auth.users(id,email) values('af200000-0000-0000-0000-000000000098','u98@unica.test');
set local role authenticated;
select pg_temp.ip('{"x-forwarded-for":"203.0.113.7"}');
select pg_temp.crear(98,'G2');
select pg_temp.ip(null);
reset role;
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where creada_en < now() - interval '180 days' and ip_huella is not null)=0,'La huella de IP se borra al pasar 180 días');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where creada_en < now() - interval '180 days')=5,'La huella del usuario se conserva');

-- ===== El operador concede la prueba a una empresa a la que se le negó (routero_operador_conceder_prueba) =====
select count(*) as filas_conceder from routero_private.pruebas_usadas \gset
set local role authenticated;
select pg_temp.crear(1,'A5');   -- cuenta 1 ya usó su prueba: denegada por cuenta
reset role;
select pg_temp.check_(pg_temp.plan('A5')->>'prueba_negada'='cuenta' and pg_temp.plan('B6')->>'prueba_negada'='ip','Fixture: una empresa denegada por cuenta y otra por IP');
-- quien no es operador (ni siquiera el dueño) no puede
set local role authenticated;
select pg_temp.actor(27);
select pg_temp.falla(format($q$select public.routero_operador_conceder_prueba(%L)$q$,pg_temp.e('B6')),'42501');
select pg_temp.falla(format($q$select public.routero_operador_conceder_prueba(%L)$q$,pg_temp.e('A5')),'42501');
reset role;
set local role anon;
select pg_temp.falla(format($q$select public.routero_operador_conceder_prueba(%L)$q$,pg_temp.e('B6')),'42501');
reset role;
select pg_temp.check_(pg_temp.plan('B6')->>'prueba_negada'='ip','Los intentos rechazados no cambiaron nada');
-- el operador concede (denegada por IP)
set local role authenticated;
select pg_temp.actor(19);
create temp table conc(r jsonb); grant all on conc to authenticated;
insert into conc select public.routero_operador_conceder_prueba(pg_temp.e('B6'));
reset role;
select pg_temp.check_((select r->>'estado' from conc)='prueba' and (select (r->>'dias_prueba')::int from conc)=7 and (select r->>'prueba_negada' from conc) is null and not (select (r->>'solo_lectura')::boolean from conc),'Concedida: estado prueba, 7 días, sin motivo de rechazo, no solo lectura');
select pg_temp.check_((select s.estado='prueba' and s.prueba_negada is null and s.fin_prueba between now()+interval '6 days 23 hours' and now()+interval '7 days 1 hour' and s.version=2 from routero_private.suscripciones s where s.empresa_id=pg_temp.e('B6')),'La suscripción guardada: prueba, fin a 7 días, versión 2');
select pg_temp.check_((select count(*) from routero_private.suscripcion_historial h where h.empresa_id=pg_temp.e('B6') and h.accion='operador_prueba_concedida' and h.actor='af200000-0000-0000-0000-000000000019' and h.antes->>'estado'='vencida' and h.despues->>'estado'='prueba' and h.antes->>'prueba_negada'='ip')=1,'Una fila de historial operador_prueba_concedida con el operador, antes vencida/ip y después prueba');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas)=:filas_conceder,'Una concesión del operador no escribe en pruebas_usadas');
set local role authenticated;
select pg_temp.actor(27);
select pg_temp.check_(public.routero_mi_plan(pg_temp.e('B6'))->>'estado'='prueba' and not (public.routero_mi_plan(pg_temp.e('B6'))->>'solo_lectura')::boolean,'El dueño ve la prueba activa');
select public.routero_guardar_personalizacion(pg_temp.e('B6'),'{}');
-- segunda llamada: 22023 (ya no está denegada)
select pg_temp.actor(19);
select pg_temp.falla(format($q$select public.routero_operador_conceder_prueba(%L)$q$,pg_temp.e('B6')),'22023');
-- una empresa con prueba normal (nunca denegada): 22023
select pg_temp.falla(format($q$select public.routero_operador_conceder_prueba(%L)$q$,pg_temp.e('B1')),'22023');
-- empresa inexistente: 55000; nula: 22023
select pg_temp.falla($q$select public.routero_operador_conceder_prueba('ef200000-0000-0000-0000-0000000000ff')$q$,'55000');
select pg_temp.falla($q$select public.routero_operador_conceder_prueba(null)$q$,'22023');
-- denegada por cuenta: también se puede conceder
create temp table conc2(r jsonb); grant all on conc2 to authenticated;
insert into conc2 select public.routero_operador_conceder_prueba(pg_temp.e('A5'));
reset role;
select pg_temp.check_((select r->>'estado' from conc2)='prueba' and (select r->>'prueba_negada' from conc2) is null,'También se concede a una empresa denegada por cuenta');
select pg_temp.check_((select count(*) from routero_private.suscripcion_historial where accion='operador_prueba_concedida')=2,'Dos concesiones, dos filas de historial');
-- con un pago manual registrado (plan de pago): 22023
set local role authenticated;
select pg_temp.actor(19);
select public.routero_operador_pago(pg_temp.e('A3'),'0f200000-0000-0000-0000-0000000000a1',1000,'USD',now(),'Pago de prueba');
select pg_temp.falla(format($q$select public.routero_operador_conceder_prueba(%L)$q$,pg_temp.e('A3')),'22023');
reset role;
-- con una suscripción de Stripe: 22023
update routero_private.suscripciones set stripe_suscripcion='sub_prueba123' where empresa_id=pg_temp.e('A4');
select pg_temp.check_(pg_temp.plan('A3')->>'prueba_negada'='cuenta' and pg_temp.plan('A4')->>'prueba_negada'='cuenta','Fixture: A3 (con pago) y A4 (con Stripe) siguen denegadas');
set local role authenticated;
select pg_temp.actor(19);
select pg_temp.falla(format($q$select public.routero_operador_conceder_prueba(%L)$q$,pg_temp.e('A4')),'22023');
reset role;
-- una empresa con otro plan que no es la prueba: 22023 (se salta el trigger solo en esta prueba, para aislar la comprobación del plan)
alter table routero_private.suscripciones disable trigger limpiar_prueba_negada;
insert into routero_private.planes(id,nombre,alta_centavos,mensual_centavos,moneda,usuarios,dispositivos,modulos,gracia_dias,contacto,activo) select 'otro-plan','Otro',alta_centavos,mensual_centavos,moneda,usuarios,dispositivos,modulos,gracia_dias,contacto,true from routero_private.planes where id='prueba';
update routero_private.suscripciones set plan_id='otro-plan', stripe_suscripcion=null where empresa_id=pg_temp.e('A4');
alter table routero_private.suscripciones enable trigger limpiar_prueba_negada;
set local role authenticated;
select pg_temp.actor(19);
select pg_temp.falla(format($q$select public.routero_operador_conceder_prueba(%L)$q$,pg_temp.e('A4')),'22023');
reset role;
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas)=:filas_conceder,'Ninguna concesión ni rechazo del operador tocó pruebas_usadas');
select pg_temp.check_(has_function_privilege('authenticated','public.routero_operador_conceder_prueba(uuid)','execute') and not has_function_privilege('anon','public.routero_operador_conceder_prueba(uuid)','execute'),'Grants: authenticated sí, anon no');

-- ===== Sin sal de IP: funciona sin control por IP =====
delete from routero_private.secretos where clave = 'sal_ip';
set local role authenticated;
select pg_temp.ip('{"x-forwarded-for":"198.51.100.77"}');
select pg_temp.crear(22,'H1'); select pg_temp.crear(23,'H2'); select pg_temp.crear(24,'H3'); select pg_temp.crear(25,'H4'); select pg_temp.crear(40,'H6'); select pg_temp.crear(41,'H7');
select pg_temp.ip(null);
reset role;
select pg_temp.check_((select count(*) from ids where k like 'H%' and pg_temp.plan(k)->>'estado'='prueba')=6,'Sin sal_ip no se controla por IP y nada se rompe');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where ip_huella is null and creada_en >= now() - interval '1 minute') >= 6,'Sin sal_ip no se guarda huella de IP');
-- la cuenta sigue controlada aunque falte la sal de IP
set local role authenticated;
select pg_temp.crear(22,'H5');
reset role;
select pg_temp.check_(pg_temp.plan('H5')->>'prueba_negada'='cuenta','El control por cuenta no depende de la sal de IP');

-- ===== Eliminar CUENTA no borra el registro (y no rompe el borrado) =====
select count(*) as filas_antes from routero_private.pruebas_usadas \gset
set local role authenticated;
select pg_temp.actor(2);
delete from borrado;
insert into borrado select (public.routero_solicitar_borrado('cuenta','ELIMINAR MI CUENTA')->>'id')::uuid;
set local role service_role;
create temp table lease(l uuid); grant all on lease to service_role;
do $$ declare b uuid := (select id from borrado); t jsonb;
begin t := public.routero_borrado_tomar(b); insert into lease values ((t->>'lease')::uuid); perform public.routero_borrado_datos(b,(t->>'lease')::uuid); end $$;
reset role;
delete from auth.users where id = 'af200000-0000-0000-0000-000000000002';   -- lo que hace la función Edge con Auth Admin
set local role service_role;
select public.routero_borrado_completar((select id from borrado),(select l from lease));
reset role;
select pg_temp.check_(not exists(select 1 from auth.users where id='af200000-0000-0000-0000-000000000002'),'La cuenta se eliminó');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas)=:filas_antes,'Eliminar la cuenta conserva el registro de prevención de abuso (solo huella, sin clave foránea)');
-- Empresas creadas directamente por SQL administrativo (sin sesión) conservan el comportamiento anterior
insert into public.empresas(id,nombre,creador_id) values('ef200000-0000-0000-0000-000000000001','Admin 1','af200000-0000-0000-0000-000000000001'),('ef200000-0000-0000-0000-000000000002','Admin 2','af200000-0000-0000-0000-000000000001');
select pg_temp.check_(routero_private.estado_suscripcion('ef200000-0000-0000-0000-000000000002')->>'estado'='prueba','SQL administrativo (sin sesión): prueba normal');
-- Los grants de lo nuevo
select pg_temp.check_(not has_table_privilege('authenticated','routero_private.pruebas_usadas','select') and not has_table_privilege('anon','routero_private.pruebas_usadas','select') and not has_table_privilege('service_role','routero_private.pruebas_usadas','select'),'pruebas_usadas cerrada');
select pg_temp.check_(not has_table_privilege('authenticated','routero_private.secretos','select') and not has_table_privilege('service_role','routero_private.secretos','select'),'secretos cerrada');
select pg_temp.check_(not has_function_privilege('authenticated','routero_private.crear_empresa_sin_prueba(text)','execute') and not has_function_privilege('authenticated','routero_private.consumir_prueba(uuid)','execute') and not has_function_privilege('anon','routero_private.ip_cliente()','execute'),'Funciones internas cerradas');
rollback;
select 'PRUEBA UNICA OK' as resultado;
