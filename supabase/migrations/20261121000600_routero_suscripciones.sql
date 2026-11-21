-- Subscription administration. No checkout, charges, or deletion for non-payment.
begin;
create table routero_private.operadores (
 usuario_id uuid primary key references auth.users(id) on delete cascade,
 activo boolean not null default true
);
create table routero_private.planes (
 id text primary key check (id ~ '^[a-z][a-z0-9_-]{0,39}$'),
 nombre text not null check (length(btrim(nombre)) between 1 and 80),
 alta_centavos bigint check (alta_centavos between 0 and 100000000),
 mensual_centavos bigint check (mensual_centavos between 0 and 100000000),
 moneda text not null default 'USD' check (moneda ~ '^[A-Z]{3}$'),
 usuarios integer check (usuarios between 1 and 100000),
 dispositivos integer check (dispositivos between 1 and 100000),
 modulos text[] not null,
 gracia_dias integer not null default 0 check (gracia_dias between 0 and 365),
 contacto text not null default '' check (length(contacto)<=200),
 activo boolean not null default true,
 version integer not null default 1
);
-- Draft plans have no prices or invented commercial limits. Operator configures them.
insert into routero_private.planes(id,nombre,modulos) select id,nombre,
 array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar','sheets']
 from (values ('prueba','Trial'),('basico','Basic'),('pro','Pro')) p(id,nombre);
create table routero_private.suscripciones (
 empresa_id uuid primary key references public.empresas(id) on delete cascade,
 plan_id text not null default 'prueba' references routero_private.planes(id),
 estado text not null default 'prueba' check (estado in ('prueba','activa','vencida','suspendida','cancelada')),
 inicio timestamptz not null default now(), fin_prueba timestamptz, proximo_cobro timestamptz,
 notas text not null default '' check (length(notas)<=2000),
 version integer not null default 1,
 actualizada_en timestamptz not null default now()
);
create table routero_private.suscripcion_historial (
 id uuid primary key default gen_random_uuid(),
 empresa_id uuid not null references public.empresas(id) on delete cascade,
 actor uuid references auth.users(id) on delete set null,
 fecha timestamptz not null default now(), accion text not null,
 antes jsonb, despues jsonb, motivo text not null check (length(btrim(motivo)) between 1 and 500),
 op_id uuid not null, solicitud jsonb, unique(empresa_id,op_id)
);
create table routero_private.plan_historial (
 id uuid primary key default gen_random_uuid(), plan_id text not null,
 actor uuid references auth.users(id) on delete set null,
 fecha timestamptz not null default now(), antes jsonb, despues jsonb not null
);
create table routero_private.suscripcion_pagos (
 empresa_id uuid not null references public.empresas(id) on delete cascade,
 id uuid not null, monto_centavos bigint not null check (monto_centavos between 1 and 100000000),
 moneda text not null check (moneda ~ '^[A-Z]{3}$'), fecha timestamptz not null,
 referencia text not null check (length(btrim(referencia)) between 1 and 200),
 actor uuid references auth.users(id) on delete set null,
 registrado_en timestamptz not null default now(), primary key(empresa_id,id)
);
create table routero_private.suscripcion_dispositivos (
 empresa_id uuid not null references public.empresas(id) on delete cascade,
 sesion uuid not null, usuario_id uuid not null references auth.users(id) on delete cascade,
 activo boolean not null default true, ultima_actividad timestamptz not null default now(),
 primary key(empresa_id,sesion)
);
create index on routero_private.suscripcion_historial(empresa_id,fecha desc);
create index on routero_private.suscripcion_dispositivos(empresa_id) where activo;
-- Explicitly close tables even on installations with permissive default privileges.
revoke all on routero_private.operadores,routero_private.planes,routero_private.suscripciones,
 routero_private.suscripcion_historial,routero_private.suscripcion_pagos,routero_private.suscripcion_dispositivos from public,anon,authenticated;
revoke all on routero_private.plan_historial from public,anon,authenticated;
alter table routero_private.plan_historial enable row level security;
alter table routero_private.operadores enable row level security;
alter table routero_private.planes enable row level security;
alter table routero_private.suscripciones enable row level security;
alter table routero_private.suscripcion_historial enable row level security;
alter table routero_private.suscripcion_pagos enable row level security;
alter table routero_private.suscripcion_dispositivos enable row level security;
insert into routero_private.suscripciones(empresa_id) select id from public.empresas;
create function routero_private.iniciar_suscripcion() returns trigger language plpgsql security definer set search_path='' as $$
begin insert into routero_private.suscripciones(empresa_id) values(new.id); return new; end $$;
create trigger iniciar_suscripcion after insert on public.empresas for each row execute function routero_private.iniciar_suscripcion();
create function routero_private.es_operador() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from routero_private.operadores where usuario_id=auth.uid() and activo)
$$;
create function public.routero_soy_operador() returns boolean language sql stable security definer set search_path='' as $$
 select routero_private.es_operador()
$$;
create function routero_private.exigir_operador() returns void language plpgsql security definer set search_path='' as $$
begin if not routero_private.es_operador() then raise exception 'Operator access required' using errcode='42501'; end if; end $$;
create function routero_private.estado_suscripcion(e uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('empresa_id',s.empresa_id,'plan_id',p.id,'plan',p.nombre,'estado',x.estado,
 'inicio',s.inicio,'fin_prueba',s.fin_prueba,'proximo_cobro',s.proximo_cobro,'version',s.version,
 'gracia_hasta',x.limite+make_interval(days=>p.gracia_dias),
 'solo_lectura',x.estado in ('suspendida','cancelada') or (x.estado='vencida' and (x.limite is null or now()>=x.limite+make_interval(days=>p.gracia_dias))),
 'dias_prueba',case when s.fin_prueba is not null then greatest(0,ceil(extract(epoch from (s.fin_prueba-now()))/86400)) end,
 'usuarios',p.usuarios,'dispositivos',p.dispositivos,'modulos',p.modulos,'contacto',p.contacto,
 'alta_centavos',p.alta_centavos,'mensual_centavos',p.mensual_centavos,'moneda',p.moneda,
 'usuarios_usados',(select count(*) from public.membresias m where m.empresa_id=e and m.activa),
 'dispositivos_usados',(select count(*) from routero_private.suscripcion_dispositivos d where d.empresa_id=e and d.activo))
 from routero_private.suscripciones s join routero_private.planes p on p.id=s.plan_id
 cross join lateral (select case when s.estado='prueba' and s.fin_prueba<=now() then 'vencida'
 when s.estado='activa' and s.proximo_cobro<=now() then 'vencida' else s.estado end estado,
 case when s.estado='prueba' then s.fin_prueba else s.proximo_cobro end limite) x where s.empresa_id=e
$$;
create function public.routero_mi_plan(p_empresa uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not routero_private.puede(p_empresa,'config:empresa') then raise exception 'Company management access required' using errcode='42501'; end if;
 return routero_private.estado_suscripcion(p_empresa);
end $$;
-- All members need the effective restriction, without commercial notes, prices or operator data.
create function public.routero_acceso_plan(p_empresa uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 if not routero_private.es_miembro(p_empresa) then raise exception 'Membership required' using errcode='42501'; end if;
 r:=routero_private.estado_suscripcion(p_empresa);
 return r-array['alta_centavos','mensual_centavos','moneda','contacto','inicio','proximo_cobro'];
end $$;
create function public.routero_operador_empresas(p_buscar text default '',p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform routero_private.exigir_operador();
 if p_offset<0 or p_buscar is null or length(p_buscar)>100 then raise exception 'Invalid search' using errcode='22023'; end if;
 return coalesce((select jsonb_agg(x.d order by x.nombre,x.id) from (
 select e.nombre,e.id,routero_private.estado_suscripcion(e.id)||jsonb_build_object('empresa',e.nombre,'notas',s.notas,
 'ultima_actividad',(select max(d.ultima_actividad) from routero_private.suscripcion_dispositivos d where d.empresa_id=e.id)) d
 from public.empresas e join routero_private.suscripciones s on s.empresa_id=e.id
 where e.nombre ilike '%'||p_buscar||'%' order by e.nombre,e.id limit 50 offset p_offset) x),'[]');
end $$;
create function public.routero_operador_planes() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform routero_private.exigir_operador(); return (select jsonb_agg(to_jsonb(p) order by id) from routero_private.planes p); end $$;
create function public.routero_operador_guardar_plan(p_plan jsonb,p_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p routero_private.planes%rowtype; anterior jsonb;
begin
 perform routero_private.exigir_operador();
 if jsonb_typeof(p_plan)<>'object' or p_plan-array['id','nombre','alta_centavos','mensual_centavos','moneda','usuarios','dispositivos','modulos','gracia_dias','contacto','activo']<>'{}' then raise exception 'Invalid plan' using errcode='22023'; end if;
 p:=jsonb_populate_record(null::routero_private.planes,p_plan);
 select to_jsonb(x) into anterior from routero_private.planes x where id=p.id for update;
 if p.modulos is null or not p.modulos <@ array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar','sheets'] then raise exception 'Invalid modules' using errcode='22023'; end if;
 if p_version=0 then
 insert into routero_private.planes(id,nombre,alta_centavos,mensual_centavos,moneda,usuarios,dispositivos,modulos,gracia_dias,contacto,activo)
 values(p.id,p.nombre,p.alta_centavos,p.mensual_centavos,p.moneda,p.usuarios,p.dispositivos,p.modulos,p.gracia_dias,p.contacto,p.activo);
 else
 update routero_private.planes set nombre=p.nombre,alta_centavos=p.alta_centavos,mensual_centavos=p.mensual_centavos,moneda=p.moneda,
 usuarios=p.usuarios,dispositivos=p.dispositivos,modulos=p.modulos,gracia_dias=p.gracia_dias,contacto=p.contacto,activo=p.activo,version=version+1 where id=p.id and version=p_version;
 if not found then raise exception 'Plan changed; refresh' using errcode='40001'; end if;
 end if;
 insert into routero_private.plan_historial(plan_id,actor,antes,despues)
 select p.id,auth.uid(),anterior,to_jsonb(x) from routero_private.planes x where id=p.id;
 return (select to_jsonb(x) from routero_private.planes x where id=p.id);
end $$;
create function public.routero_operador_cambiar(p_empresa uuid,p_version integer,p_op uuid,p_cambios jsonb,p_motivo text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a routero_private.suscripciones%rowtype; n routero_private.suscripciones%rowtype; anterior jsonb; r jsonb;
begin
 perform routero_private.exigir_operador();
 if p_op is null or length(btrim(p_motivo)) not between 1 and 500 or p_motivo is null or jsonb_typeof(p_cambios) is distinct from 'object'
 or p_cambios-array['plan_id','estado','fin_prueba','proximo_cobro','notas']<>'{}' then raise exception 'Invalid subscription change' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_empresa::text,9406));
 select * into a from routero_private.suscripciones where empresa_id=p_empresa for update;
 if not found or routero_private.empresa_en_borrado(p_empresa) then raise exception 'Company unavailable' using errcode='55000'; end if;
 select despues into r from routero_private.suscripcion_historial where empresa_id=p_empresa and op_id=p_op;
 if found then
 if not exists(select 1 from routero_private.suscripcion_historial where empresa_id=p_empresa and op_id=p_op and solicitud=jsonb_build_object('cambios',p_cambios,'motivo',p_motivo)) then raise exception 'Operation ID reused with different details' using errcode='22023'; end if;
 return r; end if;
 if a.version<>p_version then raise exception 'Subscription changed; refresh' using errcode='40001'; end if;
 n:=jsonb_populate_record(a,p_cambios);
 if not exists(select 1 from routero_private.planes where id=n.plan_id and activo) then raise exception 'Plan unavailable' using errcode='22023'; end if;
 anterior:=to_jsonb(a);
 update routero_private.suscripciones set plan_id=n.plan_id,estado=n.estado,fin_prueba=n.fin_prueba,proximo_cobro=n.proximo_cobro,
 notas=n.notas,version=version+1,actualizada_en=now() where empresa_id=p_empresa returning * into n;
 insert into routero_private.suscripcion_historial(empresa_id,actor,accion,antes,despues,motivo,op_id,solicitud)
 values(p_empresa,auth.uid(),'subscription',anterior,to_jsonb(n),p_motivo,p_op,jsonb_build_object('cambios',p_cambios,'motivo',p_motivo));
 return to_jsonb(n);
end $$;
create function public.routero_operador_pago(p_empresa uuid,p_id uuid,p_centavos bigint,p_moneda text,p_fecha timestamptz,p_referencia text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r routero_private.suscripcion_pagos%rowtype;
begin
 perform routero_private.exigir_operador();
 perform pg_advisory_xact_lock(hashtextextended(p_empresa::text,9406));
 if routero_private.empresa_en_borrado(p_empresa) then raise exception 'Company unavailable' using errcode='55000'; end if;
 select * into r from routero_private.suscripcion_pagos where empresa_id=p_empresa and id=p_id;
 if found then
 if (r.monto_centavos,r.moneda,r.fecha,r.referencia) is distinct from (p_centavos,p_moneda,p_fecha,p_referencia) then raise exception 'Payment ID reused with different details' using errcode='22023'; end if;
 return to_jsonb(r); end if;
 insert into routero_private.suscripcion_pagos(empresa_id,id,monto_centavos,moneda,fecha,referencia,actor)
 values(p_empresa,p_id,p_centavos,p_moneda,p_fecha,p_referencia,auth.uid()) returning * into r;
 insert into routero_private.suscripcion_historial(empresa_id,actor,accion,despues,motivo,op_id)
 values(p_empresa,auth.uid(),'manual_payment',to_jsonb(r)-'actor','Manual payment record; no charge made',p_id);
 return to_jsonb(r);
end $$;
create function public.routero_operador_historial(p_empresa uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform routero_private.exigir_operador(); return coalesce((select jsonb_agg(to_jsonb(x) order by fecha desc,id) from (
 select * from routero_private.suscripcion_historial where empresa_id=p_empresa order by fecha desc,id limit 100) x),'[]'); end $$;
-- Device slots represent Auth sessions, never a browser supplied fingerprint. Revoked sessions cannot register again.
create function routero_private.comprobar_suscripcion(e uuid) returns void language plpgsql security definer set search_path='' as $$
declare r jsonb; sid uuid; d routero_private.suscripcion_dispositivos%rowtype;
begin
 if auth.uid() is null then return; end if; -- administrative SQL / worker, never an anonymous RPC (existing RPCs still require membership)
 perform pg_advisory_xact_lock(hashtextextended(e::text,9406));
 r:=routero_private.estado_suscripcion(e);
 if (r->>'solo_lectura')::boolean then raise exception 'Subscription is read-only. View, export and account deletion remain available.' using errcode='P0402'; end if;
 sid:=nullif(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id','')::uuid;
 if sid is null then
 if r->>'dispositivos' is not null then raise exception 'Sign in again to register this device slot' using errcode='P0402'; end if;
 return; end if;
 select * into d from routero_private.suscripcion_dispositivos where empresa_id=e and sesion=sid;
 if found and (not d.activo or d.usuario_id<>auth.uid()) then raise exception 'Device slot revoked; sign in again' using errcode='P0402'; end if;
 if not found then
 if r->>'dispositivos' is not null and (select count(*) from routero_private.suscripcion_dispositivos where empresa_id=e and activo)>=(r->>'dispositivos')::integer then raise exception 'Device limit reached' using errcode='P0402'; end if;
 insert into routero_private.suscripcion_dispositivos(empresa_id,sesion,usuario_id) values(e,sid,auth.uid());
 else update routero_private.suscripcion_dispositivos set ultima_actividad=now() where empresa_id=e and sesion=sid; end if;
end $$;
create function public.routero_operador_dispositivos(p_empresa uuid,p_revocar uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform routero_private.exigir_operador();
 perform pg_advisory_xact_lock(hashtextextended(p_empresa::text,9406));
 if p_revocar is not null then update routero_private.suscripcion_dispositivos set activo=false where empresa_id=p_empresa and sesion=p_revocar; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('sesion',sesion,'activo',activo,'ultima_actividad',ultima_actividad) order by ultima_actividad desc)
 from routero_private.suscripcion_dispositivos where empresa_id=p_empresa),'[]');
end $$;
-- Trigger guard reaches security-definer RPCs and prevents bypass through direct table writes.
create function routero_private.guardar_limites_plan() returns trigger language plpgsql security definer set search_path='' as $$
declare e uuid; r jsonb; maximo integer; modulo text;
begin
 e:=case when tg_table_name='empresas' then (to_jsonb(new)->>'id')::uuid else coalesce((to_jsonb(new)->>'empresa_id')::uuid,(to_jsonb(old)->>'empresa_id')::uuid) end;
 if auth.uid() is null or routero_private.empresa_en_borrado(e) or exists(select 1 from routero_private.borrados where usuario_id=auth.uid() and tipo='cuenta' and estado<>'completo') then
 if tg_op='DELETE' then return old; else return new; end if; end if;
 -- Membership removal and ownership handover remain possible before account deletion.
 if tg_table_name='membresias' then
 if tg_op='UPDATE' and not new.activa then return new; end if;
 end if;
 if tg_table_name='empresas' and tg_op='UPDATE' and to_jsonb(new)-'creador_id'=to_jsonb(old)-'creador_id' then return new; end if;
 perform routero_private.comprobar_suscripcion(e);
 r:=routero_private.estado_suscripcion(e);
 modulo:=case tg_table_name when 'rutas' then 'entregas' when 'paradas' then 'entregas' when 'pagos' then 'cobros' when 'camiones' then 'camiones' when 'bases' then 'camiones' when 'integraciones_google' then 'sheets' end;
 if modulo is not null and not (r->'modulos' ? modulo) then raise exception 'Module is not included in this plan' using errcode='P0402'; end if;
 if tg_table_name='empresas' and tg_op='UPDATE' then
 for modulo in select jsonb_object_keys(coalesce(new.personalizacion->'modulos','{}')) loop
 if (new.personalizacion->'modulos'->>modulo)::boolean and not (r->'modulos' ? modulo) and
 new.personalizacion->'modulos'->modulo is distinct from old.personalizacion->'modulos'->modulo then raise exception 'Module is not included in this plan' using errcode='P0402'; end if;
 end loop; end if;
 if tg_table_name='membresias' and tg_op<>'DELETE' then
 if new.activa and (tg_op='INSERT' or not old.activa) then
 maximo:=(r->>'usuarios')::integer;
 if maximo is not null and (select count(*) from public.membresias where empresa_id=e and activa)>=maximo then raise exception 'User limit reached' using errcode='P0402'; end if;
 end if;
 end if;
 if tg_op='DELETE' then return old; else return new; end if;
end $$;
do $$ declare t text; begin
 foreach t in array array['config','clientes','productos','variantes','ventas','lineas_venta','pagos','movimientos','rutas','paradas','camiones','membresias','perfiles'] loop
 execute format('create trigger plan_guard before insert or update or delete on public.%I for each row execute function routero_private.guardar_limites_plan()',t);
 end loop;
 create trigger plan_guard before update on public.empresas for each row execute function routero_private.guardar_limites_plan();
 create trigger plan_guard before insert or update or delete on routero_private.invitaciones for each row execute function routero_private.guardar_limites_plan();
 create trigger plan_guard before insert or update or delete on routero_private.costos for each row execute function routero_private.guardar_limites_plan();
 create trigger plan_guard before insert or update or delete on routero_private.integraciones_google for each row execute function routero_private.guardar_limites_plan();
 if to_regclass('public.bases') is not null then
 execute 'create trigger plan_guard before insert or update or delete on public.bases for each row execute function routero_private.guardar_limites_plan()';
 end if;
end $$;
-- Explicit inventory operations require the module; automatic stock entries from a sale remain transactional.
alter function routero_private.exigir_permiso(uuid,text) rename to exigir_permiso_sin_plan;
create function routero_private.exigir_permiso(p_empresa uuid,p_permiso text) returns public.perfiles
language plpgsql security definer set search_path='' as $$
declare p public.perfiles%rowtype; modulo text; r jsonb;
begin
 p:=routero_private.exigir_permiso_sin_plan(p_empresa,p_permiso);
 modulo:=case p_permiso when 'inventario:registrar' then 'inventario' when 'ruta:editar' then 'entregas'
 when 'cobro:registrar' then 'cobros' when 'camiones:editar' then 'camiones' end;
 r:=routero_private.estado_suscripcion(p_empresa);
 if modulo is not null and not (r->'modulos' ? modulo) then raise exception 'Module is not included in this plan' using errcode='P0402'; end if;
 return p;
end $$;
revoke all on function routero_private.exigir_permiso(uuid,text) from public,anon;
grant execute on function routero_private.exigir_permiso(uuid,text) to authenticated;
-- The bases RPC in #31 may be deployed after this migration. Guard its shared authorization helper too,
-- so ordering cannot leave base writes available in a suspended company.
alter function routero_private.exigir_alguno(uuid,text[]) rename to exigir_alguno_sin_plan;
create function routero_private.exigir_alguno(p_empresa uuid,p_permisos text[]) returns public.perfiles
language plpgsql security definer set search_path='' as $$
declare p public.perfiles%rowtype; r jsonb;
begin
 p:=routero_private.exigir_alguno_sin_plan(p_empresa,p_permisos);
 if p_permisos @> array['config:empresa','camiones:editar'] then
 perform routero_private.comprobar_suscripcion(p_empresa);
 r:=routero_private.estado_suscripcion(p_empresa);
 if not (r->'modulos' ? 'camiones') then raise exception 'Truck bases are not included in this plan' using errcode='P0402'; end if;
 end if;
 return p;
end $$;
revoke all on function routero_private.exigir_alguno(uuid,text[]) from public,anon;
grant execute on function routero_private.exigir_alguno(uuid,text[]) to authenticated;
-- Read-only does not remove reporting access, but excluded report/payment/delivery modules still apply in the server response.
create or replace function public.routero_panel(p_empresa uuid,p_periodo text default 'hoy') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb; p jsonb; quitar text[]:='{}'; grupo text;
begin
 if not routero_private.es_miembro(p_empresa) then raise exception 'Membership required' using errcode='42501'; end if;
 p:=routero_private.estado_suscripcion(p_empresa);
 if not (p->'modulos' ? 'reportes') then raise exception 'Reports are not included in this plan' using errcode='42501'; end if;
 r:=routero_private.panel(p_empresa,p_periodo); -- Original permission, scope and company module checks.
 if not (p->'modulos' ? 'cobros') then
 quitar:=quitar||array['cobrado_centavos','saldo_centavos','cobros_periodo_centavos'];
 r:=jsonb_set(r,'{modulos,cobros}','false'); end if;
 if not (p->'modulos' ? 'entregas') then
 quitar:=quitar||array['entregadas','pendientes','incidencias'];
 r:=jsonb_set(jsonb_set(r,'{modulos,entregas}','false'),'{choferes}','[]'); end if;
 r:=jsonb_set(r,'{resumen}',(r->'resumen')-quitar);
 foreach grupo in array array['vendedores','choferes'] loop
 r:=jsonb_set(r,array[grupo],coalesce((select jsonb_agg(x-quitar) from jsonb_array_elements(r->grupo)x),'[]'));
 end loop;
 return r;
end $$;
-- Storage uploads are also writes; preserve existing path/permission validation.
alter function routero_private.foto_acceso(text,boolean) rename to foto_acceso_sin_plan;
create function routero_private.foto_acceso(p_nombre text,p_escribir boolean) returns boolean language plpgsql volatile security definer set search_path='' as $$
declare e uuid; r jsonb;
begin
 if not routero_private.foto_acceso_sin_plan(p_nombre,p_escribir) then return false; end if;
 if not p_escribir then return true; end if;
 e:=split_part(p_nombre,'/',1)::uuid; r:=routero_private.estado_suscripcion(e);
 perform routero_private.comprobar_suscripcion(e);
 return not coalesce((r->>'solo_lectura')::boolean,false) and r->'modulos' ? 'fotos';
end $$;
-- Existing policies retain the original function OID after a rename: add a restrictive plan policy.
create policy routero_fotos_plan on storage.objects as restrictive for insert to authenticated
 with check(bucket_id<>'routero-fotos' or routero_private.foto_acceso(name,true));
revoke all on function routero_private.iniciar_suscripcion(),routero_private.es_operador(),routero_private.exigir_operador(),
 routero_private.estado_suscripcion(uuid),routero_private.comprobar_suscripcion(uuid),routero_private.guardar_limites_plan(),routero_private.foto_acceso(text,boolean) from public,anon,authenticated;
grant execute on function routero_private.foto_acceso(text,boolean) to authenticated;
do $$ declare f record; begin
 for f in select p.oid::regprocedure firma from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and (p.proname like 'routero_operador_%' or p.proname in ('routero_mi_plan','routero_acceso_plan','routero_soy_operador')) loop
 execute format('revoke all on function %s from public,anon',f.firma);
 execute format('grant execute on function %s to authenticated',f.firma);
 end loop;
end $$;
commit;
