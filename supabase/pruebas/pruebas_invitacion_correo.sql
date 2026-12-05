-- Invitations by signed-in email (20261205000800): no code, no token_hash; the invitee sees the open invitations addressed to their
-- confirmed email and accepts / declines them by id; the owner cancels. Every failure of accept/decline is 'invitacion invalida' (22023).
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('b1000000-0000-0000-0000-000000000001','dueno@ic.test', now()),
 ('b1000000-0000-0000-0000-000000000002','Ana@IC.test', now()),          -- invited as ana@ic.test (case-insensitive)
 ('b1000000-0000-0000-0000-000000000003','sinconfirmar@ic.test', null),
 ('b1000000-0000-0000-0000-000000000004','otra@ic.test', now()),
 ('b1000000-0000-0000-0000-000000000005','gestor@ic.test', now()),
 ('b1000000-0000-0000-0000-000000000006','vendedor@ic.test', now()),
 ('b1000000-0000-0000-0000-000000000007','nadie@ic.test', now()),
 ('b1000000-0000-0000-0000-000000000008','venc@ic.test', now()),
 ('b1000000-0000-0000-0000-000000000009','menor@ic.test', now());
update auth.users set raw_user_meta_data = '{"nombre":"Dueña Dos"}' where id = 'b1000000-0000-0000-0000-000000000001';
set local role authenticated;
create function pg_temp.como(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', format('b1000000-0000-0000-0000-%s', lpad(n::text, 12, '0')), true) $$;
create function pg_temp.falla(sql text, codigo text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'NO FALLO: %', sql;
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'NO FALLO%' then raise; end if;
    if sqlstate <> codigo then raise exception 'codigo % esperado %, mensaje: % (%)', sqlstate, codigo, sqlerrm, sql; end if;
  end;
end $$;
create function pg_temp.pend() returns jsonb language sql as $$ select public.routero_invitaciones_pendientes() $$;
do $$
declare
  e uuid; e2 uuid; x jsonb; ia uuid; io uuid; iu uuid; iv uuid; ig uuid; p jsonb; gestor uuid; menor uuid; despacho uuid; n int;
begin
  perform pg_temp.como(1); x := public.routero_crear_empresa('Empresa IC'); e := (x->>'empresa_id')::uuid;
  select id into despacho from public.perfiles where empresa_id = e and plantilla = 'despacho';
  -- invite: the answer is {id, correo, vence} (no code, no role/profile fields)
  x := public.routero_invitar_perfil(e, ' Ana@IC.test ', despacho);
  ia := (x->>'id')::uuid;
  if ia is null or x->>'correo' <> 'ana@ic.test' or not (x ? 'vence') or (select count(*) from jsonb_object_keys(x)) <> 3 then raise exception '1 respuesta de invitar: %', x; end if;
  io := (public.routero_invitar_perfil(e, 'otra@ic.test', despacho)->>'id')::uuid;
  iu := (public.routero_invitar_perfil(e, 'sinconfirmar@ic.test', despacho)->>'id')::uuid;
  -- the owner's list has the id and no code
  x := public.routero_equipo(e);
  if jsonb_array_length(x->'invitaciones') <> 3 or exists (select 1 from jsonb_array_elements(x->'invitaciones') i where not (i ? 'id') or i ? 'codigo') then raise exception '1b equipo: %', x; end if;

  -- pending list: only the invitations addressed to the signed-in confirmed email
  perform pg_temp.como(2); p := pg_temp.pend();
  if jsonb_array_length(p) <> 1 or (p->0->>'id')::uuid <> ia or p->0->'empresa'->>'nombre' <> 'Empresa IC' or (p->0->'empresa'->>'id')::uuid <> e
     or p->0->'perfil'->>'nombre' is null or p->0->>'vence' is null or p->0->>'invitado_por_nombre' <> 'Dueña Dos' then
    raise exception '2 pendientes de ana: %', p; end if;
  perform pg_temp.como(4); p := pg_temp.pend();
  if jsonb_array_length(p) <> 1 or (p->0->>'id')::uuid <> io then raise exception '2b pendientes de otra: %', p; end if;
  perform pg_temp.como(7); if pg_temp.pend() <> '[]'::jsonb then raise exception '2c quien no fue invitado no ve nada'; end if;
  -- unconfirmed email: sees nothing and cannot accept, even with the id
  perform pg_temp.como(3);
  if pg_temp.pend() <> '[]'::jsonb then raise exception '2d correo sin confirmar ve invitaciones'; end if;
  perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, iu), '22023');
  perform pg_temp.falla(format($f$select public.routero_rechazar_invitacion(%L)$f$, iu), '22023');

  -- accepting another email's invitation: 22023 and no membership
  perform pg_temp.como(4);
  perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, ia), '22023');
  reset role; if exists (select 1 from public.membresias where usuario_id = 'b1000000-0000-0000-0000-000000000004') then raise exception '3 entró con invitación ajena'; end if; set local role authenticated;
  -- unknown id / null
  perform pg_temp.falla($f$select public.routero_aceptar_invitacion('00000000-0000-0000-0000-00000000dead')$f$, '22023');
  perform pg_temp.falla($f$select public.routero_aceptar_invitacion(null)$f$, '22023');

  -- accept by id: membership with the profile, invitation marked accepted, gone from the list; a second accept fails
  perform pg_temp.como(2); x := public.routero_aceptar_invitacion(ia);
  if (x->>'empresa_id')::uuid <> e or x->>'rol' <> 'despacho' or (x->>'perfil_id')::uuid <> despacho then raise exception '4 aceptar: %', x; end if;
  reset role;
  if not exists (select 1 from public.membresias where empresa_id = e and usuario_id = 'b1000000-0000-0000-0000-000000000002' and activa and perfil_id = despacho) then raise exception '4b sin membresía'; end if;
  if (select aceptada_en from routero_private.invitaciones where id = ia) is null then raise exception '4c no quedó aceptada'; end if;
  set local role authenticated;
  if pg_temp.pend() <> '[]'::jsonb then raise exception '4d aceptada sigue en la lista'; end if;
  perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, ia), '22023');
  perform pg_temp.falla(format($f$select public.routero_rechazar_invitacion(%L)$f$, ia), '22023');   -- an accepted one cannot be "declined"

  -- decline removes the row; accepting it afterwards fails; declining twice fails
  perform pg_temp.como(4); x := public.routero_rechazar_invitacion(io);
  if x->>'estado' <> 'rechazada' or pg_temp.pend() <> '[]'::jsonb then raise exception '5 rechazar: %', x; end if;
  reset role; if exists (select 1 from routero_private.invitaciones where id = io) then raise exception '5b la fila sigue'; end if; set local role authenticated;
  perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, io), '22023');
  perform pg_temp.falla(format($f$select public.routero_rechazar_invitacion(%L)$f$, io), '22023');

  -- expired: not listed, 22023 on accept and on decline
  perform pg_temp.como(1); iv := (public.routero_invitar_perfil(e, 'venc@ic.test', despacho)->>'id')::uuid;
  reset role; update routero_private.invitaciones set vence = now() - interval '1 second' where id = iv; set local role authenticated;
  perform pg_temp.como(8);
  if pg_temp.pend() <> '[]'::jsonb then raise exception '6 vencida en la lista'; end if;
  perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, iv), '22023');
  -- inviting the same email again: an expired row is replaced; an open one is refreshed (same id, one row)
  perform pg_temp.como(1); x := public.routero_invitar_perfil(e, 'venc@ic.test', despacho);
  if (x->>'id')::uuid = iv then raise exception '6b la vencida debía reemplazarse'; end if;
  if (public.routero_invitar_perfil(e, 'venc@ic.test', despacho)->>'id')::uuid <> (x->>'id')::uuid then raise exception '6c re-invitar refresca la misma'; end if;
  reset role; select count(*) into n from routero_private.invitaciones where empresa_id = e and correo = 'venc@ic.test'; set local role authenticated;
  if n <> 1 then raise exception '6d una abierta por correo: %', n; end if;

  -- the invitation is the company's: the same email can hold open invitations from two companies
  perform pg_temp.como(7); x := public.routero_crear_empresa('Otra IC'); e2 := (x->>'empresa_id')::uuid;
  perform public.routero_invitar_perfil(e2, 'venc@ic.test', (select id from public.perfiles where empresa_id = e2 and plantilla = 'vendedor'));
  perform pg_temp.como(8); p := pg_temp.pend();
  if jsonb_array_length(p) <> 2 then raise exception '6e dos empresas: %', p; end if;

  -- the owner cancels (equipo:gestionar); a seller cannot, another company cannot, a stranger id fails
  perform pg_temp.como(1); iv := (public.routero_invitar_perfil(e, 'nadie@ic.test', despacho)->>'id')::uuid;
  reset role;
  insert into public.membresias(empresa_id,usuario_id,perfil_id,activa) select e, 'b1000000-0000-0000-0000-000000000006', id, true from public.perfiles where empresa_id = e and plantilla = 'vendedor';
  set local role authenticated;
  perform pg_temp.como(6);
  perform pg_temp.falla(format($f$select public.routero_cancelar_invitacion(%L,%L)$f$, e, iv), '42501');
  perform pg_temp.falla(format($f$select public.routero_invitar_perfil(%L,'x@ic.test',%L)$f$, e, despacho), '42501');   -- a seller does not invite
  perform pg_temp.como(2);
  perform pg_temp.falla(format($f$select public.routero_cancelar_invitacion(%L,%L)$f$, e, iv), '42501');                  -- despacho has no equipo:gestionar
  perform pg_temp.como(7);
  perform pg_temp.falla(format($f$select public.routero_cancelar_invitacion(%L,%L)$f$, e, iv), '42501');                  -- not a member of e
  perform pg_temp.como(1);
  perform pg_temp.falla(format($f$select public.routero_cancelar_invitacion(%L,%L)$f$, e2, iv), '42501');                 -- owner of e only
  perform pg_temp.falla(format($f$select public.routero_cancelar_invitacion(%L,%L)$f$, e, '00000000-0000-0000-0000-00000000dead'), '22023');
  x := public.routero_cancelar_invitacion(e, iv);
  if x->>'estado' <> 'cancelada' then raise exception '7 cancelar: %', x; end if;
  perform pg_temp.falla(format($f$select public.routero_cancelar_invitacion(%L,%L)$f$, e, iv), '22023');
  perform pg_temp.como(7); if exists (select 1 from jsonb_array_elements(pg_temp.pend()) i where (i->>'id')::uuid = iv) then raise exception '7b cancelada sigue en la lista'; end if;

  -- inviter permission is still enforced: a manager (equipo:gestionar) cannot invite a profile above theirs, and when the inviter
  -- loses the right to grant it before the invitee accepts, accepting fails with 42501
  perform pg_temp.como(1);
  gestor := (public.routero_perfil_guardar(e, jsonb_build_object('nombre','Gestor IC','permisos',jsonb_build_array('ver:inicio','equipo:gestionar'),'alcance_ventas','propias_dia','pantalla_inicial','inicio'))->>'perfil_id')::uuid;
  menor := (public.routero_perfil_guardar(e, jsonb_build_object('nombre','Menor IC','permisos',jsonb_build_array('ver:inicio'),'alcance_ventas','propias_dia','pantalla_inicial','inicio'))->>'perfil_id')::uuid;
  reset role; insert into public.membresias(empresa_id,usuario_id,perfil_id,activa) values (e, 'b1000000-0000-0000-0000-000000000005', gestor, true); set local role authenticated;
  perform pg_temp.como(5);
  perform pg_temp.falla(format($f$select public.routero_invitar_perfil(%L,'nadie@ic.test',%L)$f$, e, despacho), '42501');
  ig := (public.routero_invitar_perfil(e, 'menor@ic.test', menor)->>'id')::uuid;
  reset role; update public.perfiles set permisos = array['ver:inicio'] where id = gestor; set local role authenticated;   -- the manager loses equipo:gestionar
  perform pg_temp.como(9);
  if jsonb_array_length(pg_temp.pend()) <> 1 then raise exception '8 se lista aunque el invitador perdió el permiso'; end if;
  perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, ig), '42501');
  reset role;
  if exists (select 1 from public.membresias where usuario_id = 'b1000000-0000-0000-0000-000000000009') then raise exception '8b entró con un invitador sin permiso'; end if;
  if (select aceptada_en from routero_private.invitaciones where id = ig) is not null then raise exception '8c quedó aceptada'; end if;
  -- an invitation without an inviter can never be accepted
  update routero_private.invitaciones set invitado_por = null where id = ig; set local role authenticated; perform pg_temp.como(9);
  perform pg_temp.falla(format($f$select public.routero_aceptar_invitacion(%L)$f$, ig), '42501');
  reset role;

  -- nobody anonymous
  set local role anon;
  perform pg_temp.falla($f$select public.routero_invitaciones_pendientes()$f$, '42501');
  perform pg_temp.falla($f$select public.routero_aceptar_invitacion('00000000-0000-0000-0000-00000000dead')$f$, '42501');
  perform pg_temp.falla($f$select public.routero_rechazar_invitacion('00000000-0000-0000-0000-00000000dead')$f$, '42501');
  perform pg_temp.falla($f$select public.routero_cancelar_invitacion('00000000-0000-0000-0000-00000000dead','00000000-0000-0000-0000-00000000dead')$f$, '42501');
  reset role;
  -- signed-in role without a user id
  set local role authenticated; perform set_config('request.jwt.claim.sub','',true);
  perform pg_temp.falla($f$select public.routero_invitaciones_pendientes()$f$, '42501');
  reset role;
end $$;

-- ===== the migration's data steps over old-style rows (it is re-runnable): expired and no-inviter rows go, one open row per
-- company + email stays (the newest), accepted history stays, the unique index and the drops are in place afterwards
reset role;
insert into public.empresas(id,nombre,creador_id) values ('e1c00000-0000-0000-0000-0000000000d1','Dup IC','b1000000-0000-0000-0000-000000000001');
drop index routero_private.invitaciones_abierta_idx;
insert into routero_private.invitaciones(empresa_id,id,correo,rol,vence,invitado_por,aceptada_en) values
 ('e1c00000-0000-0000-0000-0000000000d1','d1000000-0000-0000-0000-000000000001','dup@ic.test','despacho', now() + interval '1 day',  'b1000000-0000-0000-0000-000000000001', null),
 ('e1c00000-0000-0000-0000-0000000000d1','d1000000-0000-0000-0000-000000000002','dup@ic.test','despacho', now() + interval '3 days', 'b1000000-0000-0000-0000-000000000001', null),
 ('e1c00000-0000-0000-0000-0000000000d1','d1000000-0000-0000-0000-000000000003','dup@ic.test','despacho', now() - interval '1 day',  'b1000000-0000-0000-0000-000000000001', null),
 ('e1c00000-0000-0000-0000-0000000000d1','d1000000-0000-0000-0000-000000000004','dup@ic.test','despacho', now() - interval '2 days', 'b1000000-0000-0000-0000-000000000001', now() - interval '2 days'),
 ('e1c00000-0000-0000-0000-0000000000d1','d1000000-0000-0000-0000-000000000005','sinautor@ic.test','despacho', now() + interval '2 days', null, null),
 ('e1c00000-0000-0000-0000-0000000000d1','d1000000-0000-0000-0000-000000000006','unica@ic.test','despacho', now() + interval '2 days', 'b1000000-0000-0000-0000-000000000001', null);
\i supabase/migrations/20261205000800_routero_invitacion_por_correo.sql
do $$
begin
  if (select array_agg(id::text order by id) from routero_private.invitaciones where empresa_id = 'e1c00000-0000-0000-0000-0000000000d1')
     is distinct from array['d1000000-0000-0000-0000-000000000002','d1000000-0000-0000-0000-000000000004','d1000000-0000-0000-0000-000000000006'] then
    raise exception 'M1 datos tras la migración: %', (select array_agg(id::text order by id) from routero_private.invitaciones where empresa_id = 'e1c00000-0000-0000-0000-0000000000d1'); end if;
  if not exists (select 1 from pg_indexes where indexname = 'invitaciones_abierta_idx') then raise exception 'M2 falta el índice único'; end if;
  begin
    insert into routero_private.invitaciones(empresa_id,correo,rol,vence,invitado_por) values ('e1c00000-0000-0000-0000-0000000000d1','dup@ic.test','despacho', now() + interval '1 day', 'b1000000-0000-0000-0000-000000000001');
    raise exception 'M3 el índice no impide dos abiertas';
  exception when unique_violation then null; end;
end $$;

-- ===== schema: no code, no token_hash, no code-based function; privileges
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'routero_private' and table_name = 'invitaciones' and column_name = 'token_hash') then raise exception 'S1 token_hash sigue'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public','routero_private') and p.proargnames @> array['p_codigo']) then
    raise exception 'S2 queda una función con p_codigo'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public','routero_private') and p.proname in ('routero_aceptar_invitacion_sin_legal','aceptar_invitacion_sin_revision','invitar_perfil_sin_autor')) then
    raise exception 'S3 quedan las funciones sin_legal / sin_revision / sin_autor'; end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'routero_aceptar_invitacion') <> 1
     or not exists (select 1 from pg_proc where oid = 'public.routero_aceptar_invitacion(uuid)'::regprocedure) then raise exception 'S4 una sola aceptar, por id'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','routero_private') and p.prokind = 'f' and pg_get_functiondef(p.oid) ilike '%token_hash%') then
    raise exception 'S5 alguna función nombra token_hash'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','routero_private') and p.proname = 'invitar') then
    raise exception 'S8 queda routero_invitar (por rol)'; end if;
  if has_function_privilege('anon', 'public.routero_invitaciones_pendientes()', 'execute') or has_function_privilege('anon', 'public.routero_aceptar_invitacion(uuid)', 'execute')
     or has_function_privilege('anon', 'public.routero_rechazar_invitacion(uuid)', 'execute') or has_function_privilege('anon', 'public.routero_cancelar_invitacion(uuid,uuid)', 'execute')
     or has_function_privilege('anon', 'routero_private.aceptar_invitacion(uuid)', 'execute') then raise exception 'S6 anon ejecuta'; end if;
  if not (has_function_privilege('authenticated', 'public.routero_invitaciones_pendientes()', 'execute') and has_function_privilege('authenticated', 'public.routero_aceptar_invitacion(uuid)', 'execute')
     and has_function_privilege('authenticated', 'public.routero_rechazar_invitacion(uuid)', 'execute') and has_function_privilege('authenticated', 'public.routero_cancelar_invitacion(uuid,uuid)', 'execute')) then
    raise exception 'S7 authenticated no ejecuta'; end if;
end $$;
rollback;
