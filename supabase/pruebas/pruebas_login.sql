-- Pruebas de la Parte C (login, roles, invitaciones, marca). Corre sobre el esquema consolidado (originalmente routero-v1 + la migración 20261116000200_routero_login).
-- (Restored: runs on the complete consolidated schema; the assertions that follow the owner-defined roles of 20261119000100 were updated, see the comments.)
begin;
insert into auth.users(id,email) values
 ('a1000000-0000-0000-0000-000000000001','dueno.a@x.com'),('a1000000-0000-0000-0000-000000000002','despacho.a@x.com'),
 ('a1000000-0000-0000-0000-000000000003','vendedor.a@x.com'),('a1000000-0000-0000-0000-000000000004','chofer.a@x.com'),
 ('a1000000-0000-0000-0000-000000000005','dueno.b@x.com'),('a1000000-0000-0000-0000-000000000006','nuevo@x.com'),
 ('a1000000-0000-0000-0000-000000000007','otro@x.com');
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
do $$
declare
  ua text := 'a1000000-0000-0000-0000-000000000001'; ud text := 'a1000000-0000-0000-0000-000000000002';
  uv text := 'a1000000-0000-0000-0000-000000000003'; uc text := 'a1000000-0000-0000-0000-000000000004';
  ub text := 'a1000000-0000-0000-0000-000000000005'; un text := 'a1000000-0000-0000-0000-000000000006';
  uo text := 'a1000000-0000-0000-0000-000000000007';
  ea uuid; eb uuid; x jsonb; cod text;
begin
  -- 1. crear empresa: dueno A y dueno B, cada uno con la suya
  perform pg_temp.como(ua); x := public.routero_crear_empresa('Empresa A'); ea := (x->>'empresa_id')::uuid;
  if x->>'rol' <> 'dueno' then raise exception '1 rol dueno'; end if;
  perform pg_temp.como(ub); x := public.routero_crear_empresa('  Empresa B '); eb := (x->>'empresa_id')::uuid;
  if (select nombre from public.empresas where id = eb) <> 'Empresa B' then raise exception '1b nombre recortado'; end if;
  perform pg_temp.falla($f$select public.routero_crear_empresa('   ')$f$, '22023');
  perform pg_temp.falla($f$select public.routero_crear_empresa(null)$f$, '22023');
  -- 2. aislamiento entre dos empresas
  if jsonb_array_length(public.routero_mis_membresias()) <> 1 or public.routero_mis_membresias()->0->>'empresa' <> 'Empresa B' then raise exception '2 B ve solo la suya'; end if;
  if exists(select from public.empresas where id = ea) then raise exception '2b B ve empresa A'; end if;
  perform pg_temp.falla(format($f$select public.routero_invitar(%L,'x@x.com','vendedor')$f$, ea), '42501');
  perform pg_temp.falla(format($f$select public.routero_equipo(%L)$f$, ea), '42501');
  perform pg_temp.falla(format($f$select public.routero_guardar_marca(%L,'{"nombre":"hack"}')$f$, ea), '42501');
  perform pg_temp.falla(format($f$select public.routero_cambiar_miembro(%L,%L,'vendedor',true)$f$, ea, ua), '42501');
  perform pg_temp.como(ua);
  if exists(select from public.empresas where id = eb) then raise exception '2c A ve empresa B'; end if;
  -- 3. invitar a los otros tres roles y aceptar con el correo correcto
  x := public.routero_invitar(ea, 'Despacho.A@x.com ', 'despacho'); cod := x->>'codigo';
  if length(cod) <> 16 or x->>'correo' <> 'despacho.a@x.com' then raise exception '3 codigo/correo normalizado: %', x; end if;
  reset role;
  if exists(select from routero_private.invitaciones where token_hash = cod or token_hash like '%'||cod||'%') then raise exception '3b el codigo no debe guardarse en claro'; end if;
  if (select count(*) from routero_private.invitaciones where empresa_id = ea) <> 1 then raise exception '3c una invitacion'; end if;
  set local role authenticated;
  -- otro usuario con el código pero otro correo: no entra
  perform pg_temp.como(uo); perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, cod), '22023');
  if exists(select from public.membresias where usuario_id = uo::uuid) then raise exception '3d entro con correo ajeno'; end if;
  -- código inventado
  perform pg_temp.falla($f$select public.routero_aceptar_invitacion('AAAAAAAAAAAAAAAA')$f$, '22023');
  -- el invitado entra (el código se acepta con guiones y minúsculas)
  perform pg_temp.como(ud); x := public.routero_aceptar_invitacion(lower(substr(cod,1,4)||'-'||substr(cod,5,4)||'-'||substr(cod,9)));
  if x->>'rol' <> 'despacho' or routero_private.rol(ea) <> 'despacho' then raise exception '3e rol despacho: %', x; end if;
  -- 4. un solo uso
  perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, cod), '22023');
  perform pg_temp.como(ua); x := public.routero_invitar(ea,'vendedor.a@x.com','vendedor'); perform pg_temp.como(uv); perform public.routero_aceptar_invitacion(x->>'codigo');
  perform pg_temp.como(ua); x := public.routero_invitar(ea,'chofer.a@x.com','chofer'); perform pg_temp.como(uc); perform public.routero_aceptar_invitacion(x->>'codigo');
  -- 5. vencimiento
  perform pg_temp.como(ua); x := public.routero_invitar(ea,'nuevo@x.com','vendedor'); cod := x->>'codigo';
  reset role; update routero_private.invitaciones set vence = now() - interval '1 second' where empresa_id = ea and correo = 'nuevo@x.com'; set local role authenticated;
  perform pg_temp.como(un); perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, cod), '22023');
  -- re-invitar anula la anterior sin usar y la nueva sí funciona
  perform pg_temp.como(ua); x := public.routero_invitar(ea,'nuevo@x.com','vendedor'); cod := x->>'codigo';
  perform pg_temp.como(ua); x := public.routero_invitar(ea,'nuevo@x.com','despacho');
  perform pg_temp.como(un); perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, cod), '22023');
  perform public.routero_aceptar_invitacion(x->>'codigo');
  if routero_private.rol(ea) <> 'despacho' then raise exception '5 rol de la ultima invitacion'; end if;
  -- datos inválidos
  perform pg_temp.como(ua);
  perform pg_temp.falla(format($f$select public.routero_invitar(%L,'no-es-correo','vendedor')$f$, ea), '22023');
  perform pg_temp.falla(format($f$select public.routero_invitar(%L,'a@b.com','superadmin')$f$, ea), '22023');
  -- 6. cada rol solo puede lo suyo: despacho, vendedor y chofer no invitan, no ven equipo, no cambian marca ni roles
  foreach cod in array array[ud, uv, uc, un] loop
    perform pg_temp.como(cod);
    perform pg_temp.falla(format($f$select public.routero_invitar(%L,'z@z.com','vendedor')$f$, ea), '42501');
    perform pg_temp.falla(format($f$select public.routero_equipo(%L)$f$, ea), '42501');
    -- Since 20261119000100 the brand is saved with config:empresa, which the 'despacho' template holds (ud and un are
    -- dispatch): it is accepted for them and still refused (42501) for vendedor and chofer, who lack the permission.
    if cod in (ud, un) then
      if public.routero_guardar_marca(ea, '{"nombre":"x"}')->>'estado' is distinct from 'aplicada' then raise exception '6 despacho guarda marca: %', cod; end if;
    else
      perform pg_temp.falla(format($f$select public.routero_guardar_marca(%L,'{"nombre":"x"}')$f$, ea), '42501');
    end if;
    perform pg_temp.falla(format($f$select public.routero_cambiar_miembro(%L,%L,'dueno',true)$f$, ea, cod), '42501');
    if jsonb_array_length(public.routero_mis_membresias()) <> 1 then raise exception '6 mis membresias %', cod; end if;
    perform pg_temp.falla(format($f$insert into public.membresias values (%L,%L,'dueno',true)$f$, ea, cod), '42501');
    perform pg_temp.falla(format($f$update public.membresias set rol = 'dueno' where empresa_id = %L$f$, ea), '42501');
    perform pg_temp.falla($f$insert into public.empresas(nombre) values ('mia')$f$, '42501');
  end loop;
  -- ningún no-dueño ve la lista de miembros de los demás
  perform pg_temp.como(uv); if (select count(*) from public.membresias where empresa_id = ea) <> 1 then raise exception '6b vendedor ve miembros'; end if;
  perform pg_temp.como(ua); if (select count(*) from public.membresias where empresa_id = ea) <> 5 then raise exception '6c dueno ve su equipo'; end if;
  x := public.routero_equipo(ea);
  if jsonb_array_length(x->'miembros') <> 5 then raise exception '6d equipo %', x; end if;
  -- 7. marca: el dueño la guarda y todos los miembros la leen; campos libres no
  perform public.routero_guardar_marca(ea, '{"nombre":"Empresa A SA","colorPrincipal":"#0B3D2E","colorAcento":"#C2410C","logoEnRecibo":true}');
  perform pg_temp.falla(format($f$select public.routero_guardar_marca(%L,'{"hack":1}')$f$, ea), '22023');
  perform pg_temp.falla(format($f$select public.routero_guardar_marca(%L,'[1]')$f$, ea), '22023');
  perform pg_temp.como(uv);
  if public.routero_mis_membresias()->0->'marca'->>'colorPrincipal' <> '#0B3D2E' or public.routero_mis_membresias()->0->>'empresa' <> 'Empresa A SA' then raise exception '7 marca visible al vendedor'; end if;
  perform pg_temp.como(ub); if public.routero_mis_membresias()->0->'marca'->>'colorPrincipal' is not null then raise exception '7b marca de A filtrada a B'; end if;
  -- 8. al menos un dueño activo
  -- Since 20261119000100 (section 4) the "last owner" trigger is replaced by a management rule: some active member always
  -- keeps equipo:gestionar and perfiles:editar, and the company CREATOR never loses either (pruebas_perfiles.sql, section 5).
  -- So the creator (ua) can no longer step down even when a second owner exists; the old "last owner" refusals now apply
  -- to the creator, and to the only manager of a company that has no registered creator (Empresa C below).
  perform pg_temp.como(ua);
  perform pg_temp.falla(format($f$select public.routero_cambiar_miembro(%L,%L,'vendedor',true)$f$, ea, ua), '23514');
  perform pg_temp.falla(format($f$select public.routero_cambiar_miembro(%L,%L,'dueno',false)$f$, ea, ua), '23514');
  perform public.routero_cambiar_miembro(ea, ud::uuid, 'dueno', true);                 -- dos dueños
  perform pg_temp.falla(format($f$select public.routero_cambiar_miembro(%L,%L,'vendedor',true)$f$, ea, ua), '23514');   -- old: "ahora sí se puede"; now the creator keeps management
  perform pg_temp.falla(format($f$select public.routero_cambiar_miembro(%L,%L,'dueno',false)$f$, ea, ua), '23514');
  perform pg_temp.como(ud);
  perform public.routero_cambiar_miembro(ea, uv::uuid, 'vendedor', false);              -- dar de baja a otro no dueño
  perform pg_temp.como(uv); if jsonb_array_length(public.routero_mis_membresias()) <> 0 then raise exception '8b baja sin empresas'; end if;
  if exists(select from public.empresas where id = ea) then raise exception '8c miembro dado de baja ve la empresa'; end if;
  -- the old "ud is the last owner" refusals, on a company without a registered creator where ud is the only manager
  reset role;
  insert into public.empresas(id,nombre,creador_id) values ('c0000000-0000-0000-0000-0000000000c1','Sin creador',null);
  insert into public.membresias(empresa_id,usuario_id,rol,activa) values ('c0000000-0000-0000-0000-0000000000c1',ud::uuid,'dueno',true);
  set local role authenticated; perform pg_temp.como(ud);
  perform pg_temp.falla($f$select public.routero_cambiar_miembro('c0000000-0000-0000-0000-0000000000c1','a1000000-0000-0000-0000-000000000002','vendedor',true)$f$, '23514');   -- ya es el último
  perform pg_temp.falla($f$select public.routero_cambiar_miembro('c0000000-0000-0000-0000-0000000000c1','a1000000-0000-0000-0000-000000000002','dueno',false)$f$, '23514');
  -- a second owner who is not the creator can step down (the creator still manages): then he is a plain vendedor
  perform public.routero_cambiar_miembro(ea, ud::uuid, 'vendedor', true);
  perform pg_temp.falla(format($f$select public.routero_equipo(%L)$f$, ea), '42501');   -- old: "ua, ahora vendedor, ya no es dueño ni ve el equipo"
  -- 9. sin sesión (anónimo) no hay nada
  reset role; set local role anon;
  perform pg_temp.falla($f$select public.routero_crear_empresa('x')$f$, '42501');
  perform pg_temp.falla($f$select public.routero_mis_membresias()$f$, '42501');
  perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion('AAAAAAAAAAAAAAAA')$f$), '42501');
  -- usuario sin sesión (uid nulo) con rol authenticated
  reset role; set local role authenticated; perform set_config('request.jwt.claim.sub','',true);
  perform pg_temp.falla($f$select public.routero_crear_empresa('x')$f$, '42501');
  -- 10. el trigger protege también a quien salte las RPC (superusuario): borrar o degradar al último dueño
  reset role;
  perform pg_temp.falla(format($f$delete from public.membresias where empresa_id = %L and usuario_id = %L$f$, eb, ub), '23514');
  perform pg_temp.falla(format($f$update public.membresias set activa = false where empresa_id = %L$f$, eb), '23514');
  -- 11. límite de empresas por usuario
  set local role authenticated; perform pg_temp.como(ub);
  perform public.routero_crear_empresa('B2'); perform public.routero_crear_empresa('B3'); perform public.routero_crear_empresa('B4'); perform public.routero_crear_empresa('B5');
  perform pg_temp.falla($f$select public.routero_crear_empresa('B6')$f$, '22023');
end $$;
rollback;
select 'ok: pruebas_login' as resultado;
