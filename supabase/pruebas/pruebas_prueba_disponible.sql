-- routero_prueba_disponible (20261203001000): tells whether a free trial is still available BEFORE the company is created.
-- Same rules as consumir_prueba (one decision function), read-only. Only in a disposable PostgreSQL: everything is rolled back.
begin;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
insert into auth.users(id,email,email_confirmed_at) values
 ('af300000-0000-0000-0000-000000000001','ana.perez@gmail.com', now()),
 ('af300000-0000-0000-0000-000000000002','anaperez+otra@gmail.com', now()),
 ('af300000-0000-0000-0000-000000000003','b3@disp.test', now()),
 ('af300000-0000-0000-0000-000000000004','b4@disp.test', now()),
 ('af300000-0000-0000-0000-000000000005','b5@disp.test', now()),
 ('af300000-0000-0000-0000-000000000006','b6@disp.test', now()),
 ('af300000-0000-0000-0000-000000000007','b7@disp.test', now()),
 ('af300000-0000-0000-0000-000000000008','b8@disp.test', now()),
 ('af300000-0000-0000-0000-000000000009','b9@disp.test', now()),
 ('af300000-0000-0000-0000-000000000010','b10@disp.test', now());
create function pg_temp.check_(ok boolean, msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%',msg; end if; end $$;
create function pg_temp.falla(sql text,codigo text) returns void language plpgsql as $$
begin begin execute sql; raise exception 'NO FALLO: %',sql;
exception when others then if sqlstate<>codigo then raise exception 'Esperado %, llegó %: %',codigo,sqlstate,sqlerrm; end if; end; end $$;
create function pg_temp.actor(u integer) returns void language sql as $$ select set_config('request.jwt.claim.sub','af300000-0000-0000-0000-'||lpad(u::text,12,'0'),true) $$;
create function pg_temp.ip(h text) returns void language sql as $$ select set_config('request.headers', coalesce(h,''), true) $$;
create function pg_temp.crear(u integer) returns void language plpgsql as $$
begin perform pg_temp.actor(u); perform public.routero_crear_empresa('Prueba ' || u); end $$;
grant execute on function pg_temp.crear(integer), pg_temp.actor(integer), pg_temp.ip(text) to authenticated, anon;

-- ===== Available: a new account, no usage recorded =====
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.check_(public.routero_prueba_disponible() is null,'Nueva cuenta: hay prueba disponible (null)');
reset role;
select count(*) as filas_antes from routero_private.pruebas_usadas \gset
set local role authenticated;
select public.routero_prueba_disponible(); select public.routero_prueba_disponible();
reset role;
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas)=:filas_antes,'Preguntar no inserta en pruebas_usadas (conteo igual)');

-- ===== After creating a company: cuenta, for the same user and for a +tag / dotted variant of the email =====
set local role authenticated;
select pg_temp.crear(1);
select pg_temp.check_(public.routero_prueba_disponible() = 'cuenta','Después de crear la empresa: cuenta (misma persona)');
select pg_temp.actor(2);
select pg_temp.check_(public.routero_prueba_disponible() = 'cuenta','Variante +etiqueta y sin puntos del mismo correo (Gmail): cuenta');
select pg_temp.actor(3);
select pg_temp.check_(public.routero_prueba_disponible() is null,'Otra persona sin red limitada: disponible');
reset role;
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas)=:filas_antes+1,'Solo la creación de la empresa inserto una fila');

-- ===== IP: five trials from the same network per 30 days, the sixth account is told "ip" =====
set local role authenticated;
select pg_temp.ip('{"x-forwarded-for":"203.0.113.77"}');
select pg_temp.crear(3);
select pg_temp.check_(public.routero_prueba_disponible() = 'cuenta','La cuenta que ya la usó sigue viendo cuenta (cuenta va antes que ip)');
select pg_temp.actor(4);
select pg_temp.check_(public.routero_prueba_disponible() is null,'Una prueba en esa red: todavía disponible');
select pg_temp.crear(4);
select pg_temp.crear(7);
select pg_temp.crear(8);
select pg_temp.actor(9);
select pg_temp.check_(public.routero_prueba_disponible() is null,'Cuatro pruebas desde la misma IP: la quinta cuenta todavía tiene prueba');
select pg_temp.crear(9);
select pg_temp.actor(10);
select pg_temp.check_(public.routero_prueba_disponible() = 'ip','Cinco pruebas desde la misma IP en 30 días: la sexta cuenta recibe ip');
select pg_temp.ip('{"x-forwarded-for":"203.0.113.78"}');
select pg_temp.check_(public.routero_prueba_disponible() is null,'Otra IP: disponible');
select pg_temp.ip(null);
reset role;
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas)=:filas_antes+6,'Consultar ip no inserta ni expira nada');
-- The answer matches what the company really gets
set local role authenticated;
select pg_temp.ip('{"x-forwarded-for":"203.0.113.77"}');
select pg_temp.crear(10);
select pg_temp.ip(null);
reset role;
select pg_temp.check_((select s.prueba_negada from routero_private.suscripciones s join public.empresas e on e.id=s.empresa_id where e.nombre='Prueba 10')='ip','La empresa creada nace con el mismo motivo que se anunció (ip)');

-- ===== 30 days: the window counts 29-day-old uses, an older IP use does not =====
update routero_private.pruebas_usadas set creada_en = now() - interval '29 days' where ip_huella = routero_private.huella('ip','203.0.113.77');
set local role authenticated;
select pg_temp.actor(6);
select pg_temp.ip('{"x-forwarded-for":"203.0.113.77"}');
select pg_temp.check_(public.routero_prueba_disponible() = 'ip','A los 29 días la IP sigue en el límite');
select pg_temp.ip(null);
reset role;
update routero_private.pruebas_usadas set creada_en = now() - interval '31 days' where ip_huella = routero_private.huella('ip','203.0.113.77');
select count(*) as filas_viejas from routero_private.pruebas_usadas where creada_en < now() - interval '30 days' and ip_huella is not null \gset
set local role authenticated;
select pg_temp.actor(6);
select pg_temp.ip('{"x-forwarded-for":"203.0.113.77"}');
select pg_temp.check_(public.routero_prueba_disponible() is null,'Pasados 30 días la IP vuelve a estar disponible');
select pg_temp.ip(null);
reset role;
select pg_temp.check_((select count(*) from routero_private.pruebas_usadas where creada_en < now() - interval '30 days' and ip_huella is not null)=:filas_viejas,'La consulta no borra la huella de IP vieja (solo lectura)');

-- ===== No session / anon / grants =====
set local role authenticated;
select set_config('request.jwt.claim.sub','',true);
select pg_temp.falla($q$select public.routero_prueba_disponible()$q$,'42501');
reset role;
set local role anon;
select pg_temp.falla($q$select public.routero_prueba_disponible()$q$,'42501');
reset role;
select pg_temp.check_(has_function_privilege('authenticated','public.routero_prueba_disponible()','execute')
  and not has_function_privilege('anon','public.routero_prueba_disponible()','execute')
  and not has_function_privilege('service_role','public.routero_prueba_disponible()','execute')
  and not has_function_privilege('authenticated','routero_private.motivo_sin_prueba(uuid)','execute')
  and not has_function_privilege('anon','routero_private.motivo_sin_prueba(uuid)','execute')
  and not has_function_privilege('service_role','routero_private.motivo_sin_prueba(uuid)','execute'),'Solo authenticated ejecuta la función pública; la privada está cerrada');
rollback;
select 'PRUEBA DISPONIBLE OK' as resultado;
