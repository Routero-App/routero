-- Billing comparison/preview only. No payment credentials, charges or subscription mutations.
begin;
alter table routero_private.planes
 add column visible_en_web boolean not null default false,
 add column asistencia_centavos bigint check (asistencia_centavos between 0 and 100000000);
-- Custom/negotiated plans remain private by default.
update routero_private.planes set visible_en_web=true, asistencia_centavos=9900, version=version+1
 where id in ('esencial','distribucion','business');
insert into routero_private.plan_historial(plan_id,actor,antes,despues)
 select id,null,null,to_jsonb(p) from routero_private.planes p where id in ('esencial','distribucion','business');
create function public.routero_catalogo_planes(p_empresa uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare planes jsonb;
begin
 if not routero_private.puede(p_empresa,'config:empresa') then
 raise exception 'Company management access required' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'nombre',p.nombre,'moneda',p.moneda,
 'mensual_centavos',p.mensual_centavos,'alta_centavos',p.alta_centavos,'asistencia_centavos',p.asistencia_centavos,
 'usuarios',p.usuarios,'modulos',p.modulos,'version',p.version) order by p.mensual_centavos,p.id),'[]') into planes
 from (select * from routero_private.planes where activo and visible_en_web
 and mensual_centavos is not null and alta_centavos is not null order by mensual_centavos,id limit 50) p;
 return jsonb_build_object('planes',planes,'actual',routero_private.estado_suscripcion(p_empresa),'pagos_habilitados',false);
end $$;
revoke all on function public.routero_catalogo_planes(uuid) from public,anon;
grant execute on function public.routero_catalogo_planes(uuid) to authenticated;
-- Omitting new fields preserves their stored values for older operator clients.
create or replace function public.routero_operador_guardar_plan(p_plan jsonb,p_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p routero_private.planes%rowtype; anterior jsonb;
begin
 perform routero_private.exigir_operador();
 if p_version is null or p_version<0 or jsonb_typeof(p_plan) is distinct from 'object' or
 p_plan-array['id','nombre','alta_centavos','mensual_centavos','moneda','usuarios','dispositivos','modulos','gracia_dias','contacto','activo','visible_en_web','asistencia_centavos']<>'{}'
 then raise exception 'Invalid plan' using errcode='22023'; end if;
 select * into p from routero_private.planes where id=p_plan->>'id' for update;
 anterior:=case when found then to_jsonb(p) else null end;
 if (p_version=0 and anterior is not null) or (p_version>0 and (anterior is null or p.version is distinct from p_version))
 then raise exception 'Plan changed; refresh' using errcode='40001'; end if;
 p:=jsonb_populate_record(p,p_plan);
 if p.modulos is null or not p.modulos <@ array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar','sheets'] then raise exception 'Invalid modules' using errcode='22023'; end if;
 if p_version=0 then
 insert into routero_private.planes(id,nombre,alta_centavos,mensual_centavos,moneda,usuarios,dispositivos,modulos,gracia_dias,contacto,activo,visible_en_web,asistencia_centavos)
 values(p.id,p.nombre,p.alta_centavos,p.mensual_centavos,p.moneda,p.usuarios,p.dispositivos,p.modulos,p.gracia_dias,p.contacto,p.activo,coalesce(p.visible_en_web,false),p.asistencia_centavos);
 else
 update routero_private.planes set nombre=p.nombre,alta_centavos=p.alta_centavos,mensual_centavos=p.mensual_centavos,moneda=p.moneda,
 usuarios=p.usuarios,dispositivos=p.dispositivos,modulos=p.modulos,gracia_dias=p.gracia_dias,contacto=p.contacto,activo=p.activo,
 visible_en_web=p.visible_en_web,asistencia_centavos=p.asistencia_centavos,version=version+1 where id=p.id;
 end if;
 insert into routero_private.plan_historial(plan_id,actor,antes,despues)
 select p.id,auth.uid(),anterior,to_jsonb(x) from routero_private.planes x where id=p.id;
 return (select to_jsonb(x) from routero_private.planes x where id=p.id);
end $$;
revoke all on function public.routero_operador_guardar_plan(jsonb,integer) from public,anon;
grant execute on function public.routero_operador_guardar_plan(jsonb,integer) to authenticated;
commit;
