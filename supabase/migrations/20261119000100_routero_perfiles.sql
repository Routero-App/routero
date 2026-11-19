-- Routero · Fase B: PERFILES editables por empresa con permisos que se cruzan, aplicados en el SERVIDOR,
-- y correcciones de la revisión del 19 nov (hallazgos 1 a 13).
-- Va después de 20261118000400_despacho_abonos.sql. No toca tablas ni funciones lp_* (piloto) y NUNCA se aplica al
-- Supabase del piloto. No edita migraciones anteriores: agrega tablas/columnas/políticas y redefine (create or replace)
-- funciones de v2, catálogo/chofer, despacho y login.
--
-- Qué cambia en una frase: antes decidía el rol fijo (dueno/despacho/vendedor/chofer); ahora decide el PERFIL de la
-- membresía (public.perfiles.permisos) y la columna membresias.rol queda solo como etiqueta de compatibilidad.
--
-- Orden de bloqueos de TODA escritura (hallazgo 8; reemplaza el de v2): fila de routero_senal (empresa) -> operación ->
-- fila de la venta/ruta -> contadores -> escrituras. Quien toma la señal primero (routero_private.bloquear_senal, que
-- llama reclamar_op y aplicar) nunca espera a otro que ya la tiene, así que venta_anular, abono_registrar y
-- ruta_guardar ya no pueden cruzarse en un interbloqueo.
begin;

-- ===========================================================================
-- 1. Catálogo de permisos (claves estables). El mismo catálogo vive en js/06-permisos.js (CATALOGO); una prueba de
--    Node compara ambas listas. Los marcadores CATALOGO-INICIO/FIN los lee esa prueba.
-- ===========================================================================
create table routero_private.permisos_catalogo (
  clave text primary key,
  etiqueta text not null,
  grupo text not null,
  orden integer not null unique
);
-- CATALOGO-INICIO
insert into routero_private.permisos_catalogo(clave, etiqueta, grupo, orden) values
  ('ver:inicio', 'Ver Inicio', 'Pantallas', 1),
  ('ver:pos', 'Ver Punto de venta', 'Pantallas', 2),
  ('ver:ventas', 'Ver Ventas', 'Pantallas', 3),
  ('ver:clientes', 'Ver Clientes', 'Pantallas', 4),
  ('ver:catalogo', 'Ver Catálogo', 'Pantallas', 5),
  ('ver:inventario', 'Ver Inventario', 'Pantallas', 6),
  ('ver:entregas', 'Ver Entregas', 'Pantallas', 7),
  ('ver:pagos', 'Ver Cobros', 'Pantallas', 8),
  ('ver:config', 'Ver Configuración', 'Pantallas', 9),
  ('ver:pedidos-hoja', 'Ver Hoja de pedidos', 'Pantallas', 10),
  ('clientes:editar', 'Crear y editar clientes (e importarlos)', 'Clientes', 11),
  ('catalogo:editar', 'Editar productos, presentaciones y precios', 'Catálogo', 12),
  ('costos:ver', 'Ver y editar costos', 'Catálogo', 13),
  ('venta:crear', 'Crear ventas', 'Ventas', 14),
  ('venta:cambiar_precio', 'Cambiar el precio o dar descuento al vender', 'Ventas', 15),
  ('venta:anular', 'Anular ventas', 'Ventas', 16),
  ('cobro:registrar', 'Registrar cobros (según el alcance de ventas)', 'Cobros', 17),
  ('ruta:editar', 'Armar y editar rutas de cualquier chofer', 'Entregas', 18),
  ('ruta:ver_propias', 'Chofer: ver y cobrar solo lo de sus rutas', 'Entregas', 19),
  ('inventario:registrar', 'Registrar entradas, ajustes y devoluciones', 'Inventario', 20),
  ('camiones:editar', 'Crear y editar camiones', 'Entregas', 21),
  ('config:empresa', 'Configurar empresa y recibo', 'Configuración', 22),
  ('config:impresora', 'Configurar impresora', 'Configuración', 23),
  ('config:numeracion', 'Configurar numeración', 'Configuración', 24),
  ('config:impuestos', 'Configurar impuestos', 'Configuración', 25),
  ('config:inventario', 'Configurar inventario', 'Configuración', 26),
  ('config:vendedores', 'Configurar vendedores', 'Configuración', 27),
  ('config:zonas', 'Configurar zonas y días', 'Configuración', 28),
  ('config:camiones', 'Configurar camiones', 'Configuración', 29),
  ('config:precio', 'Configurar precio y mínimo', 'Configuración', 30),
  ('config:acerca', 'Ver Acerca de', 'Configuración', 31),
  ('config:importar', 'Importar datos', 'Configuración', 32),
  ('config:respaldo', 'Respaldo de datos', 'Configuración', 33),
  ('config:demo', 'Datos de demostración', 'Configuración', 34),
  ('config:borrar', 'Borrar todo', 'Configuración', 35),
  ('equipo:gestionar', 'Gestionar el equipo (invitar, dar de baja, asignar perfil)', 'Equipo', 36),
  ('perfiles:editar', 'Crear y editar perfiles y sus permisos', 'Equipo', 37);
-- CATALOGO-FIN
revoke all on routero_private.permisos_catalogo from public, anon, authenticated;

-- Perfiles de ejemplo (iguales a la tabla que tenía js/06-permisos.js, con las decisiones del 19 nov):
--   Despacho NO tiene config:numeracion (decisión más segura al alinear cliente y servidor: los contadores de ticket y recibo
--   son numeración legal y el servidor siempre los dejó solo para el dueño; la tabla vieja del cliente se lo mostraba al despacho
--   y el servidor lo rechazaba). Sí conserva config:impuestos: no tiene efecto en el servidor salvo el tope de cargos.
--   Dueño: todo (menos ruta:ver_propias, que es una RESTRICCIÓN de chofer —ver solo lo suyo—, no un poder: con ella el dueño
--   aparecería en la lista de choferes). Despacho: vende, cobra cualquier venta, crea/edita clientes, edita rutas; NO edita catálogo, NO anula, NO ve costos.
--   Vendedor: vende, SÍ cambia precio, ve solo sus ventas del día. Chofer: ve y cobra solo lo de sus rutas.
create function routero_private.plantilla(p_clave text) returns jsonb
language sql stable set search_path = '' as $$
  select case p_clave
    -- PLANTILLA dueno
    when 'dueno' then jsonb_build_object('nombre', 'Dueño', 'color', '#1f6f5c', 'alcance_ventas', 'todas', 'pantalla_inicial', 'inicio',
      'permisos', (select to_jsonb(array_agg(c.clave order by c.orden)) from routero_private.permisos_catalogo c where c.clave <> 'ruta:ver_propias'))
    -- PLANTILLA despacho
    when 'despacho' then jsonb_build_object('nombre', 'Despacho', 'color', '#2b5f9e', 'alcance_ventas', 'todas', 'pantalla_inicial', 'inicio',
      'permisos', to_jsonb(array['ver:inicio','ver:pos','ver:ventas','ver:clientes','ver:catalogo','ver:inventario','ver:entregas','ver:pagos','ver:config','ver:pedidos-hoja','clientes:editar','venta:crear','cobro:registrar','ruta:editar','inventario:registrar','camiones:editar','config:empresa','config:impresora','config:impuestos','config:inventario','config:vendedores','config:zonas','config:camiones','config:precio','config:acerca','config:importar']::text[]))
    -- PLANTILLA vendedor
    when 'vendedor' then jsonb_build_object('nombre', 'Vendedor', 'color', '#b5651d', 'alcance_ventas', 'propias_dia', 'pantalla_inicial', 'inicio',
      'permisos', to_jsonb(array['ver:inicio','ver:pos','ver:ventas','ver:clientes','ver:catalogo','clientes:editar','venta:crear','venta:cambiar_precio','cobro:registrar']::text[]))
    -- PLANTILLA chofer
    when 'chofer' then jsonb_build_object('nombre', 'Chofer', 'color', '#6b4c9a', 'alcance_ventas', 'propias_dia', 'pantalla_inicial', 'entregas/chofer',
      'permisos', to_jsonb(array['ver:entregas','ver:pagos','ruta:ver_propias','cobro:registrar']::text[]))
  end
$$;
revoke all on function routero_private.plantilla(text) from public;

-- ===========================================================================
-- 2. Perfiles por empresa, membresías con perfil, invitaciones con perfil
-- ===========================================================================
create table public.perfiles (
  empresa_id uuid not null references public.empresas(id),
  id uuid not null default gen_random_uuid(),
  version integer not null default 1 check (version > 0),
  nombre text not null check (length(btrim(nombre)) between 1 and 40),
  color text not null default '#4b5563' check (color ~ '^#[0-9a-fA-F]{6}$'),
  permisos text[] not null default '{}',
  alcance_ventas text not null default 'propias_dia' check (alcance_ventas in ('propias_dia','propias','todas')),
  pantalla_inicial text not null default 'inicio' check (length(pantalla_inicial) between 1 and 40),
  plantilla text check (plantilla in ('dueno','despacho','vendedor','chofer')),
  revision bigint not null default 0,
  primary key (empresa_id, id)
);
create unique index perfiles_nombre_unico on public.perfiles (empresa_id, lower(btrim(nombre)));
create unique index perfiles_plantilla_unica on public.perfiles (empresa_id, plantilla) where plantilla is not null;
create index on public.perfiles (empresa_id, revision);
alter table public.perfiles enable row level security;
revoke all on public.perfiles from anon, authenticated;
grant select on public.perfiles to authenticated;

alter table public.empresas add column creador_id uuid references auth.users(id) on delete set null;

alter table public.membresias add column perfil_id uuid;
alter table public.membresias alter column rol drop not null;       -- un perfil propio no tiene rol de plantilla
alter table public.membresias add foreign key (empresa_id, perfil_id) references public.perfiles(empresa_id, id);
create index on public.membresias (empresa_id, perfil_id);

alter table routero_private.invitaciones add column perfil_id uuid;
alter table routero_private.invitaciones alter column rol drop not null;
alter table routero_private.invitaciones add foreign key (empresa_id, perfil_id) references public.perfiles(empresa_id, id) on delete set null (perfil_id);

-- Crea (si faltan) los 4 perfiles de ejemplo de una empresa
create function routero_private.crear_plantillas(p_empresa uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; t jsonb;
begin
  foreach k in array array['dueno','despacho','vendedor','chofer'] loop
    t := routero_private.plantilla(k);
    insert into public.perfiles(empresa_id, nombre, color, permisos, alcance_ventas, pantalla_inicial, plantilla)
      values (p_empresa, t ->> 'nombre', t ->> 'color', array(select jsonb_array_elements_text(t -> 'permisos')),
              t ->> 'alcance_ventas', t ->> 'pantalla_inicial', k)
      on conflict do nothing;
  end loop;
end $$;
revoke all on function routero_private.crear_plantillas(uuid) from public;

-- Empresas que ya existen: reciben sus 4 perfiles y cada membresía el perfil que corresponde a su rol actual
select routero_private.crear_plantillas(e.id) from public.empresas e;
update public.membresias m set perfil_id = p.id
  from public.perfiles p where p.empresa_id = m.empresa_id and p.plantilla = m.rol and m.perfil_id is null;
update routero_private.invitaciones i set perfil_id = p.id
  from public.perfiles p where p.empresa_id = i.empresa_id and p.plantilla = i.rol and i.perfil_id is null;
alter table public.membresias alter column perfil_id set not null;
-- dueño legal: solo si la empresa tiene exactamente un dueño activo (si hay varios no se adivina; queda sin dueño legal)
update public.empresas e set creador_id = (select m.usuario_id from public.membresias m where m.empresa_id = e.id and m.rol = 'dueno' and m.activa)
  where (select count(*) from public.membresias m where m.empresa_id = e.id and m.rol = 'dueno' and m.activa) = 1;

-- Toda empresa nueva nace con sus 4 perfiles; toda membresía sin perfil recibe el de su rol (compatibilidad con v1/v2)
create function routero_private.empresa_nueva() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform routero_private.crear_plantillas(new.id); return null; end $$;
create trigger perfiles_de_ejemplo after insert on public.empresas for each row execute function routero_private.empresa_nueva();

create function routero_private.membresia_perfil_por_defecto() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.perfil_id is null then
    select p.id into new.perfil_id from public.perfiles p where p.empresa_id = new.empresa_id and p.plantilla = coalesce(new.rol, 'vendedor');
  end if;
  if new.perfil_id is null then raise exception 'perfil invalido' using errcode = '22023'; end if;
  if new.rol is null then
    select p.plantilla into new.rol from public.perfiles p where p.empresa_id = new.empresa_id and p.id = new.perfil_id;
  end if;
  return new;
end $$;
create trigger perfil_por_defecto before insert on public.membresias for each row execute function routero_private.membresia_perfil_por_defecto();
revoke all on function routero_private.empresa_nueva(), routero_private.membresia_perfil_por_defecto() from public;

-- Cada alta o cambio de perfil recibe revisión (igual que las demás tablas): los equipos se enteran por la señal.
create trigger marcar_revision before insert or update on public.perfiles for each row execute function routero_private.marcar_revision();
create function routero_private.membresia_avisa() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then perform routero_private.siguiente_revision(old.empresa_id); return null; end if;
  if tg_op = 'INSERT' or new.perfil_id is distinct from old.perfil_id or new.activa is distinct from old.activa then
    perform routero_private.siguiente_revision(new.empresa_id);
  end if;
  return null;
end $$;
create trigger avisa_cambio after insert or update or delete on public.membresias for each row execute function routero_private.membresia_avisa();
revoke all on function routero_private.membresia_avisa() from public;

-- ===========================================================================
-- 3. Ayudas de permisos (security definer, search_path vacío; solo authenticated puede ejecutarlas)
-- ===========================================================================
create function routero_private.permisos_de(p_empresa uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select p.permisos from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
  where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa
$$;
-- ¿La persona de la sesión tiene este permiso en esta empresa?
create function routero_private.puede(p_empresa uuid, p_permiso text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_permiso = any (routero_private.permisos_de(p_empresa)), false)
$$;
create function routero_private.puede_alguno(p_empresa uuid, p_permisos text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(routero_private.permisos_de(p_empresa) && p_permisos, false)
$$;
create function routero_private.es_miembro(p_empresa uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membresias m where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa)
$$;
-- rol() queda por compatibilidad (etiqueta de la plantilla); ya NO decide nada
create or replace function routero_private.rol(p_empresa uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(m.rol, 'personalizado') from public.membresias m
  where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa
$$;

-- Zona horaria de la empresa (config.zona_horaria; por defecto America/New_York) y "hoy" en esa zona
create function routero_private.zona_empresa(p_empresa uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.datos ->> 'zona_horaria' from public.config c
                   where c.empresa_id = p_empresa and c.id = p_empresa
                     and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = c.datos ->> 'zona_horaria')),
                  'America/New_York')
$$;
create function routero_private.hoy_empresa(p_empresa uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone routero_private.zona_empresa(p_empresa))::date
$$;

-- ¿Esta venta entra en el alcance de la persona? propias_dia = creada_por = yo y hoy (zona de la empresa);
-- propias = creada_por = yo; todas = la empresa. SIEMPRE por usuario (creada_por), nunca por nombre ni por equipo.
create function routero_private.ve_venta(p_empresa uuid, p_creada_por uuid, p_creada_en timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.permisos && array['ver:ventas','ver:pagos','venta:crear','cobro:registrar','ver:clientes']
       and (p.alcance_ventas = 'todas'
            or (p_creada_por is not null and p_creada_por = (select auth.uid())
                and (p.alcance_ventas = 'propias'
                     or (p_creada_en at time zone routero_private.zona_empresa(p_empresa))::date = routero_private.hoy_empresa(p_empresa))))
    from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa), false)
$$;
create function routero_private.ve_venta_id(p_empresa uuid, p_venta uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ventas v where v.empresa_id = p_empresa and v.id = p_venta
                 and routero_private.ve_venta(v.empresa_id, v.creada_por, v.creada_en))
$$;
-- ¿Puede tocar (cobrar, anular) esta venta? Por alcance, o como chofer porque está en una parada de SU ruta
create function routero_private.alcanza_venta(p_empresa uuid, p_venta uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select routero_private.ve_venta_id(p_empresa, p_venta)
      or (routero_private.puede(p_empresa, 'ruta:ver_propias') and routero_private.chofer_ve_venta(p_empresa, p_venta))
$$;

-- Exige membresía activa con el permiso (o con alguno de la lista) y devuelve el perfil. "for share": una baja concurrente no se cuela.
create function routero_private.exigir_permiso(p_empresa uuid, p_permiso text) returns public.perfiles
language plpgsql security definer set search_path = '' as $$
declare v_perfil public.perfiles%rowtype;
begin
  if p_empresa is null then raise exception 'operacion invalida' using errcode = '22023'; end if;
  select p.* into v_perfil from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = auth.uid() and m.activa for share of m;
  if not found or not (p_permiso = any (v_perfil.permisos)) then raise exception 'sin permiso' using errcode = '42501'; end if;
  return v_perfil;
end $$;
create function routero_private.exigir_alguno(p_empresa uuid, p_permisos text[]) returns public.perfiles
language plpgsql security definer set search_path = '' as $$
declare v_perfil public.perfiles%rowtype;
begin
  if p_empresa is null then raise exception 'operacion invalida' using errcode = '22023'; end if;
  select p.* into v_perfil from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = auth.uid() and m.activa for share of m;
  if not found or not (v_perfil.permisos && p_permisos) then raise exception 'sin permiso' using errcode = '42501'; end if;
  return v_perfil;
end $$;
-- Primer paso de toda escritura (orden único de bloqueos). La fila de routero_senal se crea si falta y se bloquea.
create function routero_private.bloquear_senal(p_empresa uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.routero_senal(empresa_id, revision) values (p_empresa, 0) on conflict do nothing;
  perform 1 from public.routero_senal s where s.empresa_id = p_empresa for update;
end $$;
-- ¿Es un chofer activo de la empresa? (perfil con ruta:ver_propias)
create function routero_private.es_chofer(p_empresa uuid, p_usuario uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
                 where m.empresa_id = p_empresa and m.usuario_id = p_usuario and m.activa and 'ruta:ver_propias' = any (p.permisos))
$$;
revoke all on function routero_private.permisos_de(uuid), routero_private.puede(uuid,text), routero_private.puede_alguno(uuid,text[]),
  routero_private.es_miembro(uuid), routero_private.zona_empresa(uuid), routero_private.hoy_empresa(uuid),
  routero_private.ve_venta(uuid,uuid,timestamptz), routero_private.ve_venta_id(uuid,uuid), routero_private.alcanza_venta(uuid,uuid),
  routero_private.exigir_permiso(uuid,text), routero_private.exigir_alguno(uuid,text[]), routero_private.bloquear_senal(uuid),
  routero_private.es_chofer(uuid,uuid) from public, anon;
-- Las políticas RLS se evalúan con los privilegios de quien consulta: authenticated necesita ejecutar estas (nadie más)
grant execute on function routero_private.permisos_de(uuid), routero_private.puede(uuid,text), routero_private.puede_alguno(uuid,text[]),
  routero_private.es_miembro(uuid), routero_private.zona_empresa(uuid), routero_private.hoy_empresa(uuid),
  routero_private.ve_venta(uuid,uuid,timestamptz), routero_private.ve_venta_id(uuid,uuid), routero_private.alcanza_venta(uuid,uuid),
  routero_private.es_chofer(uuid,uuid) to authenticated;

-- ===========================================================================
-- 4. Reglas de gestión: siempre queda al menos un miembro activo con equipo:gestionar y otro con perfiles:editar, y el
--    creador de la empresa (dueño legal) nunca pierde ninguno de los dos. Reemplaza al disparador "último dueño".
-- ===========================================================================
drop trigger ultimo_dueno on public.membresias;
drop function routero_private.proteger_ultimo_dueno();

create function routero_private.tiene_gestion(p_empresa uuid, p_permiso text, p_excepto uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
                 where m.empresa_id = p_empresa and m.activa and p_permiso = any (p.permisos)
                   and (p_excepto is null or m.usuario_id <> p_excepto))
$$;
create function routero_private.proteger_gestion_membresia() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_perm text; v_antes boolean; v_ahora boolean; v_creador uuid;
begin
  if tg_op = 'INSERT' then return null; end if;
  select e.creador_id into v_creador from public.empresas e where e.id = old.empresa_id;
  foreach v_perm in array array['equipo:gestionar','perfiles:editar'] loop
    v_antes := old.activa and exists (select 1 from public.perfiles p where p.empresa_id = old.empresa_id and p.id = old.perfil_id and v_perm = any (p.permisos));
    v_ahora := tg_op = 'UPDATE' and new.empresa_id = old.empresa_id and new.usuario_id = old.usuario_id and new.activa
               and exists (select 1 from public.perfiles p where p.empresa_id = new.empresa_id and p.id = new.perfil_id and v_perm = any (p.permisos));
    if v_antes and not v_ahora then
      if v_creador is not null and v_creador = old.usuario_id then
        raise exception 'el creador de la empresa conserva % siempre', v_perm using errcode = '23514';
      end if;
      if not routero_private.tiene_gestion(old.empresa_id, v_perm, old.usuario_id) then
        raise exception 'debe quedar al menos un miembro activo con %', v_perm using errcode = '23514';
      end if;
    end if;
  end loop;
  return null;
end $$;
create trigger proteger_gestion after update or delete on public.membresias for each row execute function routero_private.proteger_gestion_membresia();

create function routero_private.proteger_gestion_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_perm text; v_creador uuid;
begin
  select e.creador_id into v_creador from public.empresas e where e.id = old.empresa_id;
  foreach v_perm in array array['equipo:gestionar','perfiles:editar'] loop
    if v_perm = any (old.permisos) and not (tg_op = 'UPDATE' and v_perm = any (new.permisos)) then
      if v_creador is not null and exists (select 1 from public.membresias m where m.empresa_id = old.empresa_id and m.usuario_id = v_creador
                                           and m.activa and m.perfil_id = old.id) then
        raise exception 'el creador de la empresa conserva % siempre', v_perm using errcode = '23514';
      end if;
      if not routero_private.tiene_gestion(old.empresa_id, v_perm, null) and exists (select 1 from public.membresias m where m.empresa_id = old.empresa_id and m.perfil_id = old.id and m.activa) then
        raise exception 'debe quedar al menos un miembro activo con %', v_perm using errcode = '23514';
      end if;
    end if;
  end loop;
  return null;
end $$;
create trigger proteger_gestion after update or delete on public.perfiles for each row execute function routero_private.proteger_gestion_perfil();
revoke all on function routero_private.tiene_gestion(uuid,text,uuid), routero_private.proteger_gestion_membresia(), routero_private.proteger_gestion_perfil() from public;

-- ===========================================================================
-- 5. Lectura (RLS) por permiso en lugar de rol
-- ===========================================================================
drop policy empresa_propia on public.empresas;
create policy empresa_propia on public.empresas for select to authenticated using (routero_private.es_miembro(id));
drop policy miembros_visibles on public.membresias;
create policy miembros_visibles on public.membresias for select to authenticated
  using (routero_private.puede_alguno(empresa_id, array['equipo:gestionar','perfiles:editar']) or (usuario_id = (select auth.uid()) and activa));
create policy lectura on public.perfiles for select to authenticated
  using (routero_private.puede_alguno(empresa_id, array['equipo:gestionar','perfiles:editar'])
         or exists (select 1 from public.membresias m where m.empresa_id = perfiles.empresa_id and m.perfil_id = perfiles.id
                    and m.usuario_id = (select auth.uid()) and m.activa));

drop policy lectura on public.config;
create policy lectura on public.config for select to authenticated using (routero_private.puede(empresa_id, 'ver:config'));

drop policy lectura on public.clientes;  drop policy lectura_chofer on public.clientes;
create policy lectura on public.clientes for select to authenticated
  using (routero_private.puede_alguno(empresa_id, array['ver:clientes','clientes:editar','venta:crear','ver:ventas'])
         or (routero_private.puede(empresa_id, 'ruta:ver_propias') and routero_private.chofer_ve_cliente(empresa_id, id)));

drop policy lectura on public.productos;
create policy lectura on public.productos for select to authenticated
  using (routero_private.puede_alguno(empresa_id, array['ver:catalogo','catalogo:editar','venta:crear','ver:inventario','inventario:registrar']));
drop policy lectura on public.variantes;
create policy lectura on public.variantes for select to authenticated
  using (routero_private.puede_alguno(empresa_id, array['ver:catalogo','catalogo:editar','venta:crear','ver:inventario','inventario:registrar']));
drop policy lectura on public.camiones;
create policy lectura on public.camiones for select to authenticated
  using (routero_private.puede_alguno(empresa_id, array['ruta:editar','camiones:editar','config:camiones','venta:crear','ver:inventario']));

-- ventas, líneas y cobros: alcance del perfil (hallazgo 3) o, para el chofer, lo de sus rutas
drop policy lectura on public.ventas;  drop policy lectura_chofer on public.ventas;
create policy lectura on public.ventas for select to authenticated
  using (routero_private.ve_venta(empresa_id, creada_por, creada_en)
         or (routero_private.puede(empresa_id, 'ruta:ver_propias') and routero_private.chofer_ve_venta(empresa_id, id)));
drop policy lectura on public.lineas_venta;  drop policy lectura_chofer on public.lineas_venta;
create policy lectura on public.lineas_venta for select to authenticated
  using (routero_private.alcanza_venta(empresa_id, venta_id));
drop policy lectura on public.pagos;  drop policy lectura_chofer on public.pagos;
create policy lectura on public.pagos for select to authenticated
  using (routero_private.alcanza_venta(empresa_id, venta_id));

drop policy lectura on public.movimientos;
create policy lectura on public.movimientos for select to authenticated
  using (routero_private.puede_alguno(empresa_id, array['ver:inventario','inventario:registrar','venta:crear']));

-- rutas y paradas: todas (ruta:editar, o ver:entregas sin ser chofer) o solo las propias (ruta:ver_propias)
create function routero_private.ve_ruta(p_empresa uuid, p_chofer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.permisos && array['ruta:editar']
        or ('ver:entregas' = any (p.permisos) and not ('ruta:ver_propias' = any (p.permisos)))
        or ('ruta:ver_propias' = any (p.permisos) and p_chofer = (select auth.uid()))
    from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa), false)
$$;
revoke all on function routero_private.ve_ruta(uuid,uuid) from public, anon;
grant execute on function routero_private.ve_ruta(uuid,uuid) to authenticated;
drop policy lectura on public.rutas;
create policy lectura on public.rutas for select to authenticated using (routero_private.ve_ruta(empresa_id, chofer_id));
drop policy lectura on public.paradas;
create policy lectura on public.paradas for select to authenticated
  using (exists (select 1 from public.rutas r where r.empresa_id = paradas.empresa_id and r.id = paradas.ruta_id
                 and routero_private.ve_ruta(r.empresa_id, r.chofer_id)));

drop policy senal_propia on public.routero_senal;
create policy senal_propia on public.routero_senal for select to authenticated using (routero_private.es_miembro(empresa_id));
create or replace function routero_private.abono_registrar(p_empresa uuid, p_op uuid, p_abono jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_prev jsonb;
  v_id uuid; v_venta_id uuid; v_monto bigint; v_datos jsonb;
  v_venta public.ventas%rowtype; v_pagado bigint; v_recibo bigint; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_permiso(p_empresa, 'cobro:registrar');
  if jsonb_typeof(p_abono) is distinct from 'object' or p_abono - array['id','venta_id','monto_centavos','datos'] <> '{}' then
    raise exception 'abono invalido' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('abono', p_abono));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_abono, 'id');
  v_venta_id := routero_private.v_uuid(p_abono, 'venta_id');
  v_monto := routero_private.v_entero(p_abono, 'monto_centavos', 1, 10000000000000);
  v_datos := routero_private.v_datos(p_abono, 'datos');

  select * into v_venta from public.ventas where empresa_id = p_empresa and id = v_venta_id for update;
  if not found then raise exception 'venta no encontrada' using errcode = '22023'; end if;
  -- alcance de ventas del perfil (o, para el chofer, una parada de su ruta): hallazgo 3 y 4
  if not routero_private.alcanza_venta(p_empresa, v_venta_id) then
    raise exception 'sin permiso' using errcode = '42501';
  end if;
  if v_venta.estado <> 'activa' then raise exception 'venta anulada' using errcode = '22023'; end if;

  -- el saldo se recalcula bajo el bloqueo de la venta, no se confía en lo que diga el cliente
  select coalesce(sum(monto_centavos), 0) into v_pagado from public.pagos
    where empresa_id = p_empresa and venta_id = v_venta_id and estado = 'vigente';
  if v_monto > v_venta.total_centavos - v_pagado then
    raise exception 'abono excede el saldo' using errcode = '22023';
  end if;

  v_recibo := routero_private.siguiente_numero(p_empresa, 'recibo');
  begin
    insert into public.pagos(empresa_id, id, datos, venta_id, monto_centavos, recibo, usuario_id)
      values (p_empresa, v_id, v_datos, v_venta_id, v_monto, v_recibo, v_usuario);
  exception when unique_violation then
    raise exception 'id de pago ya existe' using errcode = '22023';
  end;
  update public.ventas set pagado_centavos = v_pagado + v_monto, version = version + 1
    where empresa_id = p_empresa and id = v_venta_id;

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'pago_id', v_id, 'venta_id', v_venta_id, 'version', v_venta.version + 1,
    'revision', v_revision, 'recibo', v_recibo, 'recibo_texto', 'REC-' || lpad(v_recibo::text, 5, '0'),
    'pagado_centavos', v_pagado + v_monto, 'saldo_centavos', v_venta.total_centavos - v_pagado - v_monto);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

create or replace function routero_private.venta_anular(p_empresa uuid, p_op uuid, p_venta uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_prev jsonb; v_motivo text := btrim(coalesce(p_motivo, ''));
  v_venta public.ventas%rowtype; v_pagos integer; v_movs integer; v_paradas integer; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_permiso(p_empresa, 'venta:anular');
  if p_venta is null or length(v_motivo) not between 5 and 500 then
    raise exception 'motivo invalido' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('venta_anular', p_venta, v_motivo));
  if v_prev is not null then return v_prev; end if;

  select * into v_venta from public.ventas where empresa_id = p_empresa and id = p_venta for update;
  if not found then raise exception 'venta no encontrada' using errcode = '22023'; end if;
  if not routero_private.ve_venta_id(p_empresa, p_venta) then raise exception 'sin permiso' using errcode = '42501'; end if;
  if v_venta.estado = 'anulada' then raise exception 'venta ya anulada' using errcode = '22023'; end if;

  update public.pagos set estado = 'anulado', anulado_en = now(), anulado_por = v_usuario
    where empresa_id = p_empresa and venta_id = p_venta and estado = 'vigente';
  get diagnostics v_pagos = row_count;

  insert into public.movimientos(empresa_id, id, variante_id, unidades, tipo, venta_id, revierte_id, usuario_id, datos)
    select m.empresa_id, gen_random_uuid(), m.variante_id, -m.unidades, 'anulacion', m.venta_id, m.id, v_usuario,
           jsonb_build_object('ticket', v_venta.ticket)
    from public.movimientos m
    where m.empresa_id = p_empresa and m.venta_id = p_venta and m.tipo = 'venta'
      and not exists (select 1 from public.movimientos r where r.empresa_id = m.empresa_id and r.revierte_id = m.id);
  get diagnostics v_movs = row_count;

  update public.paradas set estado = 'incidencia', version = version + 1, datos = datos || '{"motivo":"venta anulada"}'
    where empresa_id = p_empresa and venta_id = p_venta and estado = 'pendiente';
  get diagnostics v_paradas = row_count;

  update public.ventas set estado = 'anulada', anulada_en = now(), anulada_por = v_usuario, motivo_anulacion = v_motivo,
         pagado_centavos = 0, version = version + 1
    where empresa_id = p_empresa and id = p_venta;

  insert into routero_private.auditoria(empresa_id, usuario_id, accion, entidad, entidad_id, motivo, detalle)
    values (p_empresa, v_usuario, 'venta.anular', 'ventas', p_venta, v_motivo,
            jsonb_build_object('ticket', v_venta.ticket, 'total_centavos', v_venta.total_centavos,
              'pagos_anulados', v_pagos, 'movimientos_revertidos', v_movs, 'paradas_en_incidencia', v_paradas));

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'venta_id', p_venta, 'version', v_venta.version + 1, 'revision', v_revision,
    'pagos_anulados', v_pagos, 'movimientos_revertidos', v_movs);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

create or replace function routero_private.ruta_guardar(p_empresa uuid, p_op uuid, p_version integer, p_ruta jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb; v_id uuid; v_camion uuid; v_chofer uuid; v_fecha date; v_paradas jsonb; v_p jsonb; v_i integer;
  v_pid uuid; v_vid uuid; v_ids uuid[] := '{}'; v_ventas uuid[] := '{}';
  v_ruta public.rutas%rowtype; v_par public.paradas%rowtype; v_version integer; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_permiso(p_empresa, 'ruta:editar');
  if p_version is null or p_version < 0 or jsonb_typeof(p_ruta) is distinct from 'object'
     or p_ruta - array['id','camion_id','chofer_id','fecha','paradas'] <> '{}' then
    raise exception 'ruta invalida' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('ruta', p_version, p_ruta));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_ruta, 'id');
  v_camion := routero_private.v_uuid(p_ruta, 'camion_id');
  v_chofer := routero_private.v_uuid(p_ruta, 'chofer_id');
  if jsonb_typeof(p_ruta -> 'fecha') is distinct from 'string' or (p_ruta ->> 'fecha') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'fecha invalida' using errcode = '22023';
  end if;
  begin v_fecha := (p_ruta ->> 'fecha')::date;
  exception when others then raise exception 'fecha invalida' using errcode = '22023'; end;
  v_paradas := p_ruta -> 'paradas';
  if jsonb_typeof(v_paradas) is distinct from 'array' or jsonb_array_length(v_paradas) > 200 then
    raise exception 'paradas invalidas' using errcode = '22023';
  end if;
  if not exists (select 1 from public.camiones c where c.empresa_id = p_empresa and c.id = v_camion) then
    raise exception 'camion invalido' using errcode = '22023';
  end if;
  if not routero_private.es_chofer(p_empresa, v_chofer) then
    raise exception 'chofer invalido' using errcode = '22023';
  end if;
  for v_p in select * from jsonb_array_elements(v_paradas) loop
    if jsonb_typeof(v_p) <> 'object' or v_p - array['id','venta_id'] <> '{}' then
      raise exception 'parada invalida' using errcode = '22023';
    end if;
    v_pid := routero_private.v_uuid(v_p, 'id'); v_vid := routero_private.v_uuid(v_p, 'venta_id');
    if v_pid = any (v_ids) or v_vid = any (v_ventas) then raise exception 'parada repetida' using errcode = '22023'; end if;
    v_ids := v_ids || v_pid; v_ventas := v_ventas || v_vid;
  end loop;

  if p_version = 0 then
    insert into public.rutas(empresa_id, id, camion_id, chofer_id, fecha) values (p_empresa, v_id, v_camion, v_chofer, v_fecha)
      on conflict do nothing returning * into v_ruta;
  else
    select * into v_ruta from public.rutas where empresa_id = p_empresa and id = v_id and version = p_version for update;
  end if;
  if v_ruta.id is null then
    return routero_private.guardar_respuesta(p_empresa, p_op, jsonb_build_object('estado', 'conflicto'));
  end if;

  -- 1) quitar paradas que ya no están (solo pendientes) y dejar lápida
  for v_par in select * from public.paradas where empresa_id = p_empresa and ruta_id = v_id and not (id = any (v_ids)) for update loop
    -- hallazgo 1: una parada en incidencia (no entregado, venta anulada, reprogramada) o de una venta anulada también se puede quitar
    if v_par.estado not in ('pendiente','incidencia') and not exists (select 1 from public.ventas x
         where x.empresa_id = p_empresa and x.id = v_par.venta_id and x.estado = 'anulada') then
      raise exception 'parada ya atendida' using errcode = '22023';
    end if;
    delete from public.paradas where empresa_id = p_empresa and id = v_par.id;
    insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id)
      values (p_empresa, routero_private.siguiente_revision(p_empresa), 'paradas', v_par.id, v_ruta.chofer_id);
  end loop;
  -- 2) las que cambian de posición salen de su lugar (el orden es único por ruta)
  for v_i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    select * into v_par from public.paradas where empresa_id = p_empresa and id = v_ids[v_i] for update;
    if found then
      if v_par.ruta_id <> v_id then raise exception 'parada de otra ruta' using errcode = '22023'; end if;
      if v_par.venta_id <> v_ventas[v_i] then raise exception 'no se puede cambiar la venta de una parada' using errcode = '22023'; end if;
      if v_par.orden <> v_i then
        update public.paradas set orden = orden + 1000000 where empresa_id = p_empresa and id = v_par.id;
      end if;
    end if;
  end loop;
  -- 3) colocar y crear
  for v_i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    if exists (select 1 from public.paradas where empresa_id = p_empresa and id = v_ids[v_i]) then
      update public.paradas set orden = v_i, version = version + 1
        where empresa_id = p_empresa and id = v_ids[v_i] and orden <> v_i;
    else
      if not exists (select 1 from public.ventas v where v.empresa_id = p_empresa and v.id = v_ventas[v_i] and v.estado = 'activa') then
        raise exception 'venta invalida' using errcode = '22023';
      end if;
      -- hallazgo 9: una venta está en una sola parada pendiente
      if exists (select 1 from public.paradas x where x.empresa_id = p_empresa and x.venta_id = v_ventas[v_i] and x.estado = 'pendiente') then
        raise exception 'la venta ya esta en otra ruta pendiente' using errcode = '22023';
      end if;
      insert into public.paradas(empresa_id, id, ruta_id, venta_id, orden) values (p_empresa, v_ids[v_i], v_id, v_ventas[v_i], v_i);
    end if;
  end loop;
  -- 4) si cambió el chofer, el anterior debe enterarse de que ya no ve la ruta
  if p_version > 0 and v_ruta.chofer_id <> v_chofer then
    insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
      values (p_empresa, routero_private.siguiente_revision(p_empresa), 'rutas', v_id, v_ruta.chofer_id, true);
    for v_pid in select id from public.paradas where empresa_id = p_empresa and ruta_id = v_id loop
      insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
        values (p_empresa, routero_private.siguiente_revision(p_empresa), 'paradas', v_pid, v_ruta.chofer_id, true);
    end loop;
  end if;
  if p_version = 0 then
    v_version := v_ruta.version;        -- recién creada: versión 1
  else
    update public.rutas set camion_id = v_camion, chofer_id = v_chofer, fecha = v_fecha, version = version + 1
      where empresa_id = p_empresa and id = v_id returning version into v_version;
  end if;

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'ruta_id', v_id, 'version', v_version, 'revision', v_revision);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

create or replace function routero_private.variante_guardar(p_empresa uuid, p_op uuid, p_version integer, p_variante jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb; v_id uuid; v_producto uuid; v_datos jsonb; v_actual public.variantes%rowtype;
  v_tiene_precio boolean; v_precio bigint; v_activo boolean; v_tiene_costo boolean; v_costo bigint;
  v_version integer; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_permiso(p_empresa, 'catalogo:editar');
  if p_version is null or p_version < 0 or jsonb_typeof(p_variante) is distinct from 'object'
     or p_variante - array['id','producto_id','activo','precio_centavos','costo_centavos','datos'] <> '{}' then
    raise exception 'variante invalida' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('variante', p_version, p_variante));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_variante, 'id');
  v_producto := routero_private.v_uuid(p_variante, 'producto_id', p_version = 0);
  v_datos := routero_private.v_datos_variante(p_variante);
  v_tiene_precio := p_variante ? 'precio_centavos';
  v_precio := routero_private.v_entero(p_variante, 'precio_centavos', 0, 10000000000, false);
  v_tiene_costo := p_variante ? 'costo_centavos';
  v_costo := routero_private.v_entero(p_variante, 'costo_centavos', 0, 10000000000, false);
  if v_tiene_costo and not routero_private.puede(p_empresa, 'costos:ver') then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_variante ? 'activo' then
    if jsonb_typeof(p_variante -> 'activo') <> 'boolean' then raise exception 'campo invalido: activo' using errcode = '22023'; end if;
    v_activo := (p_variante ->> 'activo')::boolean;
  end if;

  if p_version = 0 then
    if not exists (select 1 from public.productos x where x.empresa_id = p_empresa and x.id = v_producto) then
      raise exception 'producto invalido' using errcode = '22023';
    end if;
    insert into public.variantes(empresa_id, id, producto_id, datos, precio_centavos, activo)
      values (p_empresa, v_id, v_producto, v_datos, v_precio, coalesce(v_activo, true))
      on conflict do nothing returning version into v_version;
  else
    select * into v_actual from public.variantes where empresa_id = p_empresa and id = v_id and version = p_version for update;
    if found then
      if v_producto is not null and v_producto <> v_actual.producto_id then
        raise exception 'no se puede cambiar el producto de una variante' using errcode = '22023';
      end if;
      update public.variantes set datos = datos || v_datos, version = version + 1,
             precio_centavos = case when v_tiene_precio then v_precio else precio_centavos end,
             activo = coalesce(v_activo, activo)
        where empresa_id = p_empresa and id = v_id returning version into v_version;
    end if;
  end if;
  if v_version is null then
    return routero_private.guardar_respuesta(p_empresa, p_op, jsonb_build_object('estado', 'conflicto'));
  end if;

  if v_tiene_costo then
    if v_costo is null then delete from routero_private.costos where empresa_id = p_empresa and variante_id = v_id;
    else
      insert into routero_private.costos(empresa_id, variante_id, costo_centavos) values (p_empresa, v_id, v_costo)
        on conflict (empresa_id, variante_id) do update set costo_centavos = excluded.costo_centavos;
    end if;
    -- el costo no tiene revisión propia: la variante ya se escribió arriba (alta o edición), así que viaja con su revisión nueva
  end if;

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'variante_id', v_id, 'version', v_version, 'revision', v_revision);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

create or replace function routero_private.inventario_registrar(p_empresa uuid, p_op uuid, p_mov jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_prev jsonb; v_tipo text; v_nota text; v_lineas jsonb; v_l jsonb;
  v_lid uuid; v_var uuid; v_uni bigint; v_conteo bigint; v_ids uuid[] := '{}'; v_vars uuid[] := '{}'; v_total bigint := 0;
  v_revision bigint; v_exist jsonb; v_resp jsonb;
begin
  perform routero_private.exigir_permiso(p_empresa, 'inventario:registrar');
  if jsonb_typeof(p_mov) is distinct from 'object' or p_mov - array['tipo','nota','lineas'] <> '{}' then
    raise exception 'movimiento invalido' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('inventario', p_mov));
  if v_prev is not null then return v_prev; end if;

  v_tipo := p_mov ->> 'tipo';
  if jsonb_typeof(p_mov -> 'tipo') is distinct from 'string' or v_tipo not in ('entrada','ajuste','devolucion') then
    raise exception 'tipo invalido' using errcode = '22023';
  end if;
  if p_mov ? 'nota' and jsonb_typeof(p_mov -> 'nota') <> 'null' then
    if jsonb_typeof(p_mov -> 'nota') <> 'string' or length(p_mov ->> 'nota') > 300 then raise exception 'campo invalido: nota' using errcode = '22023'; end if;
    v_nota := p_mov ->> 'nota';
  end if;
  v_lineas := p_mov -> 'lineas';
  if jsonb_typeof(v_lineas) is distinct from 'array' or jsonb_array_length(v_lineas) not between 1 and 200 then
    raise exception 'lineas invalidas' using errcode = '22023';
  end if;

  for v_l in select * from jsonb_array_elements(v_lineas) loop
    if jsonb_typeof(v_l) <> 'object' or v_l - array['id','variante_id','unidades','conteo'] <> '{}' then
      raise exception 'linea invalida' using errcode = '22023';
    end if;
    v_lid := routero_private.v_uuid(v_l, 'id');
    v_var := routero_private.v_uuid(v_l, 'variante_id');
    v_uni := routero_private.v_entero(v_l, 'unidades', case when v_tipo = 'ajuste' then -1000000 else 1 end, 1000000);
    if v_uni = 0 then raise exception 'campo invalido: unidades' using errcode = '22023'; end if;
    v_conteo := routero_private.v_entero(v_l, 'conteo', -1000000, 100000000, false);
    if v_lid = any (v_ids) then raise exception 'linea repetida' using errcode = '22023'; end if;
    v_ids := v_ids || v_lid;
    if not exists (select 1 from public.variantes x where x.empresa_id = p_empresa and x.id = v_var) then
      raise exception 'variante invalida' using errcode = '22023';
    end if;
    if not (v_var = any (v_vars)) then v_vars := v_vars || v_var; end if;
    v_total := v_total + v_uni;
  end loop;

  begin
    for v_l in select * from jsonb_array_elements(v_lineas) loop
      v_conteo := routero_private.v_entero(v_l, 'conteo', -1000000, 100000000, false);
      insert into public.movimientos(empresa_id, id, variante_id, unidades, tipo, usuario_id, datos)
        values (p_empresa, (v_l ->> 'id')::uuid, (v_l ->> 'variante_id')::uuid, (v_l ->> 'unidades')::bigint, v_tipo, v_usuario,
                jsonb_strip_nulls(jsonb_build_object('nota', v_nota, 'conteo', v_conteo)));
    end loop;
  exception when unique_violation then
    raise exception 'id de movimiento ya existe' using errcode = '22023';
  end;

  if v_tipo = 'ajuste' then
    insert into routero_private.auditoria(empresa_id, usuario_id, accion, entidad, entidad_id, motivo, detalle)
      values (p_empresa, v_usuario, 'inventario.ajuste', 'movimientos', v_ids[1], v_nota,
              jsonb_build_object('lineas', jsonb_array_length(v_lineas), 'unidades_netas', v_total));
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('variante_id', x.v, 'existencias',
           (select coalesce(sum(m.unidades), 0) from public.movimientos m where m.empresa_id = p_empresa and m.variante_id = x.v))), '[]')
    into v_exist from unnest(v_vars) as x(v);
  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'tipo', v_tipo, 'movimientos', jsonb_array_length(v_lineas),
                               'revision', v_revision, 'existencias', v_exist);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

create or replace function routero_private.camion_guardar(p_empresa uuid, p_op uuid, p_version integer, p_camion jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_prev jsonb; v_id uuid; v_nuevos jsonb := '{}'; v_nombre text; v_cap bigint; v_chofer uuid; v_version integer; v_revision bigint; v_resp jsonb;
begin
  perform routero_private.exigir_permiso(p_empresa, 'camiones:editar');
  if p_version is null or p_version < 0 or jsonb_typeof(p_camion) is distinct from 'object'
     or p_camion - array['id','nombre','capacidad','chofer_id','activo'] <> '{}' then
    raise exception 'camion invalido' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('camion', p_version, p_camion));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_camion, 'id');
  if p_version = 0 and (not p_camion ? 'nombre' or not p_camion ? 'capacidad') then
    raise exception 'camion invalido' using errcode = '22023';
  end if;
  if p_camion ? 'nombre' then
    if jsonb_typeof(p_camion -> 'nombre') <> 'string' then raise exception 'campo invalido: nombre' using errcode = '22023'; end if;
    v_nombre := btrim(p_camion ->> 'nombre');
    if length(v_nombre) not between 1 and 80 then raise exception 'campo invalido: nombre' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('nombre', v_nombre);
  end if;
  if p_camion ? 'capacidad' then
    v_cap := routero_private.v_entero(p_camion, 'capacidad', 1, 100000);
    v_nuevos := v_nuevos || jsonb_build_object('capacidad', v_cap);
  end if;
  if p_camion ? 'chofer_id' then
    v_chofer := routero_private.v_uuid(p_camion, 'chofer_id', false);
    if v_chofer is not null and not routero_private.es_chofer(p_empresa, v_chofer) then
      raise exception 'chofer invalido' using errcode = '22023';
    end if;
    v_nuevos := v_nuevos || jsonb_build_object('chofer_id', v_chofer);   -- null queda como JSON null: "sin chofer"
  end if;
  if p_camion ? 'activo' then
    if jsonb_typeof(p_camion -> 'activo') <> 'boolean' then raise exception 'campo invalido: activo' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('activo', (p_camion ->> 'activo')::boolean);
  end if;

  if p_version = 0 then
    insert into public.camiones(empresa_id, id, datos) values (p_empresa, v_id, jsonb_build_object('activo', true) || v_nuevos)
      on conflict do nothing returning version into v_version;
  else
    update public.camiones set datos = datos || v_nuevos, version = version + 1
      where empresa_id = p_empresa and id = v_id and version = p_version returning version into v_version;
  end if;
  if v_version is null then
    return routero_private.guardar_respuesta(p_empresa, p_op, jsonb_build_object('estado', 'conflicto'));
  end if;
  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'camion_id', v_id, 'version', v_version, 'revision', v_revision);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

create or replace function routero_private.choferes(p_empresa uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform routero_private.exigir_alguno(p_empresa, array['ruta:editar','camiones:editar']);
  return coalesce((select jsonb_agg(jsonb_build_object('usuario_id', m.usuario_id, 'correo', u.email) order by u.email)
                   from public.membresias m join auth.users u on u.id = m.usuario_id
                   join public.perfiles pf on pf.empresa_id = m.empresa_id and pf.id = m.perfil_id
                   where m.empresa_id = p_empresa and m.activa and 'ruta:ver_propias' = any (pf.permisos)), '[]');
end $$;

create or replace function routero_private.contadores_iniciar(p_empresa uuid, p_proximo_ticket bigint, p_proximo_recibo bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_servicio boolean := current_setting('role', true) = 'service_role'; v_usuario uuid := auth.uid();
  v_tipo text; v_prox bigint; v_usado bigint; v_resp jsonb := '{}'; v_cambio jsonb := '{}';
begin
  if not v_servicio then perform routero_private.exigir_permiso(p_empresa, 'config:numeracion'); end if;
  if p_empresa is null or (p_proximo_ticket is null and p_proximo_recibo is null)
     or coalesce(p_proximo_ticket, 1) not between 1 and 1000000000000 or coalesce(p_proximo_recibo, 1) not between 1 and 1000000000000 then
    raise exception 'contadores invalidos' using errcode = '22023';
  end if;
  if not exists (select 1 from public.empresas e where e.id = p_empresa) then raise exception 'empresa invalida' using errcode = '22023'; end if;
  foreach v_tipo in array array['ticket','recibo'] loop
    v_prox := case v_tipo when 'ticket' then p_proximo_ticket else p_proximo_recibo end;
    -- la fila del contador se bloquea: una venta concurrente espera y luego sigue desde el valor nuevo
    insert into routero_private.contadores(empresa_id, tipo, ultimo) values (p_empresa, v_tipo, 0) on conflict do nothing;
    select c.ultimo into v_usado from routero_private.contadores c where c.empresa_id = p_empresa and c.tipo = v_tipo for update;
    v_usado := greatest(v_usado, coalesce(case v_tipo
      when 'ticket' then (select max(v.ticket) from public.ventas v where v.empresa_id = p_empresa)
      else (select max(g.recibo) from public.pagos g where g.empresa_id = p_empresa) end, 0));
    if v_prox is not null then
      if v_prox - 1 < v_usado then
        raise exception 'el contador de % no puede bajar de %', v_tipo, v_usado + 1 using errcode = '22023';
      end if;
      update routero_private.contadores set ultimo = v_prox - 1 where empresa_id = p_empresa and tipo = v_tipo;
      v_usado := v_prox - 1;
      v_cambio := v_cambio || jsonb_build_object(v_tipo, v_prox);
    end if;
    v_resp := v_resp || jsonb_build_object('proximo_' || v_tipo, v_usado + 1);
  end loop;
  if not v_servicio and v_usuario is not null and v_cambio <> '{}' then
    insert into routero_private.auditoria(empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
      values (p_empresa, v_usuario, 'contadores.iniciar', 'empresas', p_empresa, jsonb_build_object('proximo', v_cambio));
  end if;
  return jsonb_build_object('estado', 'aplicada') || v_resp;
end $$;

-- ===========================================================================
-- 6. Funciones comunes que cambian: reclamar_op toma primero la señal (orden único de bloqueos, hallazgo 8)
-- ===========================================================================
create or replace function routero_private.reclamar_op(p_empresa uuid, p_op uuid, p_solicitud jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_usuario uuid := auth.uid(); v_anterior routero_private.operaciones_aplicadas%rowtype;
begin
  if p_op is null then raise exception 'operacion invalida' using errcode = '22023'; end if;
  perform routero_private.bloquear_senal(p_empresa);          -- primero la señal, siempre
  insert into routero_private.operaciones_aplicadas(empresa_id, op_id, usuario_id, solicitud)
    values (p_empresa, p_op, v_usuario, p_solicitud) on conflict do nothing;
  if found then return null; end if;
  select * into v_anterior from routero_private.operaciones_aplicadas where empresa_id = p_empresa and op_id = p_op;
  if v_anterior.usuario_id is distinct from v_usuario or v_anterior.solicitud is distinct from p_solicitud then
    raise exception 'id de operacion reutilizado' using errcode = '22023';
  end if;
  if v_anterior.respuesta is null then raise exception 'operacion en curso' using errcode = '55P03'; end if;
  return v_anterior.respuesta;
end $$;

-- Validación de campos de texto y tipos (hallazgo 13)
create function routero_private.v_texto(p jsonb, p_clave text, p_max integer) returns text
language plpgsql immutable set search_path = '' as $$
declare v jsonb := p -> p_clave;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) <> 'string' or length(v #>> '{}') > p_max then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
  return v #>> '{}';
end $$;
revoke all on function routero_private.v_texto(jsonb,text,integer) from public;

create function routero_private.validar_cambios(p_empresa uuid, p_entidad text, p_cambios jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ch uuid; v_t text;
begin
  if p_entidad = 'clientes' then
    if p_cambios - array['nombre','direccion','telefono','activo','chofer_preferido'] <> '{}' then raise exception 'campos no permitidos' using errcode = '22023'; end if;
    perform routero_private.v_texto(p_cambios, 'nombre', 200);
    perform routero_private.v_texto(p_cambios, 'direccion', 300);
    perform routero_private.v_texto(p_cambios, 'telefono', 40);
    if p_cambios ? 'activo' and jsonb_typeof(p_cambios -> 'activo') <> 'boolean' then raise exception 'campo invalido: activo' using errcode = '22023'; end if;
    if p_cambios ? 'chofer_preferido' then
      v_ch := routero_private.v_uuid(p_cambios, 'chofer_preferido', false);
      if v_ch is not null and not routero_private.es_chofer(p_empresa, v_ch) then raise exception 'chofer invalido' using errcode = '22023'; end if;
    end if;
  elsif p_entidad = 'productos' then
    if p_cambios - array['nombre','activo','foto_url'] <> '{}' then raise exception 'campos no permitidos' using errcode = '22023'; end if;
    perform routero_private.v_texto(p_cambios, 'nombre', 200);
    perform routero_private.v_texto(p_cambios, 'foto_url', 2000);
    if p_cambios ? 'activo' and jsonb_typeof(p_cambios -> 'activo') <> 'boolean' then raise exception 'campo invalido: activo' using errcode = '22023'; end if;
  elsif p_entidad = 'config' then
    if p_cambios - array['zona_horaria','moneda','asignacion_chofer','cargos_max_pct'] <> '{}' then raise exception 'campos no permitidos' using errcode = '22023'; end if;
    v_t := routero_private.v_texto(p_cambios, 'zona_horaria', 60);
    if p_cambios ? 'zona_horaria' and (v_t is null or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_t)) then
      raise exception 'campo invalido: zona_horaria' using errcode = '22023';
    end if;
    perform routero_private.v_texto(p_cambios, 'moneda', 8);
    v_t := routero_private.v_texto(p_cambios, 'asignacion_chofer', 30);
    if p_cambios ? 'asignacion_chofer' and not (coalesce(v_t, '') = any (array['ruta_diaria','fijo_por_cliente'])) then raise exception 'campo invalido: asignacion_chofer' using errcode = '22023'; end if;
    if p_cambios ? 'cargos_max_pct' then perform routero_private.v_entero(p_cambios, 'cargos_max_pct', 0, 1000); end if;
  end if;
end $$;
revoke all on function routero_private.validar_cambios(uuid,text,jsonb) from public;

-- ===========================================================================
-- 7. aplicar: clientes -> clientes:editar (hallazgo 2: el despacho ya crea clientes), productos -> catalogo:editar,
--    config -> config:empresa, paradas -> ruta:editar (cualquiera) o ruta:ver_propias (solo las suyas)
-- ===========================================================================
create or replace function routero_private.aplicar(
  p_empresa uuid, p_op uuid, p_entidad text, p_id uuid, p_version integer, p_cambios jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid();
  v_perfil public.perfiles%rowtype;
  v_solicitud jsonb := jsonb_build_array(p_entidad,p_id,p_version,p_cambios);
  v_anterior routero_private.operaciones_aplicadas%rowtype;
  v_resultado jsonb; v_version integer; v_revision bigint; v_estado text; v_todas boolean;
begin
  if p_empresa is null or p_op is null or p_id is null or p_entidad is null
     or p_version is null or p_version < 0 or jsonb_typeof(p_cambios) is distinct from 'object' then
    raise exception 'operacion invalida' using errcode = '22023';
  end if;
  if p_entidad = 'paradas' then v_perfil := routero_private.exigir_alguno(p_empresa, array['ruta:editar','ruta:ver_propias']);
  elsif p_entidad = 'clientes' then v_perfil := routero_private.exigir_permiso(p_empresa, 'clientes:editar');
  elsif p_entidad = 'productos' then v_perfil := routero_private.exigir_permiso(p_empresa, 'catalogo:editar');
  elsif p_entidad = 'config' then v_perfil := routero_private.exigir_permiso(p_empresa, 'config:empresa');
  else raise exception 'sin permiso' using errcode = '42501';
  end if;
  perform routero_private.bloquear_senal(p_empresa);

  insert into routero_private.operaciones_aplicadas(empresa_id,op_id,usuario_id,solicitud)
    values (p_empresa,p_op,v_usuario,v_solicitud) on conflict do nothing;
  if not found then
    select * into v_anterior from routero_private.operaciones_aplicadas
      where empresa_id = p_empresa and op_id = p_op;
    if v_anterior.usuario_id is distinct from v_usuario or v_anterior.solicitud is distinct from v_solicitud then
      raise exception 'id de operacion reutilizado' using errcode = '22023';
    end if;
    return v_anterior.respuesta;
  end if;

  if p_entidad = 'paradas' then
    v_todas := 'ruta:editar' = any (v_perfil.permisos);
    v_estado := p_cambios->>'estado';
    if p_version = 0 or p_cambios - 'estado' <> '{}' or
       v_estado is null or v_estado not in ('pendiente','entregada','incidencia') or
       (not v_todas and v_estado = 'pendiente') then
      raise exception 'estado no permitido' using errcode = '22023';
    end if;
    begin
      update public.paradas p set estado = v_estado, version = p.version+1
        where p.empresa_id = p_empresa and p.id = p_id and p.version = p_version
          and exists (select 1 from public.rutas r where r.empresa_id = p_empresa
            and r.id = p.ruta_id and (v_todas or r.chofer_id = v_usuario))
        returning p.version into v_version;
    exception when unique_violation then
      raise exception 'la venta ya esta en otra ruta pendiente' using errcode = '22023';   -- hallazgo 9
    end;
  else
    perform routero_private.validar_cambios(p_empresa, p_entidad, p_cambios);
    if p_entidad = 'config' and p_id <> p_empresa then raise exception 'campos no permitidos' using errcode = '22023'; end if;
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
    select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
    v_resultado := jsonb_build_object('estado','aplicada','version',v_version,'revision',v_revision);
  end if;
  update routero_private.operaciones_aplicadas set respuesta = v_resultado
    where empresa_id = p_empresa and op_id = p_op;
  return v_resultado;
end $$;

-- ===========================================================================
-- 8. Venta: venta:crear; precio de lista vs precio usado (hallazgo 7); variante activa; cargos acotados por config;
--    la parada de la venta propia viaja DENTRO de la venta (hallazgo 6); cobro inicial exige cobro:registrar.
--    p_venta = {id, cliente_id, lineas:[{id, variante_id, cantidad, precio_centavos, datos?}], descuento_centavos?,
--               cargos_centavos?, datos?, pago?:{...}, asignar?:{ruta_id, camion_id, chofer_id, fecha, parada_id}}
--    Precio: si la variante tiene precio de lista y el perfil NO tiene venta:cambiar_precio, se usa el de lista (el
--    enviado se ignora). Con el permiso se acepta el enviado y la línea queda "bajo_lista" si es menor. Sin precio de
--    lista ("por definir") se acepta el enviado. Un descuento exige el permiso y marca la venta como bajo lista.
--    cargos: impuestos y otros cargos que calcula el cliente; el servidor los acota a config.cargos_max_pct (por
--    defecto 100) del subtotal menos descuento.
-- ===========================================================================
create or replace function routero_private.venta_confirmar(p_empresa uuid, p_op uuid, p_venta jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_perfil public.perfiles%rowtype;
  v_prev jsonb;
  v_id uuid; v_cliente uuid; v_datos jsonb; v_pago jsonb; v_lineas jsonb; v_l jsonb; v_asig jsonb;
  v_descuento bigint; v_cargos bigint; v_subtotal bigint := 0; v_total bigint; v_monto bigint := 0;
  v_ticket bigint; v_recibo bigint; v_pago_id uuid;
  v_lid uuid; v_var uuid; v_cant bigint; v_precio bigint; v_ids uuid[] := '{}';
  v_lista bigint; v_activa boolean; v_cambia boolean; v_precios bigint[] := '{}'; v_listas bigint[] := '{}'; v_bajos boolean[] := '{}';
  v_bajo_venta boolean := false; v_max_pct numeric; v_i integer;
  v_ruta uuid; v_camion uuid; v_chofer uuid; v_fecha date; v_parada uuid; v_ruta_row public.rutas%rowtype; v_orden integer;
  v_revision bigint; v_resp jsonb;
begin
  v_perfil := routero_private.exigir_permiso(p_empresa, 'venta:crear');
  v_cambia := 'venta:cambiar_precio' = any (v_perfil.permisos);
  if jsonb_typeof(p_venta) is distinct from 'object'
     or p_venta - array['id','cliente_id','lineas','descuento_centavos','cargos_centavos','datos','pago','asignar'] <> '{}' then
    raise exception 'venta invalida' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('venta', p_venta));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_venta, 'id');
  v_cliente := routero_private.v_uuid(p_venta, 'cliente_id');
  v_datos := routero_private.v_datos(p_venta, 'datos');
  v_descuento := coalesce(routero_private.v_entero(p_venta, 'descuento_centavos', 0, 10000000000000, false), 0);
  v_cargos := coalesce(routero_private.v_entero(p_venta, 'cargos_centavos', 0, 10000000000000, false), 0);
  v_lineas := p_venta -> 'lineas';
  if jsonb_typeof(v_lineas) is distinct from 'array' or jsonb_array_length(v_lineas) not between 1 and 200 then
    raise exception 'lineas invalidas' using errcode = '22023';
  end if;
  if not exists (select 1 from public.clientes c where c.empresa_id = p_empresa and c.id = v_cliente
                 and coalesce(c.datos ->> 'activo', 'true') <> 'false') then
    raise exception 'cliente invalido' using errcode = '22023';
  end if;

  -- validar líneas y sumar (cantidad <= 1e5 y precio <= 1e10 centavos: no desborda bigint con 200 líneas)
  for v_l in select * from jsonb_array_elements(v_lineas) loop
    if jsonb_typeof(v_l) <> 'object' or v_l - array['id','variante_id','cantidad','precio_centavos','datos'] <> '{}' then
      raise exception 'linea invalida' using errcode = '22023';
    end if;
    v_lid := routero_private.v_uuid(v_l, 'id');
    v_var := routero_private.v_uuid(v_l, 'variante_id');
    v_cant := routero_private.v_entero(v_l, 'cantidad', 1, 100000);
    v_precio := routero_private.v_entero(v_l, 'precio_centavos', 0, 10000000000);
    perform routero_private.v_datos(v_l, 'datos');
    if v_lid = any (v_ids) then raise exception 'linea repetida' using errcode = '22023'; end if;
    v_ids := v_ids || v_lid;
    select x.precio_centavos, x.activo into v_lista, v_activa from public.variantes x where x.empresa_id = p_empresa and x.id = v_var;
    if not found then raise exception 'variante invalida' using errcode = '22023'; end if;
    if not v_activa then raise exception 'variante inactiva' using errcode = '22023'; end if;
    if v_lista is not null and v_precio <> v_lista and not v_cambia then v_precio := v_lista; end if;
    v_precios := v_precios || v_precio; v_listas := v_listas || v_lista;
    v_bajos := v_bajos || (v_lista is not null and v_precio < v_lista);
    v_subtotal := v_subtotal + v_cant * v_precio;
  end loop;
  if v_descuento > 0 and not v_cambia then raise exception 'sin permiso' using errcode = '42501'; end if;
  if v_descuento > v_subtotal then raise exception 'descuento excede el subtotal' using errcode = '22023'; end if;
  v_bajo_venta := v_descuento > 0 or true = any (v_bajos);
  v_max_pct := coalesce((select (c.datos ->> 'cargos_max_pct')::numeric from public.config c where c.empresa_id = p_empresa and c.id = p_empresa
                         and c.datos ->> 'cargos_max_pct' ~ '^[0-9]{1,4}$'), 100);
  if v_cargos * 100 > (v_subtotal - v_descuento) * v_max_pct then raise exception 'cargos exceden el maximo permitido' using errcode = '22023'; end if;
  v_total := v_subtotal - v_descuento + v_cargos;
  if v_total < 0 then raise exception 'total negativo' using errcode = '22023'; end if;

  v_pago := p_venta -> 'pago';
  if v_pago is not null and jsonb_typeof(v_pago) <> 'null' then
    if not ('cobro:registrar' = any (v_perfil.permisos)) then raise exception 'sin permiso' using errcode = '42501'; end if;
    if jsonb_typeof(v_pago) <> 'object' or v_pago - array['id','monto_centavos','datos'] <> '{}' then
      raise exception 'pago invalido' using errcode = '22023';
    end if;
    v_pago_id := routero_private.v_uuid(v_pago, 'id');
    v_monto := routero_private.v_entero(v_pago, 'monto_centavos', 1, 10000000000000);
    if v_monto > v_total then raise exception 'abono excede el saldo' using errcode = '22023'; end if;
  end if;

  v_asig := p_venta -> 'asignar';
  if v_asig is not null and jsonb_typeof(v_asig) <> 'null' then
    if jsonb_typeof(v_asig) <> 'object' or v_asig - array['ruta_id','camion_id','chofer_id','fecha','parada_id'] <> '{}' then
      raise exception 'asignacion invalida' using errcode = '22023';
    end if;
    v_ruta := routero_private.v_uuid(v_asig, 'ruta_id'); v_camion := routero_private.v_uuid(v_asig, 'camion_id');
    v_chofer := routero_private.v_uuid(v_asig, 'chofer_id'); v_parada := routero_private.v_uuid(v_asig, 'parada_id');
    if jsonb_typeof(v_asig -> 'fecha') is distinct from 'string' or (v_asig ->> 'fecha') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'fecha invalida' using errcode = '22023';
    end if;
    begin v_fecha := (v_asig ->> 'fecha')::date; exception when others then raise exception 'fecha invalida' using errcode = '22023'; end;
    if not exists (select 1 from public.camiones c where c.empresa_id = p_empresa and c.id = v_camion
                   and coalesce(c.datos ->> 'activo', 'true') <> 'false') then
      raise exception 'camion invalido' using errcode = '22023';
    end if;
    if not routero_private.es_chofer(p_empresa, v_chofer) then raise exception 'chofer invalido' using errcode = '22023'; end if;
  end if;

  -- números definitivos por empresa (antes de cualquier escritura: orden fijo de bloqueos)
  v_ticket := routero_private.siguiente_numero(p_empresa, 'ticket');
  if v_pago_id is not null then v_recibo := routero_private.siguiente_numero(p_empresa, 'recibo'); end if;

  begin
    insert into public.ventas(empresa_id, id, datos, cliente_id, ticket, subtotal_centavos, descuento_centavos,
                              cargos_centavos, total_centavos, pagado_centavos, creada_por, bajo_lista)
      values (p_empresa, v_id, v_datos, v_cliente, v_ticket, v_subtotal, v_descuento, v_cargos, v_total, v_monto, v_usuario, v_bajo_venta);
  exception when unique_violation then
    raise exception 'id de venta ya existe' using errcode = '22023';
  end;

  begin
    v_i := 0;
    for v_l in select * from jsonb_array_elements(v_lineas) loop
      v_i := v_i + 1;
      v_lid := (v_l ->> 'id')::uuid; v_var := (v_l ->> 'variante_id')::uuid;
      v_cant := (v_l ->> 'cantidad')::bigint;
      insert into public.lineas_venta(empresa_id, id, datos, venta_id, variante_id, cantidad, precio_centavos, precio_lista_centavos, bajo_lista)
        values (p_empresa, v_lid, routero_private.v_datos(v_l, 'datos'), v_id, v_var, v_cant, v_precios[v_i], v_listas[v_i], v_bajos[v_i]);
      insert into public.movimientos(empresa_id, id, variante_id, unidades, tipo, venta_id, usuario_id, datos)
        values (p_empresa, gen_random_uuid(), v_var, -v_cant, 'venta', v_id, v_usuario,
                jsonb_build_object('linea_id', v_lid, 'ticket', v_ticket));
    end loop;
    if v_pago_id is not null then
      insert into public.pagos(empresa_id, id, datos, venta_id, monto_centavos, recibo, usuario_id)
        values (p_empresa, v_pago_id, routero_private.v_datos(v_pago, 'datos'), v_id, v_monto, v_recibo, v_usuario);
    end if;
  exception when unique_violation then
    raise exception 'id de linea o de pago ya existe' using errcode = '22023';
  end;

  -- la parada de esta venta (hallazgo 6): se crea aquí, con venta:crear, en la ruta del día y camión; no hace falta ruta:editar
  if v_ruta is not null then
    select * into v_ruta_row from public.rutas r where r.empresa_id = p_empresa and r.camion_id = v_camion and r.fecha = v_fecha
      order by r.revision limit 1 for update;
    if not found then
      insert into public.rutas(empresa_id, id, camion_id, chofer_id, fecha) values (p_empresa, v_ruta, v_camion, v_chofer, v_fecha)
        on conflict do nothing returning * into v_ruta_row;
      if v_ruta_row.id is null then raise exception 'ruta invalida' using errcode = '22023'; end if;
    end if;
    select coalesce(max(orden), 0) + 1 into v_orden from public.paradas where empresa_id = p_empresa and ruta_id = v_ruta_row.id;
    begin
      insert into public.paradas(empresa_id, id, ruta_id, venta_id, orden) values (p_empresa, v_parada, v_ruta_row.id, v_id, v_orden);
    exception when unique_violation then raise exception 'id de parada ya existe' using errcode = '22023'; end;
    v_ruta := v_ruta_row.id;
  end if;

  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'venta_id', v_id, 'version', 1, 'revision', v_revision,
    'ticket', v_ticket, 'subtotal_centavos', v_subtotal, 'total_centavos', v_total,
    'pagado_centavos', v_monto, 'saldo_centavos', v_total - v_monto, 'bajo_lista', v_bajo_venta,
    'pago', case when v_pago_id is null then null else
       jsonb_build_object('id', v_pago_id, 'recibo', v_recibo, 'recibo_texto', 'REC-' || lpad(v_recibo::text, 5, '0')) end,
    'ruta_id', v_ruta, 'parada_id', case when v_ruta is null then null else v_parada end);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;

-- ===========================================================================
-- 9. Lectura por cursor por permisos y alcance (redefine cambios_desde del catálogo/chofer). Devuelve además:
--    "perfil" (el de esta persona, siempre vigente: así un cambio de perfil llega a todos sus equipos) y
--    "empresa" (opciones que todos necesitan: zona horaria, asignación de chofer, tope de cargos).
--    Ventas, líneas y cobros: según ventas:alcance del perfil (por usuario creada_por) o lo de las rutas del chofer.
--    Si una fila cumple dos reglas puede llegar dos veces: el cliente aplica cada fila de forma idempotente.
-- ===========================================================================
create or replace function routero_private.cambios_desde(p_empresa uuid, p_revision bigint, p_limite integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_p public.perfiles%rowtype; v_tope bigint; v_lim integer; v_filas jsonb; v_hay_mas boolean; v_corte bigint; v_cursor bigint;
  v_perfil jsonb; v_emp jsonb; v_tz text; v_hoy date;
  v_cfg boolean; v_cli boolean; v_cat boolean; v_cam boolean; v_ven boolean; v_todas boolean; v_mov boolean;
  v_rt_todas boolean; v_rt_propias boolean; v_costos boolean; v_cfgd jsonb;
begin
  if p_empresa is null then raise exception 'operacion invalida' using errcode = '22023'; end if;
  select p.* into v_p from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = v_usuario and m.activa for share of m;
  if not found then raise exception 'sin permiso' using errcode = '42501'; end if;
  if p_revision is null or p_revision < 0 then raise exception 'revision invalida' using errcode = '22023'; end if;
  v_lim := least(greatest(coalesce(p_limite, 200), 1), 500);
  v_tz := routero_private.zona_empresa(p_empresa); v_hoy := routero_private.hoy_empresa(p_empresa);
  select c.datos into v_cfgd from public.config c where c.empresa_id = p_empresa and c.id = p_empresa;
  v_perfil := jsonb_build_object('id', v_p.id, 'nombre', v_p.nombre, 'color', v_p.color, 'permisos', to_jsonb(v_p.permisos),
    'alcance_ventas', v_p.alcance_ventas, 'pantalla_inicial', v_p.pantalla_inicial, 'version', v_p.version);
  v_emp := jsonb_build_object('zona_horaria', v_tz, 'asignacion_chofer', coalesce(v_cfgd ->> 'asignacion_chofer', 'ruta_diaria'),
    'cargos_max_pct', coalesce((case when v_cfgd ->> 'cargos_max_pct' ~ '^[0-9]{1,4}$' then (v_cfgd ->> 'cargos_max_pct')::integer end), 100));

  v_cfg := 'ver:config' = any (v_p.permisos);
  v_cli := v_p.permisos && array['ver:clientes','clientes:editar','venta:crear','ver:ventas'];
  v_cat := v_p.permisos && array['ver:catalogo','catalogo:editar','venta:crear','ver:inventario','inventario:registrar'];
  v_cam := v_p.permisos && array['ruta:editar','camiones:editar','config:camiones','venta:crear','ver:inventario'];
  v_ven := v_p.permisos && array['ver:ventas','ver:pagos','venta:crear','cobro:registrar','ver:clientes'];
  v_todas := v_p.alcance_ventas = 'todas';
  v_mov := v_p.permisos && array['ver:inventario','inventario:registrar','venta:crear'];
  v_rt_propias := 'ruta:ver_propias' = any (v_p.permisos);
  v_rt_todas := 'ruta:editar' = any (v_p.permisos) or ('ver:entregas' = any (v_p.permisos) and not v_rt_propias);
  v_costos := 'costos:ver' = any (v_p.permisos);

  select revision into v_tope from public.routero_senal where empresa_id = p_empresa;
  v_tope := coalesce(v_tope, 0);
  if p_revision > v_tope then
    return jsonb_build_object('estado', 'cursor_invalido', 'revision', v_tope, 'hay_mas', false, 'cambios', '[]'::jsonb, 'perfil', v_perfil, 'empresa', v_emp);
  end if;

  with par as (                        -- paradas de las rutas de este chofer, con la revisión efectiva
    select p.venta_id, greatest(p.revision, r.revision) as rev
    from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
    where v_rt_propias and p.empresa_id = p_empresa and r.chofer_id = v_usuario
  ), vis as (
    select venta_id, max(rev) as rev from par group by venta_id
  ), vis_cli as (
    select v.cliente_id, max(x.rev) as rev from vis x join public.ventas v on v.empresa_id = p_empresa and v.id = x.venta_id group by v.cliente_id
  ), sv as materialized (               -- ventas que el alcance del perfil deja ver (cuando no es "todas")
    select t.id from public.ventas t
    where v_ven and not v_todas and t.empresa_id = p_empresa and t.creada_por = v_usuario
      and (v_p.alcance_ventas = 'propias' or (t.creada_en at time zone v_tz)::date = v_hoy)
  ), u as materialized (
    select 'config' as entidad, t.id, t.revision, false as baja, to_jsonb(t) - 'empresa_id' as fila from public.config t
      where v_cfg and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'clientes', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.clientes t
      where v_cli and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'clientes', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.clientes t join vis_cli x on x.cliente_id = t.id
      where not v_cli and t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'productos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.productos t
      where v_cat and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'variantes', t.id, t.revision, false,
        to_jsonb(t) - 'empresa_id' || case when v_costos then jsonb_build_object('costo_centavos',
          (select k.costo_centavos from routero_private.costos k where k.empresa_id = t.empresa_id and k.variante_id = t.id)) else '{}'::jsonb end
      from public.variantes t
      where v_cat and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'camiones', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.camiones t
      where v_cam and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'ventas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.ventas t
      where v_ven and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
        and (v_todas or exists (select 1 from sv where sv.id = t.id))
    union all select 'ventas', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.ventas t join vis x on x.venta_id = t.id
      where t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'lineas_venta', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.lineas_venta t
      where v_ven and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
        and (v_todas or exists (select 1 from sv where sv.id = t.venta_id))
    union all select 'lineas_venta', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.lineas_venta t join vis x on x.venta_id = t.venta_id
      where t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'pagos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.pagos t
      where v_ven and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
        and (v_todas or exists (select 1 from sv where sv.id = t.venta_id))
    union all select 'pagos', t.id, greatest(t.revision, x.rev), false, to_jsonb(t) - 'empresa_id'
      from public.pagos t join vis x on x.venta_id = t.venta_id
      where t.empresa_id = p_empresa and greatest(t.revision, x.rev) > p_revision and greatest(t.revision, x.rev) <= v_tope
    union all select 'movimientos', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.movimientos t
      where v_mov and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'rutas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.rutas t
      where t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
        and (v_rt_todas or (v_rt_propias and t.chofer_id = v_usuario))
    union all select 'paradas', t.id, t.revision, false, to_jsonb(t) - 'empresa_id' from public.paradas t
      where v_rt_todas and t.empresa_id = p_empresa and t.revision > p_revision and t.revision <= v_tope
    union all select 'paradas', t.id, greatest(t.revision, r.revision), false, to_jsonb(t) - 'empresa_id'
      from public.paradas t join public.rutas r on r.empresa_id = t.empresa_id and r.id = t.ruta_id
      where v_rt_propias and not v_rt_todas and t.empresa_id = p_empresa and r.chofer_id = v_usuario
        and greatest(t.revision, r.revision) > p_revision and greatest(t.revision, r.revision) <= v_tope
    union all select b.entidad, b.id, b.revision, true, null::jsonb from routero_private.bajas b
      where b.empresa_id = p_empresa and b.revision > p_revision and b.revision <= v_tope
        and ((v_rt_todas and not b.solo_chofer) or (v_rt_propias and b.chofer_id = v_usuario))
  ), corte as (                        -- revisión de la fila número "límite"; se incluyen todas las que la comparten
    select max(q.revision) as r from (select revision from u order by revision limit v_lim) q
  )
  select coalesce(jsonb_agg(jsonb_build_object('entidad', u.entidad, 'id', u.id, 'revision', u.revision, 'baja', u.baja, 'fila', u.fila)
                            order by u.revision, u.entidad, u.id) filter (where u.revision <= (select r from corte)), '[]'),
         (select r from corte),
         exists (select 1 from u where u.revision > (select r from corte))
    into v_filas, v_corte, v_hay_mas
    from u;

  v_cursor := case when v_hay_mas then v_corte else v_tope end;   -- sin más datos: avanza hasta el tope leído
  return jsonb_build_object('estado', 'ok', 'revision', v_cursor, 'hay_mas', v_hay_mas, 'cambios', v_filas, 'perfil', v_perfil, 'empresa', v_emp);
end $$;

-- ===========================================================================
-- 10. Login, equipo y perfiles
-- ===========================================================================
create or replace function routero_private.crear_empresa(p_nombre text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_usuario uuid := auth.uid(); v_nombre text := btrim(coalesce(p_nombre,'')); v_id uuid; v_perfil uuid;
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  if v_nombre = '' or length(v_nombre) > 120 then raise exception 'nombre invalido' using errcode = '22023'; end if;
  if (select count(*) from public.empresas e where e.creador_id = v_usuario) >= 5 then
    raise exception 'demasiadas empresas' using errcode = '22023';
  end if;
  insert into public.empresas(nombre, marca, creador_id) values (v_nombre, jsonb_build_object('nombre', v_nombre), v_usuario) returning id into v_id;
  select p.id into v_perfil from public.perfiles p where p.empresa_id = v_id and p.plantilla = 'dueno';
  insert into public.membresias(empresa_id, usuario_id, rol, perfil_id, activa) values (v_id, v_usuario, 'dueno', v_perfil, true);
  return jsonb_build_object('empresa_id', v_id, 'rol', 'dueno', 'perfil_id', v_perfil);
end $$;

-- Un perfil solo se asigna (o se invita con él) si quien lo hace tiene perfiles:editar o ya tiene todos sus permisos:
-- nadie se da a sí mismo (ni da a otro) más permisos de los que tiene sin poder editar perfiles.
create function routero_private.exigir_no_escalar(p_empresa uuid, p_perfil public.perfiles) returns void
language plpgsql security definer set search_path = '' as $$
declare v_mis text[] := routero_private.permisos_de(p_empresa);
begin
  if 'perfiles:editar' = any (v_mis) then return; end if;
  if not (p_perfil.permisos <@ v_mis) then raise exception 'sin permiso' using errcode = '42501'; end if;
end $$;
revoke all on function routero_private.exigir_no_escalar(uuid, public.perfiles) from public;

create function routero_private.invitar_perfil(p_empresa uuid, p_correo text, p_perfil uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_correo text := lower(btrim(coalesce(p_correo,''))); v_codigo text; v_vence timestamptz := now() + interval '7 days'; v_pf public.perfiles%rowtype;
begin
  perform routero_private.exigir_permiso(p_empresa, 'equipo:gestionar');
  if v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_correo) > 200 then raise exception 'correo invalido' using errcode = '22023'; end if;
  select * into v_pf from public.perfiles p where p.empresa_id = p_empresa and p.id = p_perfil;
  if not found then raise exception 'perfil invalido' using errcode = '22023'; end if;
  perform routero_private.exigir_no_escalar(p_empresa, v_pf);
  if (select count(*) from routero_private.invitaciones where empresa_id = p_empresa and aceptada_en is null and vence > now()) >= 50 then
    raise exception 'demasiadas invitaciones pendientes' using errcode = '22023';
  end if;
  update routero_private.invitaciones set vence = now()
    where empresa_id = p_empresa and correo = v_correo and aceptada_en is null and vence > now();
  v_codigo := upper(substr(replace(gen_random_uuid()::text,'-',''), 1, 16));
  insert into routero_private.invitaciones(empresa_id, correo, rol, perfil_id, token_hash, vence)
    values (p_empresa, v_correo, v_pf.plantilla, v_pf.id, encode(sha256(convert_to(v_codigo,'utf8')),'hex'), v_vence);
  return jsonb_build_object('codigo', v_codigo, 'correo', v_correo, 'rol', v_pf.plantilla, 'perfil_id', v_pf.id, 'perfil', v_pf.nombre, 'vence', v_vence);
end $$;
-- compatibilidad: invitar por rol de plantilla
create or replace function routero_private.invitar(p_empresa uuid, p_correo text, p_rol text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_pf uuid;
begin
  perform routero_private.exigir_permiso(p_empresa, 'equipo:gestionar');
  select p.id into v_pf from public.perfiles p where p.empresa_id = p_empresa and p.plantilla = p_rol;
  if p_rol is null or v_pf is null then raise exception 'rol invalido' using errcode = '22023'; end if;
  return routero_private.invitar_perfil(p_empresa, p_correo, v_pf);
end $$;

create or replace function routero_private.aceptar_invitacion(p_codigo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid(); v_correo text; v_confirmado timestamptz; v_inv routero_private.invitaciones%rowtype; v_rol text;
  v_codigo text := upper(regexp_replace(coalesce(p_codigo,''), '[^A-Za-z0-9]', '', 'g'));
begin
  if v_usuario is null then raise exception 'sin sesion' using errcode = '42501'; end if;
  select lower(btrim(email)), email_confirmed_at into v_correo, v_confirmado from auth.users where id = v_usuario;
  select * into v_inv from routero_private.invitaciones
    where token_hash = encode(sha256(convert_to(v_codigo,'utf8')),'hex') for update;
  if not found or v_inv.aceptada_en is not null or v_inv.vence <= now() or v_inv.correo is distinct from v_correo or v_inv.perfil_id is null then
    raise exception 'invitacion invalida' using errcode = '22023';     -- un solo mensaje: no revela cuál falló
  end if;
  -- hallazgo 12: solo una cuenta con el correo confirmado puede usar la invitación (si no, cualquiera que registre ese correo entraría)
  if v_confirmado is null then raise exception 'correo sin confirmar' using errcode = '22023'; end if;
  select p.plantilla into v_rol from public.perfiles p where p.empresa_id = v_inv.empresa_id and p.id = v_inv.perfil_id;
  insert into public.membresias(empresa_id, usuario_id, rol, perfil_id, activa) values (v_inv.empresa_id, v_usuario, v_rol, v_inv.perfil_id, true)
    on conflict (empresa_id, usuario_id) do update set rol = excluded.rol, perfil_id = excluded.perfil_id, activa = true;
  update routero_private.invitaciones set aceptada_en = now() where empresa_id = v_inv.empresa_id and id = v_inv.id;
  return jsonb_build_object('empresa_id', v_inv.empresa_id, 'rol', v_rol, 'perfil_id', v_inv.perfil_id);
end $$;

create or replace function routero_private.equipo(p_empresa uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform routero_private.exigir_permiso(p_empresa, 'equipo:gestionar');
  return jsonb_build_object(
    'miembros', coalesce((select jsonb_agg(jsonb_build_object('usuario_id', m.usuario_id, 'correo', u.email, 'rol', m.rol, 'perfil_id', m.perfil_id,
                                                              'perfil', p.nombre, 'activa', m.activa) order by u.email)
                          from public.membresias m join auth.users u on u.id = m.usuario_id
                          join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id where m.empresa_id = p_empresa), '[]'),
    'invitaciones', coalesce((select jsonb_agg(jsonb_build_object('correo', i.correo, 'rol', i.rol, 'perfil_id', i.perfil_id, 'perfil', p.nombre, 'vence', i.vence) order by i.vence)
                              from routero_private.invitaciones i left join public.perfiles p on p.empresa_id = i.empresa_id and p.id = i.perfil_id
                              where i.empresa_id = p_empresa and i.aceptada_en is null and i.vence > now()), '[]'));
end $$;

create function routero_private.asignar_perfil(p_empresa uuid, p_usuario uuid, p_perfil uuid, p_activa boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_pf public.perfiles%rowtype;
begin
  perform routero_private.exigir_permiso(p_empresa, 'equipo:gestionar');
  if p_perfil is null or p_activa is null then raise exception 'datos invalidos' using errcode = '22023'; end if;
  select * into v_pf from public.perfiles p where p.empresa_id = p_empresa and p.id = p_perfil;
  if not found then raise exception 'perfil invalido' using errcode = '22023'; end if;
  perform routero_private.exigir_no_escalar(p_empresa, v_pf);
  perform routero_private.bloquear_senal(p_empresa);
  update public.membresias set perfil_id = v_pf.id, rol = v_pf.plantilla, activa = p_activa where empresa_id = p_empresa and usuario_id = p_usuario;
  if not found then raise exception 'no es miembro' using errcode = '22023'; end if;   -- los disparadores protegen la gestión
  return jsonb_build_object('estado', 'aplicada');
end $$;
-- compatibilidad: cambiar por rol de plantilla
create or replace function routero_private.cambiar_miembro(p_empresa uuid, p_usuario uuid, p_rol text, p_activa boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_pf uuid;
begin
  perform routero_private.exigir_permiso(p_empresa, 'equipo:gestionar');
  select p.id into v_pf from public.perfiles p where p.empresa_id = p_empresa and p.plantilla = p_rol;
  if p_rol is null or v_pf is null or p_activa is null then raise exception 'datos invalidos' using errcode = '22023'; end if;
  return routero_private.asignar_perfil(p_empresa, p_usuario, v_pf, p_activa);
end $$;

create or replace function routero_private.guardar_marca(p_empresa uuid, p_marca jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform routero_private.exigir_permiso(p_empresa, 'config:empresa');
  if jsonb_typeof(p_marca) is distinct from 'object' or length(p_marca::text) > 300000
     or p_marca - array['nombre','nombreCorto','eslogan','logo','colorPrincipal','colorAcento','telefono','email','sitioWeb','ciudad','estado','logoEnRecibo'] <> '{}' then
    raise exception 'marca invalida' using errcode = '22023';
  end if;
  update public.empresas set marca = p_marca, nombre = coalesce(nullif(btrim(p_marca->>'nombre'),''), nombre) where id = p_empresa;
  return jsonb_build_object('estado', 'aplicada');
end $$;

-- Perfiles: lista (con cuántas personas e invitaciones los usan), guardar (alta/edición) y eliminar
create function routero_private.perfiles_listar(p_empresa uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform routero_private.exigir_alguno(p_empresa, array['perfiles:editar','equipo:gestionar']);
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'version', p.version, 'nombre', p.nombre, 'color', p.color, 'permisos', to_jsonb(p.permisos),
      'alcance_ventas', p.alcance_ventas, 'pantalla_inicial', p.pantalla_inicial, 'plantilla', p.plantilla,
      'en_uso', (select count(*) from public.membresias m where m.empresa_id = p.empresa_id and m.perfil_id = p.id)
              + (select count(*) from routero_private.invitaciones i where i.empresa_id = p.empresa_id and i.perfil_id = p.id and i.aceptada_en is null and i.vence > now()))
      order by coalesce(array_position(array['dueno','despacho','vendedor','chofer'], p.plantilla), 9), lower(p.nombre))
    from public.perfiles p where p.empresa_id = p_empresa), '[]');
end $$;

create function routero_private.perfil_guardar(p_empresa uuid, p_perfil jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid; v_ver bigint; v_nombre text; v_color text; v_alc text; v_pant text; v_perms text[]; v_x jsonb; v_nuevo boolean; v_version integer; v_revision bigint;
begin
  perform routero_private.exigir_permiso(p_empresa, 'perfiles:editar');
  if jsonb_typeof(p_perfil) is distinct from 'object' or p_perfil - array['id','version','nombre','color','permisos','alcance_ventas','pantalla_inicial'] <> '{}' then
    raise exception 'perfil invalido' using errcode = '22023';
  end if;
  v_id := routero_private.v_uuid(p_perfil, 'id', false);
  v_nuevo := v_id is null or not exists (select 1 from public.perfiles p where p.empresa_id = p_empresa and p.id = v_id);
  v_nombre := btrim(coalesce(routero_private.v_texto(p_perfil, 'nombre', 40), ''));
  if v_nombre = '' then raise exception 'campo invalido: nombre' using errcode = '22023'; end if;
  v_color := coalesce(routero_private.v_texto(p_perfil, 'color', 7), '#4b5563');
  if v_color !~ '^#[0-9a-fA-F]{6}$' then raise exception 'campo invalido: color' using errcode = '22023'; end if;
  v_alc := coalesce(routero_private.v_texto(p_perfil, 'alcance_ventas', 20), 'propias_dia');
  if v_alc not in ('propias_dia','propias','todas') then raise exception 'campo invalido: alcance_ventas' using errcode = '22023'; end if;
  if jsonb_typeof(p_perfil -> 'permisos') is distinct from 'array' then raise exception 'campo invalido: permisos' using errcode = '22023'; end if;
  v_perms := '{}';
  for v_x in select * from jsonb_array_elements(p_perfil -> 'permisos') loop
    if jsonb_typeof(v_x) <> 'string' or not exists (select 1 from routero_private.permisos_catalogo c where c.clave = v_x #>> '{}') then
      raise exception 'permiso desconocido' using errcode = '22023';
    end if;
    if not ((v_x #>> '{}') = any (v_perms)) then v_perms := v_perms || (v_x #>> '{}'); end if;
  end loop;
  v_pant := coalesce(routero_private.v_texto(p_perfil, 'pantalla_inicial', 40), 'inicio');
  if v_pant not in ('inicio','pos','ventas','clientes','catalogo','inventario','entregas','entregas/chofer','pagos','config','pedidos-hoja')
     or not (('ver:' || split_part(v_pant, '/', 1)) = any (v_perms)) then
    raise exception 'campo invalido: pantalla_inicial' using errcode = '22023';
  end if;
  perform routero_private.bloquear_senal(p_empresa);
  begin
    if v_nuevo then
      insert into public.perfiles(empresa_id, id, nombre, color, permisos, alcance_ventas, pantalla_inicial)
        values (p_empresa, coalesce(v_id, gen_random_uuid()), v_nombre, v_color, v_perms, v_alc, v_pant) returning id, version into v_id, v_version;
    else
      v_ver := routero_private.v_entero(p_perfil, 'version', 1, 1000000000);
      update public.perfiles set nombre = v_nombre, color = v_color, permisos = v_perms, alcance_ventas = v_alc, pantalla_inicial = v_pant, version = version + 1
        where empresa_id = p_empresa and id = v_id and version = v_ver returning version into v_version;
      if v_version is null then return jsonb_build_object('estado', 'conflicto'); end if;
    end if;
  exception when unique_violation then raise exception 'ya hay un perfil con ese nombre' using errcode = '22023';
  end;
  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  return jsonb_build_object('estado', 'aplicada', 'perfil_id', v_id, 'version', v_version, 'revision', v_revision);
end $$;

create function routero_private.perfil_eliminar(p_empresa uuid, p_perfil uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform routero_private.exigir_permiso(p_empresa, 'perfiles:editar');
  perform routero_private.bloquear_senal(p_empresa);
  if not exists (select 1 from public.perfiles p where p.empresa_id = p_empresa and p.id = p_perfil) then raise exception 'perfil invalido' using errcode = '22023'; end if;
  if exists (select 1 from public.membresias m where m.empresa_id = p_empresa and m.perfil_id = p_perfil)
     or exists (select 1 from routero_private.invitaciones i where i.empresa_id = p_empresa and i.perfil_id = p_perfil and i.aceptada_en is null and i.vence > now()) then
    raise exception 'perfil en uso' using errcode = '22023';
  end if;
  delete from public.perfiles where empresa_id = p_empresa and id = p_perfil;
  perform routero_private.siguiente_revision(p_empresa);
  return jsonb_build_object('estado', 'aplicada');
end $$;
revoke all on function routero_private.invitar_perfil(uuid,text,uuid), routero_private.asignar_perfil(uuid,uuid,uuid,boolean),
  routero_private.perfiles_listar(uuid), routero_private.perfil_guardar(uuid,jsonb), routero_private.perfil_eliminar(uuid,uuid) from public;
grant execute on function routero_private.invitar_perfil(uuid,text,uuid), routero_private.asignar_perfil(uuid,uuid,uuid,boolean),
  routero_private.perfiles_listar(uuid), routero_private.perfil_guardar(uuid,jsonb), routero_private.perfil_eliminar(uuid,uuid) to authenticated;

create function public.routero_invitar_perfil(p_empresa uuid, p_correo text, p_perfil uuid) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.invitar_perfil(p_empresa,p_correo,p_perfil) $$;
create function public.routero_asignar_perfil(p_empresa uuid, p_usuario uuid, p_perfil uuid, p_activa boolean) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.asignar_perfil(p_empresa,p_usuario,p_perfil,p_activa) $$;
create function public.routero_perfiles(p_empresa uuid) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.perfiles_listar(p_empresa) $$;
create function public.routero_perfil_guardar(p_empresa uuid, p_perfil jsonb) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.perfil_guardar(p_empresa,p_perfil) $$;
create function public.routero_perfil_eliminar(p_empresa uuid, p_perfil uuid) returns jsonb language sql security invoker set search_path = '' as $$ select routero_private.perfil_eliminar(p_empresa,p_perfil) $$;
revoke all on function public.routero_invitar_perfil(uuid,text,uuid), public.routero_asignar_perfil(uuid,uuid,uuid,boolean), public.routero_perfiles(uuid),
  public.routero_perfil_guardar(uuid,jsonb), public.routero_perfil_eliminar(uuid,uuid) from public, anon;
grant execute on function public.routero_invitar_perfil(uuid,text,uuid), public.routero_asignar_perfil(uuid,uuid,uuid,boolean), public.routero_perfiles(uuid),
  public.routero_perfil_guardar(uuid,jsonb), public.routero_perfil_eliminar(uuid,uuid) to authenticated;

-- Mis membresías con perfil (el cliente cachea sus permisos) y las opciones de empresa
create or replace function public.routero_mis_membresias() returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('empresa_id', e.id, 'empresa', e.nombre, 'rol', coalesce(m.rol, 'personalizado'), 'marca', e.marca,
    'perfil', jsonb_build_object('id', p.id, 'nombre', p.nombre, 'color', p.color, 'permisos', to_jsonb(p.permisos), 'alcance_ventas', p.alcance_ventas,
                                 'pantalla_inicial', p.pantalla_inicial, 'version', p.version)) order by e.nombre), '[]'::jsonb)
  from public.membresias m join public.empresas e on e.id = m.empresa_id
  join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
  where m.usuario_id = (select auth.uid()) and m.activa
$$;

-- ===========================================================================
-- 11. Hallazgos de la revisión que no son de permisos
-- ===========================================================================
-- Hallazgo 7: precio de lista y precio usado, para auditoría; la venta queda marcada si se vendió bajo la lista (o con descuento)
alter table public.ventas add column bajo_lista boolean not null default false;
alter table public.lineas_venta add column precio_lista_centavos bigint check (precio_lista_centavos >= 0),
                                add column bajo_lista boolean not null default false;
create index on public.ventas (empresa_id, creada_en desc) where bajo_lista;

-- Hallazgo 9: una venta está en una sola parada PENDIENTE. Si ya había duplicados (datos viejos) los sobrantes pasan a incidencia.
update public.paradas set estado = 'incidencia', version = version + 1, datos = datos || '{"motivo":"venta duplicada en otra ruta"}'
  where (empresa_id, id) in (select x.empresa_id, x.id from (
          select q.empresa_id, q.id, row_number() over (partition by q.empresa_id, q.venta_id order by q.revision, q.id) as rn
          from public.paradas q where q.estado = 'pendiente') x where x.rn > 1);
create unique index paradas_venta_pendiente_unica on public.paradas (empresa_id, venta_id) where estado = 'pendiente';

-- Hallazgo 10: v2 sobre una base v1 con datos dejaba subtotal/total/pagado en 0. Se recalculan (idempotente: solo toca ventas en 0).
update public.ventas v set
    subtotal_centavos = s.sub,
    total_centavos = greatest(s.sub - v.descuento_centavos + v.cargos_centavos, 0),
    pagado_centavos = least(coalesce(pg.pag, 0), greatest(s.sub - v.descuento_centavos + v.cargos_centavos, 0))
  from (select l.empresa_id, l.venta_id, sum(l.cantidad * l.precio_centavos) as sub from public.lineas_venta l group by l.empresa_id, l.venta_id) s
  left join (select p.empresa_id, p.venta_id, sum(p.monto_centavos) as pag from public.pagos p where p.estado = 'vigente' group by p.empresa_id, p.venta_id) pg
    on pg.empresa_id = s.empresa_id and pg.venta_id = s.venta_id
  where s.empresa_id = v.empresa_id and s.venta_id = v.id and v.total_centavos = 0 and v.subtotal_centavos = 0 and s.sub > 0;

-- Hallazgo 11: ninguna tabla ni secuencia de routero_private es accesible para anon/authenticated/public (revoke explícito,
-- no depender de que nadie les haya dado permisos) y las funciones internas no son ejecutables por public/anon.
revoke all on all tables in schema routero_private from public, anon, authenticated;
revoke all on all sequences in schema routero_private from public, anon, authenticated;
revoke all on all functions in schema routero_private from public, anon;
alter default privileges in schema routero_private revoke all on tables from public, anon, authenticated;
alter default privileges in schema routero_private revoke all on sequences from public, anon, authenticated;
alter default privileges in schema routero_private revoke all on functions from public, anon;

-- Hallazgo 13: llaves a auth.users sin ON DELETE. Decisión: lo que solo registra "quién lo hizo" (autor de la venta, del cobro,
-- del movimiento, de la anulación, de la operación, de la auditoría, creador de la empresa) pasa a NULL al borrar al usuario y
-- la historia se conserva. membresias.usuario_id y rutas.chofer_id NO se borran en cascada: a una persona se le da de baja
-- (activa = false); borrar su cuenta de Auth con membresía activa sigue bloqueado a propósito.
do $$
declare r record;
begin
  for r in select * from (values ('public','ventas','creada_por'),('public','ventas','anulada_por'),('public','pagos','usuario_id'),
      ('public','pagos','anulado_por'),('public','movimientos','usuario_id'),('routero_private','operaciones_aplicadas','usuario_id'),
      ('routero_private','auditoria','usuario_id')) as t(esquema, tabla, columna) loop
    execute format('alter table %I.%I alter column %I drop not null', r.esquema, r.tabla, r.columna);
    perform 1;
    declare c record;
    begin
      for c in select con.conname from pg_constraint con join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
               where con.contype = 'f' and con.conrelid = format('%I.%I', r.esquema, r.tabla)::regclass and a.attname = r.columna
                 and con.confrelid = 'auth.users'::regclass loop
        execute format('alter table %I.%I drop constraint %I', r.esquema, r.tabla, c.conname);
      end loop;
    end;
    execute format('alter table %I.%I add foreign key (%I) references auth.users(id) on delete set null', r.esquema, r.tabla, r.columna);
  end loop;
end $$;

-- exigir_rol ya no lo llama nadie: las comprobaciones son por permiso
drop function routero_private.exigir_rol(uuid, text[]);

commit;
