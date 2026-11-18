-- Routero · Parte C: login con usuarios de Supabase, roles e invitaciones.
-- Va después de 20261116000100_routero_v1.sql (esquema multiempresa). Convive con las migraciones del piloto
-- (lp_*): no toca ninguna tabla ni función lp_*. Nunca se aplica al Supabase del piloto.
begin;

-- Marca de la empresa: la leen todos los miembros (política empresa_propia) y solo la cambia el dueño por RPC.
alter table public.empresas add column marca jsonb not null default '{}' check (jsonb_typeof(marca) = 'object');
alter table public.empresas add column creada_en timestamptz not null default now();

-- ---------------------------------------------------------------------------
-- Regla: siempre debe quedar al menos un dueño activo en cada empresa
-- ---------------------------------------------------------------------------
create function routero_private.proteger_ultimo_dueno() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_otros integer;
begin
  if old.rol = 'dueno' and old.activa and
     (tg_op = 'DELETE' or new.rol <> 'dueno' or not new.activa or new.empresa_id <> old.empresa_id or new.usuario_id <> old.usuario_id) then
    select count(*) into v_otros from (
      select 1 from public.membresias m
      where m.empresa_id = old.empresa_id and m.rol = 'dueno' and m.activa and m.usuario_id <> old.usuario_id for update) x;
    if v_otros = 0 then
      raise exception 'debe quedar al menos un dueno activo' using errcode = '23514';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function routero_private.proteger_ultimo_dueno() from public;
create trigger ultimo_dueno before update or delete on public.membresias
  for each row execute function routero_private.proteger_ultimo_dueno();

-- ---------------------------------------------------------------------------
-- Crear empresa: quien la crea queda como dueño
-- ---------------------------------------------------------------------------
create function routero_private.crear_empresa(p_nombre text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_usuario uuid := auth.uid(); v_nombre text := btrim(coalesce(p_nombre,'')); v_id uuid;
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  if v_nombre = '' or length(v_nombre) > 120 then raise exception 'nombre invalido' using errcode = '22023'; end if;
  if (select count(*) from public.membresias where usuario_id = v_usuario and rol = 'dueno') >= 5 then
    raise exception 'demasiadas empresas' using errcode = '22023';
  end if;
  insert into public.empresas(nombre, marca) values (v_nombre, jsonb_build_object('nombre', v_nombre)) returning id into v_id;
  insert into public.membresias(empresa_id, usuario_id, rol, activa) values (v_id, v_usuario, 'dueno', true);
  return jsonb_build_object('empresa_id', v_id, 'rol', 'dueno');
end $$;

-- ---------------------------------------------------------------------------
-- Invitaciones: código de un solo uso, atado al correo, con vencimiento (7 días). Solo se guarda su huella.
-- ---------------------------------------------------------------------------
create function routero_private.invitar(p_empresa uuid, p_correo text, p_rol text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_correo text := lower(btrim(coalesce(p_correo,''))); v_codigo text; v_vence timestamptz := now() + interval '7 days';
begin
  if routero_private.rol(p_empresa) is distinct from 'dueno' then raise exception 'sin permiso' using errcode = '42501'; end if;
  if v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_correo) > 200 then raise exception 'correo invalido' using errcode = '22023'; end if;
  if p_rol is null or p_rol not in ('dueno','despacho','vendedor','chofer') then raise exception 'rol invalido' using errcode = '22023'; end if;
  if (select count(*) from routero_private.invitaciones where empresa_id = p_empresa and aceptada_en is null and vence > now()) >= 50 then
    raise exception 'demasiadas invitaciones pendientes' using errcode = '22023';
  end if;
  -- una invitación nueva al mismo correo anula las anteriores sin usar
  update routero_private.invitaciones set vence = now()
    where empresa_id = p_empresa and correo = v_correo and aceptada_en is null and vence > now();
  v_codigo := upper(substr(replace(gen_random_uuid()::text,'-',''), 1, 16));
  insert into routero_private.invitaciones(empresa_id, correo, rol, token_hash, vence)
    values (p_empresa, v_correo, p_rol, encode(sha256(convert_to(v_codigo,'utf8')),'hex'), v_vence);
  return jsonb_build_object('codigo', v_codigo, 'correo', v_correo, 'rol', p_rol, 'vence', v_vence);
end $$;

create function routero_private.aceptar_invitacion(p_codigo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_correo text; v_inv routero_private.invitaciones%rowtype;
  v_codigo text := upper(regexp_replace(coalesce(p_codigo,''), '[^A-Za-z0-9]', '', 'g'));
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  select lower(btrim(email)) into v_correo from auth.users where id = v_usuario;
  select * into v_inv from routero_private.invitaciones
    where token_hash = encode(sha256(convert_to(v_codigo,'utf8')),'hex') for update;
  if not found or v_inv.aceptada_en is not null or v_inv.vence <= now() or v_inv.correo is distinct from v_correo then
    raise exception 'invitacion invalida' using errcode = '22023';     -- un solo mensaje: no revela cuál falló
  end if;
  insert into public.membresias(empresa_id, usuario_id, rol, activa) values (v_inv.empresa_id, v_usuario, v_inv.rol, true)
    on conflict (empresa_id, usuario_id) do update set rol = excluded.rol, activa = true;
  update routero_private.invitaciones set aceptada_en = now() where empresa_id = v_inv.empresa_id and id = v_inv.id;
  return jsonb_build_object('empresa_id', v_inv.empresa_id, 'rol', v_inv.rol);
end $$;

-- ---------------------------------------------------------------------------
-- Equipo (solo dueño): lista de miembros e invitaciones, cambio de rol, baja
-- ---------------------------------------------------------------------------
create function routero_private.equipo(p_empresa uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if routero_private.rol(p_empresa) is distinct from 'dueno' then raise exception 'sin permiso' using errcode = '42501'; end if;
  return jsonb_build_object(
    'miembros', coalesce((select jsonb_agg(jsonb_build_object('usuario_id', m.usuario_id, 'correo', u.email, 'rol', m.rol, 'activa', m.activa) order by u.email)
                          from public.membresias m join auth.users u on u.id = m.usuario_id where m.empresa_id = p_empresa), '[]'),
    'invitaciones', coalesce((select jsonb_agg(jsonb_build_object('correo', i.correo, 'rol', i.rol, 'vence', i.vence) order by i.vence)
                              from routero_private.invitaciones i where i.empresa_id = p_empresa and i.aceptada_en is null and i.vence > now()), '[]'));
end $$;

create function routero_private.cambiar_miembro(p_empresa uuid, p_usuario uuid, p_rol text, p_activa boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if routero_private.rol(p_empresa) is distinct from 'dueno' then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_rol is null or p_rol not in ('dueno','despacho','vendedor','chofer') or p_activa is null then raise exception 'datos invalidos' using errcode = '22023'; end if;
  update public.membresias set rol = p_rol, activa = p_activa where empresa_id = p_empresa and usuario_id = p_usuario;
  if not found then raise exception 'no es miembro' using errcode = '22023'; end if;   -- el trigger protege al último dueño
  return jsonb_build_object('estado', 'aplicada');
end $$;

-- ---------------------------------------------------------------------------
-- Marca de la empresa (la ven todos sus dispositivos)
-- ---------------------------------------------------------------------------
create function routero_private.guardar_marca(p_empresa uuid, p_marca jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if routero_private.rol(p_empresa) is distinct from 'dueno' then raise exception 'sin permiso' using errcode = '42501'; end if;
  if jsonb_typeof(p_marca) is distinct from 'object' or length(p_marca::text) > 300000
     or p_marca - array['nombre','nombreCorto','eslogan','logo','colorPrincipal','colorAcento','telefono','email','sitioWeb','ciudad','estado','logoEnRecibo'] <> '{}' then
    raise exception 'marca invalida' using errcode = '22023';
  end if;
  update public.empresas set marca = p_marca, nombre = coalesce(nullif(btrim(p_marca->>'nombre'),''), nombre) where id = p_empresa;
  return jsonb_build_object('estado', 'aplicada');
end $$;

-- ---------------------------------------------------------------------------
-- Envoltorios públicos (security invoker) y permisos: solo usuarios con sesión
-- ---------------------------------------------------------------------------
create function public.routero_crear_empresa(p_nombre text) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.crear_empresa(p_nombre) $$;
create function public.routero_invitar(p_empresa uuid, p_correo text, p_rol text) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.invitar(p_empresa,p_correo,p_rol) $$;
create function public.routero_aceptar_invitacion(p_codigo text) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.aceptar_invitacion(p_codigo) $$;
create function public.routero_equipo(p_empresa uuid) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.equipo(p_empresa) $$;
create function public.routero_cambiar_miembro(p_empresa uuid, p_usuario uuid, p_rol text, p_activa boolean) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.cambiar_miembro(p_empresa,p_usuario,p_rol,p_activa) $$;
create function public.routero_guardar_marca(p_empresa uuid, p_marca jsonb) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.guardar_marca(p_empresa,p_marca) $$;
-- Mis membresías activas con el nombre y la marca de cada empresa (RLS: solo veo lo mío)
create function public.routero_mis_membresias() returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('empresa_id', e.id, 'empresa', e.nombre, 'rol', m.rol, 'marca', e.marca) order by e.nombre), '[]'::jsonb)
  from public.membresias m join public.empresas e on e.id = m.empresa_id
  where m.usuario_id = (select auth.uid()) and m.activa
$$;

revoke all on function routero_private.crear_empresa(text), routero_private.invitar(uuid,text,text), routero_private.aceptar_invitacion(text),
  routero_private.equipo(uuid), routero_private.cambiar_miembro(uuid,uuid,text,boolean), routero_private.guardar_marca(uuid,jsonb) from public;
grant execute on function routero_private.crear_empresa(text), routero_private.invitar(uuid,text,text), routero_private.aceptar_invitacion(text),
  routero_private.equipo(uuid), routero_private.cambiar_miembro(uuid,uuid,text,boolean), routero_private.guardar_marca(uuid,jsonb) to authenticated;
revoke all on function public.routero_crear_empresa(text), public.routero_invitar(uuid,text,text), public.routero_aceptar_invitacion(text),
  public.routero_equipo(uuid), public.routero_cambiar_miembro(uuid,uuid,text,boolean), public.routero_guardar_marca(uuid,jsonb), public.routero_mis_membresias() from public, anon;
grant execute on function public.routero_crear_empresa(text), public.routero_invitar(uuid,text,text), public.routero_aceptar_invitacion(text),
  public.routero_equipo(uuid), public.routero_cambiar_miembro(uuid,uuid,text,boolean), public.routero_guardar_marca(uuid,jsonb), public.routero_mis_membresias() to authenticated;
commit;
