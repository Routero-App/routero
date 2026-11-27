-- Pruebas de la revisión de seguridad del 23 nov 2026 (sección "Security hardening" de supabase/migrations/20261125000500_routero_esquema.sql; originalmente la migración 20261123000100_routero_seguridad).
-- Solo en un PostgreSQL desechable: todo se deshace al final.
begin;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
insert into auth.users(id,email,email_confirmed_at) values
 ('af100000-0000-0000-0000-000000000001','dueno@seg.test',now()),
 ('af100000-0000-0000-0000-000000000002','operador@seg.test',now()),
 ('af100000-0000-0000-0000-000000000003','vendedor@seg.test',now()),
 ('af100000-0000-0000-0000-000000000004','otro@seg.test',now()),
 ('af100000-0000-0000-0000-000000000005','dueno-b@seg.test',now());
insert into routero_private.operadores(usuario_id) values('af100000-0000-0000-0000-000000000002');
create function pg_temp.check_(ok boolean, msg text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception '%',msg; end if; end $$;
create function pg_temp.falla(sql text,codigo text) returns void language plpgsql as $$
begin begin execute sql; raise exception 'NO FALLO: %',sql;
exception when others then if sqlstate<>codigo then raise exception 'Esperado %, llegó %: %',codigo,sqlstate,sqlerrm; end if; end; end $$;
create function pg_temp.actor(u integer) returns void language sql as $$ select set_config('request.jwt.claim.sub','af100000-0000-0000-0000-'||lpad(u::text,12,'0'),true) $$;
create temp table ids(k text primary key, v uuid);
grant all on ids to authenticated, service_role;
set local role authenticated;
select pg_temp.actor(1);
insert into ids select 'A',(public.routero_crear_empresa('Seguridad A')->>'empresa_id')::uuid;
select pg_temp.actor(5);
insert into ids select 'B',(public.routero_crear_empresa('Seguridad B')->>'empresa_id')::uuid;
reset role;
insert into public.membresias(empresa_id,usuario_id,rol,perfil_id,activa)
  select (select v from ids where k='A'),'af100000-0000-0000-0000-000000000003','vendedor',p.id,true
  from public.perfiles p where p.empresa_id=(select v from ids where k='A') and p.plantilla='vendedor';
create function pg_temp.a() returns uuid language sql as $$ select v from ids where k='A' $$;
create function pg_temp.b() returns uuid language sql as $$ select v from ids where k='B' $$;

-- ===== S-02: la numeración también respeta el solo lectura del plan =====
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.check_((public.routero_contadores_iniciar(pg_temp.a(),500,700)->>'proximo_ticket')::bigint=500,'S-02: con plan vigente el dueño fija la numeración');
select pg_temp.actor(3);
select pg_temp.falla(format($q$select public.routero_contadores_iniciar(%L,900,900)$q$,pg_temp.a()),'42501');
select pg_temp.actor(4);
select set_config('request.jwt.claims','{"session_id":"df100000-0000-0000-0000-000000000009"}',true);
select pg_temp.falla(format($q$select public.routero_contadores_iniciar(%L,900,900)$q$,pg_temp.a()),'42501');
reset role;
select pg_temp.check_(not exists(select 1 from routero_private.suscripcion_dispositivos where sesion='df100000-0000-0000-0000-000000000009'),'S-02: quien no es miembro no deja cupo de dispositivo en la empresa ajena');
set local role authenticated;
select set_config('request.jwt.claims','',true);
select pg_temp.actor(2);
select public.routero_operador_cambiar(pg_temp.a(),1,'0f100000-0000-0000-0000-000000000001','{"estado":"suspendida"}','Prueba S-02');
select pg_temp.actor(1);
select pg_temp.falla(format($q$select public.routero_contadores_iniciar(%L,800,800)$q$,pg_temp.a()),'P0402');
reset role;
select pg_temp.check_((select ultimo from routero_private.contadores where empresa_id=pg_temp.a() and tipo='ticket')=499,'S-02: el contador no cambió en la empresa suspendida');
-- service_role (administrador) sigue pudiendo, incluso con la empresa suspendida
set local role service_role;
select pg_temp.check_((public.routero_contadores_iniciar(pg_temp.a(),600,800)->>'proximo_ticket')::bigint=600,'S-02: service_role fija contadores aunque la empresa esté suspendida');
reset role;
select pg_temp.check_(not has_function_privilege('authenticated','routero_private.contadores_iniciar_sin_plan(uuid,bigint,bigint)','execute')
  and not has_function_privilege('service_role','routero_private.contadores_iniciar_sin_plan(uuid,bigint,bigint)','execute'),'S-02: la función interna no se puede llamar directo');
select pg_temp.check_(not has_function_privilege('anon','routero_private.contadores_iniciar(uuid,bigint,bigint)','execute'),'S-02: anon no ejecuta contadores_iniciar');

-- ===== Aislamiento: ninguna RPC con p_empresa deja a quien no es miembro leer ni escribir =====
-- Cada función public.routero_*(p_empresa, ...) se llama con argumentos de relleno sobre la empresa A como alguien de la empresa B
-- y como alguien sin empresa. Solo routero_personalizacion puede "responder" (devuelve null: no revela nada). Si una RPC nueva
-- responde a un ajeno, esta prueba falla y hay que revisarla.
create function pg_temp.sonda(p_usuario uuid, p_objetivo uuid) returns text language plpgsql as $$
declare f record; args text; r text; i int; t text; ok text := '';
begin
  perform set_config('request.jwt.claim.sub',p_usuario::text,true);
  for f in select p.proname, p.proargtypes::oid[] ts from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'routero\_%' and p.pronargs>0 and (p.proargnames)[1]='p_empresa' order by 1 loop
    args:='';
    for i in 1..array_length(f.ts,1) loop
      t:=format_type(f.ts[i],null);
      args:=args||case when i>1 then ',' else '' end||case
        when i=1 then quote_literal(p_objetivo)||'::uuid'
        when t='uuid' then quote_literal(gen_random_uuid())||'::uuid'
        when t='text' then quote_literal('hoy')
        when t='jsonb' then '''{}''::jsonb'
        when t in ('integer','bigint') then '1'
        when t='boolean' then 'false'
        when t='timestamp with time zone' then 'now()'
        when t='text[]' then 'array[''x'']'
        else 'null' end;
    end loop;
    begin
      execute format('select public.%I(%s)::text',f.proname,args) into r;
      if not (f.proname='routero_personalizacion' and r is null) then ok:=ok||f.proname||'=>'||left(coalesce(r,'null'),60)||'; '; end if;
    exception when others then null;
    end;
  end loop;
  return ok;
end $$;
set local role authenticated;
select pg_temp.check_(pg_temp.sonda('af100000-0000-0000-0000-000000000005',pg_temp.a())='','Aislamiento: dueño de B no obtiene respuesta de ninguna RPC sobre A: '||pg_temp.sonda('af100000-0000-0000-0000-000000000005',pg_temp.a()));
select pg_temp.check_(pg_temp.sonda('af100000-0000-0000-0000-000000000004',pg_temp.a())='','Aislamiento: un usuario sin empresa no obtiene respuesta de ninguna RPC sobre A: '||pg_temp.sonda('af100000-0000-0000-0000-000000000004',pg_temp.a()));
reset role;
select pg_temp.check_(not exists(select 1 from routero_private.suscripcion_dispositivos where usuario_id in ('af100000-0000-0000-0000-000000000004','af100000-0000-0000-0000-000000000005') and empresa_id=pg_temp.a()),'Aislamiento: ninguna sonda dejó cupo de dispositivo en la empresa ajena');
rollback;
