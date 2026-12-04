-- Tell the person BEFORE creating a company whether a free trial is still available.
-- One source of truth for the rule: routero_private.motivo_sin_prueba. consumir_prueba (locks, 180-day cleanup, insert)
-- and the read-only public.routero_prueba_disponible both call it.
begin;

create function routero_private.motivo_sin_prueba(p_usuario uuid) returns text
language plpgsql stable security definer set search_path to '' as $$
declare v_u text := routero_private.huella('usuario', p_usuario::text); v_ip text := null; v_ipraw text := routero_private.ip_cliente();
        v_c text := null; v_correo text := routero_private.correo_normalizado((select u.email from auth.users u where u.id = p_usuario));
begin
 if v_ipraw is not null then v_ip := routero_private.huella('ip', v_ipraw); end if;  -- sin sal_ip: null, sin control por IP
 if v_correo is not null then v_c := routero_private.huella('correo', v_correo); end if;
 if exists (select 1 from routero_private.pruebas_usadas where usuario_huella = v_u or (v_c is not null and correo_huella = v_c)) then return 'cuenta'; end if;
 if v_ip is not null and (select count(*) from routero_private.pruebas_usadas where ip_huella = v_ip and creada_en >= now() - interval '180 days') >= 2 then
   return 'ip';
 end if;
 return null;
end $$;

create or replace function routero_private.consumir_prueba(p_usuario uuid) returns text
language plpgsql security definer set search_path to '' as $$
declare v_u text := routero_private.huella('usuario', p_usuario::text); v_ip text := null; v_ipraw text := routero_private.ip_cliente();
        v_c text := null; v_correo text := routero_private.correo_normalizado((select u.email from auth.users u where u.id = p_usuario));
        v_motivo text;
begin
 if v_ipraw is not null then v_ip := routero_private.huella('ip', v_ipraw); end if;  -- sin sal_ip: null, sin control por IP
 if v_correo is not null then v_c := routero_private.huella('correo', v_correo); end if;
 -- Serializa a la misma cuenta, al mismo correo y a la misma red: dos altas simultáneas no se saltan el límite.
 perform pg_advisory_xact_lock(hashtextextended('prueba:u:' || v_u, 0));
 if v_c is not null then perform pg_advisory_xact_lock(hashtextextended('prueba:c:' || v_c, 0)); end if;
 if v_ip is not null then perform pg_advisory_xact_lock(hashtextextended('prueba:ip:' || v_ip, 0)); end if;
 update routero_private.pruebas_usadas set ip_huella = null where ip_huella is not null and creada_en < now() - interval '180 days';
 v_motivo := routero_private.motivo_sin_prueba(p_usuario);
 if v_motivo is not null then return v_motivo; end if;
 insert into routero_private.pruebas_usadas(usuario_huella, ip_huella, correo_huella) values (v_u, v_ip, v_c);
 return null;
end $$;

-- null = a trial is available; 'cuenta' = this account/email already used one; 'ip' = this network reached its limit.
-- Read-only: never inserts, locks or expires anything.
create function public.routero_prueba_disponible() returns text
language plpgsql stable security definer set search_path to '' as $$
declare v_usuario uuid := auth.uid();
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  return routero_private.motivo_sin_prueba(v_usuario);
end $$;

revoke all on function
  routero_private.motivo_sin_prueba(uuid),
  public.routero_prueba_disponible()
  from public, anon, authenticated, service_role;
grant execute on function public.routero_prueba_disponible() to authenticated;

commit;
