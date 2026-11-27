-- S-03: una sola prueba gratis por cuenta y máximo 2 por IP cada 180 días (sección "Free trial control" de supabase/migrations/20261125000500_routero_esquema.sql; originalmente la migración 20261123000300_routero_prueba_unica).
-- Solo en un PostgreSQL desechable: todo se deshace al final.
begin;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
insert into auth.users(id,email,email_confirmed_at)
 select ('af200000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, 'u' || n || '@unica.test', now() from generate_series(1,20) n;
insert into routero_private.operadores(usuario_id) values('af200000-0000-0000-0000-000000000019');
create function pg_temp.check_(ok boolean, msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%',msg; end if; end $$;
create function pg_temp.falla(sql text,codigo text) returns void language plpgsql as $$
begin begin execute sql; raise exception 'NO FALLO: %',sql;
exception when others then if sqlstate<>codigo then raise exception 'Esperado %, llegó %: %',codigo,sqlstate,sqlerrm; end if; end; end $$;
create function pg_temp.actor(u integer) returns void language sql as $$ select set_config('request.jwt.claim.sub','af200000-0000-0000-0000-'||lpad(u::text,12,'0'),true) $$;
create function pg_temp.ip(h text) returns void language sql as $$ select set_config('request.headers', coalesce(h,''), true) $$;
create temp table ids(k text primary key, v uuid);
grant all on ids to authenticated, service_role;
-- Crea una empresa como la persona u y guarda su id con la clave k.
create function pg_temp.crear(u integer, k text) returns void language plpgsql as $$
begin perform pg_temp.actor(u); insert into ids select k, (public.routero_crear_empresa('Prueba ' || k)->>'empresa_id')::uuid; end $$;
create function pg_temp.e(k text) returns uuid language sql as $$ select v from ids where k = $1 $$;
create function pg_temp.plan(k text) returns jsonb language sql as $$ select routero_private.estado_suscripcion(pg_temp.e(k)) $$;
grant execute on function pg_temp.crear(integer,text), pg_temp.e(text) to authenticated, service_role;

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

-- ===== IP: 3 cuentas desde la misma IP → la tercera sin prueba =====
set local role authenticated;
select pg_temp.ip('{"x-forwarded-for":"203.0.113.7, 10.0.0.1"}');
select pg_temp.crear(2,'B1');
select pg_temp.ip('{"x-forwarded-for":"203.0.113.7"}');
select pg_temp.crear(3,'B2');
select pg_temp.ip('{"cf-connecting-ip":"203.0.113.7"}');   -- la misma IP por otra cabecera
select pg_temp.crear(4,'B3');
select pg_temp.ip('{"x-forwarded-for":"203.0.113.8"}');    -- otra IP
select pg_temp.crear(5,'B4');
select pg_temp.ip(null);
reset role;
select pg_temp.check_(pg_temp.plan('B1')->>'estado' = 'prueba' and pg_temp.plan('B2')->>'estado' = 'prueba','Las dos primeras cuentas de una IP reciben prueba');
select pg_temp.check_(pg_temp.plan('B3')->>'estado' = 'vencida' and pg_temp.plan('B3')->>'prueba_negada' = 'ip' and (pg_temp.plan('B3')->>'solo_lectura')::boolean,'La tercera cuenta desde la misma IP se crea sin prueba (motivo ip)');
select pg_temp.check_(pg_temp.plan('B4')->>'estado' = 'prueba','Otra IP: con prueba');
select pg_temp.check_(not exists(select 1 from routero_private.pruebas_usadas p where p.usuario_huella = routero_private.huella('usuario','af200000-0000-0000-0000-000000000004')),'La cuenta rechazada por IP no gastó su prueba personal');
-- Esa misma cuenta, desde otra red, sí puede recibirla (nunca tuvo una)
set local role authenticated;
select pg_temp.ip('{"x-real-ip":"203.0.113.50"}');
select pg_temp.crear(4,'B3b');
select pg_temp.ip(null);
reset role;
select pg_temp.check_(pg_temp.plan('B3b')->>'estado' = 'prueba','Quien fue rechazado por IP puede recibir su prueba desde otra red');
-- Solo hay huellas: ni la IP ni el id de usuario en claro
select pg_temp.check_(not exists(select 1 from routero_private.pruebas_usadas where ip_huella !~ '^[0-9a-f]{64}$' or usuario_huella !~ '^[0-9a-f]{64}$'),'Solo huellas SHA-256 hexadecimales');
select pg_temp.check_(not exists(select 1 from routero_private.pruebas_usadas p where to_jsonb(p)::text like '%203.0.113%' or to_jsonb(p)::text like '%af200000%'),'Ni la IP ni el id de usuario aparecen en claro');
select pg_temp.check_((select ip_huella from routero_private.pruebas_usadas where usuario_huella = routero_private.huella('usuario','af200000-0000-0000-0000-000000000002')) = routero_private.huella('ip','203.0.113.7'),'La huella de IP usa la sal y la IP normalizada');
select pg_temp.check_(routero_private.huella('ip','203.0.113.7') <> encode(sha256(convert_to('203.0.113.7','utf8')),'hex'),'La huella no es un SHA-256 sin sal');

-- ===== Sin cabecera, cabecera inválida o IP interna: no se bloquea por IP =====
set local role authenticated;
select pg_temp.ip(null);
select pg_temp.crear(6,'C1'); select pg_temp.crear(7,'C2'); select pg_temp.crear(8,'C3'); select pg_temp.crear(9,'C4');
select pg_temp.ip('{"x-forwarded-for":"no-es-una-ip"}');
select pg_temp.crear(10,'D1');
select pg_temp.ip('{"x-forwarded-for":"10.1.2.3"}'); select pg_temp.crear(11,'D2');
select pg_temp.ip('{"x-real-ip":"192.168.1.1"}');    select pg_temp.crear(12,'D3');
select pg_temp.ip('{"x-forwarded-for":"127.0.0.1"}'); select pg_temp.crear(13,'D4');
select pg_temp.ip('{"x-forwarded-for":"203.0.113.9:5555"}'); select pg_temp.crear(14,'E1');   -- con puerto
select pg_temp.ip('{"x-forwarded-for":"203.0.113.9"}');       select pg_temp.crear(15,'E2');
select pg_temp.ip('{"X-Forwarded-For":"203.0.113.9"}');       select pg_temp.crear(16,'E3');   -- mayúsculas
select pg_temp.ip('{"x-forwarded-for":"2001:db8:1:2::1"}');   select pg_temp.crear(17,'F1');
select pg_temp.ip('{"x-forwarded-for":"2001:db8:1:2:ffff::9"}'); select pg_temp.crear(18,'F2');
select pg_temp.ip('{"x-forwarded-for":"2001:db8:1:2:abcd::5"}'); select pg_temp.crear(20,'F3');
select pg_temp.ip(null);
reset role;
select pg_temp.check_((select count(*) from ids where k in ('C1','C2','C3','C4','D1','D2') and pg_temp.plan(k)->>'estado'='prueba')=6,'Sin request.headers (SQL administrativo): todas con prueba; inválida o interna: las dos primeras del cubo desconocida');
select pg_temp.check_(pg_temp.plan('D3')->>'prueba_negada'='ip' and pg_temp.plan('D4')->>'prueba_negada'='ip','Cabecera inválida o interna: falla cerrado, el cubo desconocida también tiene límite (2)');
select pg_temp.check_(pg_temp.plan('E1')->>'estado'='prueba' and pg_temp.plan('E2')->>'estado'='prueba' and pg_temp.plan('E3')->>'prueba_negada'='ip','Con puerto y con otra capitalización cuenta como la misma IP');
select pg_temp.check_(pg_temp.plan('F1')->>'estado'='prueba' and pg_temp.plan('F2')->>'estado'='prueba' and pg_temp.plan('F3')->>'prueba_negada'='ip','IPv6: el mismo /64 cuenta como una red');

-- ===== Pasados 180 días la IP vuelve a estar disponible y su huella se borra =====
update routero_private.pruebas_usadas set creada_en = now() - interval '181 days' where ip_huella = routero_private.huella('ip','203.0.113.7');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where creada_en < now() - interval '180 days')=2,'Fixture: dos usos antiguos');
set local role authenticated;
select pg_temp.ip('{"x-forwarded-for":"203.0.113.7"}');
-- (la cuenta 4 ya tiene prueba; se usa un usuario nuevo)
reset role;
insert into auth.users(id,email) values('af200000-0000-0000-0000-000000000021','u21@unica.test');
set local role authenticated;
select pg_temp.crear(21,'G1');
select pg_temp.ip(null);
reset role;
select pg_temp.check_(pg_temp.plan('G1')->>'estado'='prueba','A los 181 días la IP puede recibir pruebas otra vez');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where creada_en < now() - interval '180 days' and ip_huella is not null)=0,'La huella de IP se borra al pasar 180 días (se conserva solo la del usuario)');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where creada_en < now() - interval '180 days')=2,'La huella del usuario se conserva');

-- ===== Sin sal de IP: funciona sin control por IP =====
delete from routero_private.secretos where clave = 'sal_ip';
insert into auth.users(id,email) select ('af200000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid, 'u' || n || '@unica.test' from generate_series(22,25) n;
set local role authenticated;
select pg_temp.ip('{"x-forwarded-for":"198.51.100.77"}');
select pg_temp.crear(22,'H1'); select pg_temp.crear(23,'H2'); select pg_temp.crear(24,'H3'); select pg_temp.crear(25,'H4');
select pg_temp.ip(null);
reset role;
select pg_temp.check_((select count(*) from ids where k like 'H%' and pg_temp.plan(k)->>'estado'='prueba')=4,'Sin sal_ip no se controla por IP y nada se rompe');
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where ip_huella is null and creada_en >= now() - interval '1 minute') >= 4,'Sin sal_ip no se guarda huella de IP');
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
