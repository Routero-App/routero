begin;
create schema routero_private;
revoke all on schema routero_private from public;
grant usage on schema routero_private to authenticated;

create table public.empresas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (btrim(nombre) <> '')
);
create table public.membresias (
  empresa_id uuid references public.empresas(id),
  usuario_id uuid references auth.users(id),
  rol text not null check (rol in ('dueno','despacho','vendedor','chofer')),
  activa boolean not null default true,
  primary key (empresa_id, usuario_id)
);
create index on public.membresias(usuario_id, empresa_id) where activa;
create table routero_private.invitaciones (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null default gen_random_uuid(),
  correo text not null,
  rol text not null check (rol in ('dueno','despacho','vendedor','chofer')),
  token_hash text not null unique,
  vence timestamptz not null,
  aceptada_en timestamptz,
  primary key (empresa_id, id)
);

create function routero_private.rol(p_empresa uuid)
returns text language sql stable security definer set search_path = '' as $$
  select m.rol from public.membresias m
  where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa
$$;
revoke all on function routero_private.rol(uuid) from public;
grant execute on function routero_private.rol(uuid) to authenticated;

alter table public.empresas enable row level security;
alter table public.membresias enable row level security;
revoke all on public.empresas, public.membresias from anon, authenticated;
grant select on public.empresas, public.membresias to authenticated;
create policy empresa_propia on public.empresas for select to authenticated
  using (routero_private.rol(id) is not null);
create policy miembros_visibles on public.membresias for select to authenticated
  using (routero_private.rol(empresa_id) = 'dueno'
         or (usuario_id = (select auth.uid()) and activa));

create table public.config (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  primary key (empresa_id, id),
  check (id = empresa_id)
);
alter table public.config enable row level security;
revoke all on public.config from anon, authenticated;
grant select on public.config to authenticated;
create policy lectura on public.config for select to authenticated
  using (routero_private.rol(empresa_id) = 'dueno');

create table public.clientes (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  primary key (empresa_id, id)
);
alter table public.clientes enable row level security;
revoke all on public.clientes from anon, authenticated;
grant select on public.clientes to authenticated;
create policy lectura on public.clientes for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho','vendedor'));

create table public.productos (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  primary key (empresa_id, id)
);
alter table public.productos enable row level security;
revoke all on public.productos from anon, authenticated;
grant select on public.productos to authenticated;
create policy lectura on public.productos for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho','vendedor'));

create table public.variantes (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  producto_id uuid not null,
  primary key (empresa_id, id),
  foreign key (empresa_id, producto_id) references public.productos(empresa_id, id)
);
alter table public.variantes enable row level security;
revoke all on public.variantes from anon, authenticated;
grant select on public.variantes to authenticated;
create policy lectura on public.variantes for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho','vendedor'));

create table public.camiones (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  primary key (empresa_id, id)
);
alter table public.camiones enable row level security;
revoke all on public.camiones from anon, authenticated;
grant select on public.camiones to authenticated;
create policy lectura on public.camiones for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho','vendedor'));

create table public.ventas (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  cliente_id uuid not null,
  primary key (empresa_id, id),
  foreign key (empresa_id, cliente_id) references public.clientes(empresa_id, id)
);
alter table public.ventas enable row level security;
revoke all on public.ventas from anon, authenticated;
grant select on public.ventas to authenticated;
create policy lectura on public.ventas for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho','vendedor'));

create table public.lineas_venta (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  venta_id uuid not null, variante_id uuid not null, cantidad integer not null check (cantidad > 0), precio_centavos bigint not null check (precio_centavos >= 0),
  primary key (empresa_id, id),
  foreign key (empresa_id, venta_id) references public.ventas(empresa_id, id), foreign key (empresa_id, variante_id) references public.variantes(empresa_id, id)
);
alter table public.lineas_venta enable row level security;
revoke all on public.lineas_venta from anon, authenticated;
grant select on public.lineas_venta to authenticated;
create policy lectura on public.lineas_venta for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho','vendedor'));

create table public.pagos (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  venta_id uuid not null, monto_centavos bigint not null check (monto_centavos > 0),
  primary key (empresa_id, id),
  foreign key (empresa_id, venta_id) references public.ventas(empresa_id, id)
);
alter table public.pagos enable row level security;
revoke all on public.pagos from anon, authenticated;
grant select on public.pagos to authenticated;
create policy lectura on public.pagos for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho','vendedor'));

create table public.movimientos (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  variante_id uuid not null, unidades integer not null check (unidades <> 0),
  primary key (empresa_id, id),
  foreign key (empresa_id, variante_id) references public.variantes(empresa_id, id)
);
alter table public.movimientos enable row level security;
revoke all on public.movimientos from anon, authenticated;
grant select on public.movimientos to authenticated;
create policy lectura on public.movimientos for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho','vendedor'));

create table public.rutas (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  camion_id uuid not null, chofer_id uuid not null, fecha date not null,
  primary key (empresa_id, id),
  foreign key (empresa_id, camion_id) references public.camiones(empresa_id, id), foreign key (empresa_id, chofer_id) references public.membresias(empresa_id, usuario_id)
);
alter table public.rutas enable row level security;
revoke all on public.rutas from anon, authenticated;
grant select on public.rutas to authenticated;
create policy lectura on public.rutas for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho') or (routero_private.rol(empresa_id) = 'chofer' and chofer_id = (select auth.uid())));

create table public.paradas (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null,
  version integer not null default 1 check (version > 0),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  ruta_id uuid not null, venta_id uuid not null, orden integer not null check (orden > 0), estado text not null default 'pendiente' check (estado in ('pendiente','entregada','incidencia')),
  primary key (empresa_id, id),
  foreign key (empresa_id, ruta_id) references public.rutas(empresa_id, id), foreign key (empresa_id, venta_id) references public.ventas(empresa_id, id), unique (empresa_id, ruta_id, orden)
);
alter table public.paradas enable row level security;
revoke all on public.paradas from anon, authenticated;
grant select on public.paradas to authenticated;
create policy lectura on public.paradas for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho') or (routero_private.rol(empresa_id) = 'chofer' and exists (select 1 from public.rutas r where r.empresa_id = paradas.empresa_id and r.id = paradas.ruta_id and r.chofer_id = (select auth.uid()))));

create table routero_private.costos (
  empresa_id uuid not null,
  variante_id uuid not null,
  costo_centavos bigint not null check (costo_centavos >= 0),
  primary key (empresa_id, variante_id),
  foreign key (empresa_id, variante_id) references public.variantes(empresa_id, id)
);
create table routero_private.integraciones_google (
  empresa_id uuid primary key references public.empresas(id),
  hoja_id text,
  carpeta_id text,
  referencia_secreto text
);
create table routero_private.google_outbox (
  empresa_id uuid not null,
  venta_id uuid not null,
  tipo text not null check (tipo in ('recibo','ultimo_pedido')),
  completada_en timestamptz,
  primary key (empresa_id, venta_id, tipo),
  foreign key (empresa_id, venta_id) references public.ventas(empresa_id, id)
);
create table routero_private.operaciones_aplicadas (
  empresa_id uuid not null references public.empresas(id),
  op_id uuid not null,
  usuario_id uuid not null references auth.users(id),
  solicitud jsonb not null,
  respuesta jsonb,
  aplicada_en timestamptz not null default now(),
  primary key (empresa_id, op_id)
);
create table public.routero_senal (
  empresa_id uuid primary key references public.empresas(id),
  revision bigint not null default 0
);
alter table public.routero_senal enable row level security;
revoke all on public.routero_senal from anon, authenticated;
grant select on public.routero_senal to authenticated;
create policy senal_propia on public.routero_senal for select to authenticated
  using (routero_private.rol(empresa_id) in ('dueno','despacho','vendedor'));

create function routero_private.aplicar(
  p_empresa uuid, p_op uuid, p_entidad text, p_id uuid, p_version integer, p_cambios jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid();
  v_rol text;
  v_solicitud jsonb := jsonb_build_array(p_entidad,p_id,p_version,p_cambios);
  v_anterior routero_private.operaciones_aplicadas%rowtype;
  v_resultado jsonb;
  v_version integer;
  v_revision bigint;
  v_estado text;
begin
  if p_empresa is null or p_op is null or p_id is null or p_entidad is null
     or p_version is null or p_version < 0 or jsonb_typeof(p_cambios) is distinct from 'object' then
    raise exception 'operacion invalida' using errcode = '22023';
  end if;
  select rol into v_rol from public.membresias
    where empresa_id = p_empresa and usuario_id = v_usuario and activa for share;
  if v_rol is null or not (
      (p_entidad = 'clientes' and v_rol in ('dueno','vendedor')) or
      (p_entidad in ('productos','config') and v_rol = 'dueno') or
      (p_entidad = 'paradas' and v_rol in ('dueno','despacho','chofer'))
    ) then raise exception 'sin permiso' using errcode = '42501'; end if;

  insert into routero_private.operaciones_aplicadas(empresa_id,op_id,usuario_id,solicitud)
    values (p_empresa,p_op,v_usuario,v_solicitud) on conflict do nothing;
  if not found then
    select * into v_anterior from routero_private.operaciones_aplicadas
      where empresa_id = p_empresa and op_id = p_op;
    if v_anterior.usuario_id <> v_usuario or v_anterior.solicitud is distinct from v_solicitud then
      raise exception 'id de operacion reutilizado' using errcode = '22023';
    end if;
    return v_anterior.respuesta;
  end if;

  if p_entidad = 'paradas' then
    v_estado := p_cambios->>'estado';
    if p_version = 0 or p_cambios - 'estado' <> '{}' or
       v_estado is null or v_estado not in ('pendiente','entregada','incidencia') or
       (v_rol = 'chofer' and v_estado = 'pendiente') then
      raise exception 'estado no permitido' using errcode = '22023';
    end if;
    update public.paradas p set estado = v_estado, version = p.version+1
      where p.empresa_id = p_empresa and p.id = p_id and p.version = p_version
        and exists (select 1 from public.rutas r where r.empresa_id = p_empresa
          and r.id = p.ruta_id and (v_rol <> 'chofer' or r.chofer_id = v_usuario))
      returning p.version into v_version;
  else
    if p_entidad='clientes' and p_cambios - array['nombre','direccion','telefono','activo'] <> '{}' or
       p_entidad='productos' and p_cambios - array['nombre','activo','foto_url'] <> '{}' or
       p_entidad='config' and (p_id <> p_empresa or p_cambios - array['zona_horaria','moneda'] <> '{}') then
      raise exception 'campos no permitidos' using errcode = '22023';
    end if;
    if p_version = 0 then
      execute format('insert into public.%I (empresa_id,id,datos) values ($1,$2,$3) on conflict do nothing returning version', p_entidad)
        into v_version using p_empresa,p_id,p_cambios;
    else
      execute format('update public.%I set datos=datos || $3, version=version+1 where empresa_id=$1 and id=$2 and version=$4 returning version', p_entidad)
        into v_version using p_empresa,p_id,p_cambios,p_version;
    end if;
  end if;

  if v_version is null then
    v_resultado := jsonb_build_object('estado','conflicto_o_inaccesible');
  else
    insert into public.routero_senal(empresa_id,revision) values (p_empresa,1)
      on conflict (empresa_id) do update set revision = public.routero_senal.revision+1
      returning revision into v_revision;
    v_resultado := jsonb_build_object('estado','aplicada','version',v_version,'revision',v_revision);
  end if;
  update routero_private.operaciones_aplicadas set respuesta = v_resultado
    where empresa_id = p_empresa and op_id = p_op;
  return v_resultado;
end $$;
revoke all on function routero_private.aplicar(uuid,uuid,text,uuid,integer,jsonb) from public;
grant execute on function routero_private.aplicar(uuid,uuid,text,uuid,integer,jsonb) to authenticated;

create function public.routero_aplicar(
  p_empresa uuid, p_op uuid, p_entidad text, p_id uuid, p_version integer, p_cambios jsonb
) returns jsonb language sql security invoker set search_path = '' as $$
  select routero_private.aplicar(p_empresa,p_op,p_entidad,p_id,p_version,p_cambios)
$$;
revoke all on function public.routero_aplicar(uuid,uuid,text,uuid,integer,jsonb) from public, anon;
grant execute on function public.routero_aplicar(uuid,uuid,text,uuid,integer,jsonb) to authenticated;

alter publication supabase_realtime add table public.routero_senal;
commit;
