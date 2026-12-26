-- The incremental read after migration 20261226000100 (cheaper, same answers). Any failure raises and stops the script; rolled back.
--   1. For an owner, a dispatcher, a seller, a driver and a driver who can also edit routes: bases and the trucks of a driver's own
--      routes arrive exactly to the profiles that may see them (the read decides it from the profile it has just checked).
--   2. With nothing newer than the cursor the answer is empty but keeps the profile, the company and the plan; the next change arrives.
--   3. A cursor past the signal is still refused, a deactivated person and an outsider still get 42501.
--   4. The plan in the read is the one routero_acceso_plan answers; a company with no subscription still answers null.
--   5. Only the read gives up waiting for the disk: a write still commits durably.
begin;
insert into auth.users(id,email,email_confirmed_at) select ('a8700000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'lectura'||n||'@x.com',now() from generate_series(1,6) n;
create function pg_temp.id(p text, n integer) returns uuid language sql immutable as
  $$ select (p || '000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('a8700000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.como(n integer) returns void language sql as $$ select set_config('request.jwt.claim.sub',pg_temp.u(n)::text,true) $$;
create function pg_temp.check_(ok boolean, que text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception '%', que; end if; end $$;
create function pg_temp.ve(c jsonb, entidad text) returns integer language sql as
  $$ select count(*)::integer from jsonb_array_elements(c->'cambios') e where e->>'entidad' = entidad $$;
insert into public.empresas(id,nombre,creador_id) values (pg_temp.id('e9',7),'Lectura',pg_temp.u(1));
insert into public.membresias(empresa_id,usuario_id,rol,activa) values
 (pg_temp.id('e9',7),pg_temp.u(1),'dueno',true),(pg_temp.id('e9',7),pg_temp.u(2),'despacho',true),(pg_temp.id('e9',7),pg_temp.u(3),'vendedor',true),
 (pg_temp.id('e9',7),pg_temp.u(4),'chofer',true),(pg_temp.id('e9',7),pg_temp.u(5),'chofer',true);
insert into public.perfiles(empresa_id,id,nombre,permisos) values (pg_temp.id('e9',7),pg_temp.id('fe',7),'Chofer que organiza',array['ruta:ver_propias','ruta:editar']);
update public.membresias set perfil_id = pg_temp.id('fe',7) where empresa_id = pg_temp.id('e9',7) and usuario_id = pg_temp.u(5);
insert into public.clientes(empresa_id,id,datos) values (pg_temp.id('e9',7),pg_temp.id('c9',7),'{"activo":true}');
insert into public.camiones(empresa_id,id,datos) select pg_temp.id('e9',7),pg_temp.id('f9',n),'{"nombre":"Camión","activo":true}' from generate_series(1,3) n;
insert into public.rutas(empresa_id,id,camion_id,chofer_id,fecha) values (pg_temp.id('e9',7),pg_temp.id('19',1),pg_temp.id('f9',1),pg_temp.u(4),current_date);
insert into public.bases(empresa_id,id,datos) values (pg_temp.id('e9',7),pg_temp.id('b9',7),'{"nombre":"Base"}');
set local role authenticated;

do $$
declare e uuid := pg_temp.id('e9',7); c jsonb; cur bigint; r record;
begin
  -- ===== 5
  perform pg_temp.como(1);
  c := public.routero_aplicar(e, gen_random_uuid(), 'clientes', pg_temp.id('c9',7), 1, '{"telefono":"111"}');
  perform pg_temp.check_(c->>'estado' = 'aplicada' and current_setting('synchronous_commit') = 'on', '5a a write waits for the disk: ' || c::text);
  perform public.routero_cambios_desde(e, 0, 500);
  perform pg_temp.check_(current_setting('synchronous_commit') = 'off', '5b a read does not');
  -- ===== 1
  for r in select * from (values (1,'owner',1,3),(2,'dispatcher',1,3),(3,'seller',0,3),(4,'driver',1,1),(5,'driver who edits routes',1,3)) x(n,quien,bases,camiones) loop
    perform pg_temp.como(r.n);
    c := public.routero_cambios_desde(e, 0, 500);
    perform pg_temp.check_(pg_temp.ve(c,'bases') = r.bases, format('1a %s sees %s bases, not %s', r.quien, r.bases, pg_temp.ve(c,'bases')));
    perform pg_temp.check_(pg_temp.ve(c,'camiones') = r.camiones, format('1b %s sees %s trucks, not %s', r.quien, r.camiones, pg_temp.ve(c,'camiones')));
  -- ===== 2
    cur := (c->>'revision')::bigint;
    c := public.routero_cambios_desde(e, cur, 500);
    perform pg_temp.check_(c->>'estado' = 'ok' and c->'cambios' = '[]' and not (c->>'hay_mas')::boolean and (c->>'revision')::bigint = cur, '2a empty for ' || r.quien || ': ' || c::text);
    perform pg_temp.check_(c->'perfil' ? 'permisos' and c->'empresa'->>'zona_horaria' = 'America/New_York', '2b profile and company still travel');
    perform pg_temp.check_(c->'plan' = public.routero_acceso_plan(e) and c->'plan' ? 'solo_lectura', '4a same plan as routero_acceso_plan');
  end loop;
  perform pg_temp.como(1);
  perform public.routero_aplicar(e, gen_random_uuid(), 'clientes', pg_temp.id('c9',7), 2, '{"telefono":"555"}');
  c := public.routero_cambios_desde(e, cur, 500);
  perform pg_temp.check_(jsonb_array_length(c->'cambios') = 1 and pg_temp.ve(c,'clientes') = 1, '2c the next change arrives');
  -- ===== 3
  perform pg_temp.check_(public.routero_cambios_desde(e, (c->>'revision')::bigint + 1, 500)->>'estado' = 'cursor_invalido', '3a cursor past the signal');
  perform pg_temp.como(6);
  begin perform public.routero_cambios_desde(e, cur, 500); raise exception '3b an outsider read the company';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.membresias set activa = false where empresa_id = pg_temp.id('e9',7) and usuario_id = pg_temp.u(3);
set local role authenticated;
do $$
begin
  perform pg_temp.como(3);
  begin perform public.routero_cambios_desde(pg_temp.id('e9',7), 0, 500); raise exception '3c a deactivated person read the company';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
begin
  perform pg_temp.check_(routero_private.estado_suscripcion(gen_random_uuid()) is null, '4b no subscription, no plan');
end $$;
rollback;
