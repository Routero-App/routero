-- Routero: consolidated database schema (Supabase / PostgreSQL).
-- Final state of the former 40 migrations 20261113000100 .. 20261125000500 (the last one keeps its version number on purpose,
-- so projects that already applied it see this as the same migration). One definition per object, in final form.
-- Needs Supabase's own roles (postgres, anon, authenticated, service_role) and schemas auth / storage; nothing else.
-- Layout: 1 schemas and default privileges | 2 tables | 3 indexes and comments | 4 reference data | 5 functions
--         6 triggers | 7 row level security and policies | 8 privileges | 9 realtime publication.
-- Proof of equivalence with the 40 migrations: supabase/pruebas/verificar_esquema.sh

begin;
set local check_function_bodies = false;   -- functions are created after the tables, but may call each other in any order

-- ===== 1. Schemas and default privileges =====
create schema lp_private;       -- pilot app internals (sync, numbering, sheets inbox)
create schema routero_private;  -- Routero internals: never exposed to anon/authenticated tables or functions directly
revoke all on schema lp_private from public, anon, authenticated;
revoke all on schema routero_private from public;
grant usage on schema routero_private to authenticated, service_role;
-- New objects in routero_private start closed (explicit grants below).
alter default privileges in schema routero_private revoke all on tables from public, anon, authenticated;
alter default privileges in schema routero_private revoke all on sequences from public, anon, authenticated;
alter default privileges in schema routero_private revoke all on functions from public, anon;

-- ===== 2. Tables (foreign keys inline; the lp_private tables reference auth.users) =====

-- ---- lp_private: pilot app
create table lp_private.applied (
  operation_id uuid not null,
  user_id uuid not null,
  revision integer not null,
  constraint applied_pkey PRIMARY KEY (operation_id)
);
-- Numeración compartida: cada iPad reserva bloques de tickets y recibos en el servidor.
-- Así dos iPads nunca emiten el mismo número, aunque trabajen sin conexión.
create table lp_private.counters (
  tipo text not null,
  siguiente integer not null,
  constraint counters_pkey PRIMARY KEY (tipo),
  constraint counters_siguiente_check CHECK ((siguiente > 0)),
  constraint counters_tipo_check CHECK ((tipo = ANY (ARRAY['ticket'::text, 'recibo'::text])))
);
create table lp_private.devices (
  user_id uuid not null,
  label text not null,
  enabled boolean default true not null,
  constraint devices_pkey PRIMARY KEY (user_id),
  constraint devices_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
-- Worker uses a server-side PostgreSQL connection. The browser cannot read this queue.
create table lp_private.google_outbox (
  kind text not null,
  entity_id text not null,
  revision integer not null,
  payload jsonb not null,
  completed_at timestamp with time zone,
  drive_file_id text,
  constraint google_outbox_pkey PRIMARY KEY (kind, entity_id),
  constraint google_outbox_kind_check CHECK ((kind = ANY (ARRAY['drive_receipt'::text, 'sheet_last_order'::text])))
);
create table lp_private.reservas (
  id bigint generated always as identity not null,
  user_id uuid not null,
  tipo text not null,
  desde integer not null,
  hasta integer not null,
  creado timestamp with time zone default now() not null,
  constraint reservas_pkey PRIMARY KEY (id)
);
create table lp_private.sheet_orders (
  id text not null,
  client_id text not null,
  order_date date not null,
  boxes integer,
  sale_id text,
  constraint sheet_orders_pkey PRIMARY KEY (id),
  constraint sheet_orders_boxes_check CHECK ((boxes > 0)),
  constraint sheet_orders_client_id_check CHECK ((client_id <> 'CL-0000'::text))
);
create table lp_private.snapshot (
  singleton boolean default true not null,
  revision integer default 0 not null,
  data jsonb,
  constraint snapshot_pkey PRIMARY KEY (singleton),
  constraint snapshot_singleton_check CHECK (singleton)
);

-- ---- public: exposed through RLS (read only for authenticated; writes go through RPCs)
create table public.empresas (
  id uuid default gen_random_uuid() not null,
  nombre text not null,
  marca jsonb default '{}'::jsonb not null,
  creada_en timestamp with time zone default now() not null,
  creador_id uuid,
  personalizacion jsonb default '{}'::jsonb not null,
  personalizacion_version integer default 0 not null,
  constraint empresas_pkey PRIMARY KEY (id),
  constraint empresas_marca_check CHECK ((jsonb_typeof(marca) = 'object'::text)),
  constraint empresas_nombre_check CHECK ((btrim(nombre) <> ''::text)),
  constraint empresas_personalizacion_check CHECK (((jsonb_typeof(personalizacion) = 'object'::text) AND (length((personalizacion)::text) <= 20000))),
  constraint empresas_creador_id_fkey FOREIGN KEY (creador_id) REFERENCES auth.users(id) ON DELETE SET NULL
);
-- ===========================================================================
create table public.bases (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  revision bigint default 0 not null,
  constraint bases_pkey PRIMARY KEY (id),
  constraint bases_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint bases_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint bases_version_check CHECK ((version > 0)),
  constraint bases_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE
);
create table public.camiones (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  revision bigint default 0 not null,
  constraint camiones_pkey PRIMARY KEY (id),
  constraint camiones_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint camiones_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint camiones_version_check CHECK ((version > 0)),
  constraint camiones_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
);
create table public.clientes (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  revision bigint default 0 not null,
  constraint clientes_pkey PRIMARY KEY (id),
  constraint clientes_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint clientes_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint clientes_version_check CHECK ((version > 0)),
  constraint clientes_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
);
create table public.config (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  revision bigint default 0 not null,
  constraint config_pkey PRIMARY KEY (id),
  constraint config_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint config_check CHECK ((id = empresa_id)),
  constraint config_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint config_version_check CHECK ((version > 0)),
  constraint config_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
);
create table public.legal_documentos (
  id text not null,
  tipo text not null,
  version text not null,
  contenido text not null,
  sha256 text not null,
  borrador boolean default true not null,
  creado_en timestamp with time zone default now() not null,
  constraint legal_documentos_pkey PRIMARY KEY (id),
  constraint legal_documentos_sha256_check CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text)),
  constraint legal_documentos_tipo_check CHECK ((tipo = ANY (ARRAY['terminos'::text, 'privacidad'::text, 'cookies'::text, 'reembolsos'::text])))
);
create table public.legal_aceptaciones (
  id uuid not null,
  usuario_id uuid not null,
  empresa_id uuid,
  contexto text not null,
  terminos_id text not null,
  privacidad_id text not null,
  documentos jsonb not null,
  acepto_terminos boolean not null,
  reconocio_privacidad boolean not null,
  metodo text default 'dos_casillas_separadas_v1'::text not null,
  fecha_servidor timestamp with time zone default clock_timestamp() not null,
  ocurrida_cliente timestamp with time zone,
  correo_confirmado boolean not null,
  documentos_vigentes_al_recibir boolean not null,
  origen text not null,
  constraint legal_aceptaciones_pkey PRIMARY KEY (id),
  constraint legal_aceptaciones_acepto_terminos_check CHECK (acepto_terminos),
  constraint legal_aceptaciones_contexto_check CHECK ((contexto = ANY (ARRAY['login'::text, 'registro'::text, 'invitacion'::text, 'empresa'::text, 'sesion'::text, 'cliente_guardar'::text, 'equipo_invitar'::text]))),
  constraint legal_aceptaciones_metodo_check CHECK ((metodo = 'dos_casillas_separadas_v1'::text)),
  constraint legal_aceptaciones_origen_check CHECK ((origen = ANY (ARRAY['alta_auth'::text, 'formulario'::text]))),
  constraint legal_aceptaciones_reconocio_privacidad_check CHECK (reconocio_privacidad),
  constraint legal_aceptaciones_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE SET NULL,
  constraint legal_aceptaciones_privacidad_id_fkey FOREIGN KEY (privacidad_id) REFERENCES public.legal_documentos(id),
  constraint legal_aceptaciones_terminos_id_fkey FOREIGN KEY (terminos_id) REFERENCES public.legal_documentos(id)
);
-- Realtime only carries the revision. The business data stays behind the RPC.
create table public.lp_sync_signal (
  singleton boolean default true not null,
  revision integer default 0 not null,
  constraint lp_sync_signal_pkey PRIMARY KEY (singleton),
  constraint lp_sync_signal_singleton_check CHECK (singleton)
);
-- ===========================================================================
create table public.perfiles (
  empresa_id uuid not null,
  id uuid default gen_random_uuid() not null,
  version integer default 1 not null,
  nombre text not null,
  color text default '#4b5563'::text not null,
  permisos text[] default '{}'::text[] not null,
  alcance_ventas text default 'propias_dia'::text not null,
  pantalla_inicial text default 'inicio'::text not null,
  plantilla text,
  revision bigint default 0 not null,
  constraint perfiles_pkey PRIMARY KEY (id),
  constraint perfiles_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint perfiles_alcance_ventas_check CHECK ((alcance_ventas = ANY (ARRAY['propias_dia'::text, 'propias'::text, 'todas'::text]))),
  constraint perfiles_color_check CHECK ((color ~ '^#[0-9a-fA-F]{6}$'::text)),
  constraint perfiles_nombre_check CHECK (((length(btrim(nombre)) >= 1) AND (length(btrim(nombre)) <= 40))),
  constraint perfiles_pantalla_inicial_check CHECK (((length(pantalla_inicial) >= 1) AND (length(pantalla_inicial) <= 40))),
  constraint perfiles_plantilla_check CHECK ((plantilla = ANY (ARRAY['dueno'::text, 'despacho'::text, 'vendedor'::text, 'chofer'::text]))),
  constraint perfiles_version_check CHECK ((version > 0)),
  constraint perfiles_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
);
create table public.membresias (
  empresa_id uuid not null,
  usuario_id uuid not null,
  rol text,
  activa boolean default true not null,
  perfil_id uuid not null,
  constraint membresias_pkey PRIMARY KEY (empresa_id, usuario_id),
  constraint membresias_rol_check CHECK ((rol = ANY (ARRAY['dueno'::text, 'despacho'::text, 'vendedor'::text, 'chofer'::text]))),
  constraint membresias_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id),
  constraint membresias_empresa_id_perfil_id_fkey FOREIGN KEY (empresa_id, perfil_id) REFERENCES public.perfiles(empresa_id, id),
  constraint membresias_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES auth.users(id)
);
create table public.productos (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  revision bigint default 0 not null,
  constraint productos_pkey PRIMARY KEY (id),
  constraint productos_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint productos_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint productos_version_check CHECK ((version > 0)),
  constraint productos_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
);
create table public.routero_senal (
  empresa_id uuid not null,
  revision bigint default 0 not null,
  constraint routero_senal_pkey PRIMARY KEY (empresa_id),
  constraint routero_senal_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
);
create table public.rutas (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  camion_id uuid not null,
  chofer_id uuid,
  fecha date not null,
  revision bigint default 0 not null,
  constraint rutas_pkey PRIMARY KEY (id),
  constraint rutas_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint rutas_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint rutas_version_check CHECK ((version > 0)),
  constraint rutas_chofer_id_fkey FOREIGN KEY (chofer_id) REFERENCES auth.users(id) ON DELETE SET NULL,
  constraint rutas_empresa_id_camion_id_fkey FOREIGN KEY (empresa_id, camion_id) REFERENCES public.camiones(empresa_id, id),
  constraint rutas_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
);
create table public.variantes (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  producto_id uuid not null,
  revision bigint default 0 not null,
  precio_centavos bigint,
  activo boolean default true not null,
  constraint variantes_pkey PRIMARY KEY (id),
  constraint variantes_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint variantes_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint variantes_precio_centavos_check CHECK ((precio_centavos >= 0)),
  constraint variantes_version_check CHECK ((version > 0)),
  constraint variantes_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id),
  constraint variantes_empresa_id_producto_id_fkey FOREIGN KEY (empresa_id, producto_id) REFERENCES public.productos(empresa_id, id)
);
create table public.ventas (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  cliente_id uuid not null,
  ticket bigint,
  estado text default 'activa'::text not null,
  subtotal_centavos bigint default 0 not null,
  descuento_centavos bigint default 0 not null,
  cargos_centavos bigint default 0 not null,
  total_centavos bigint default 0 not null,
  pagado_centavos bigint default 0 not null,
  creada_por uuid,
  creada_en timestamp with time zone default now() not null,
  anulada_en timestamp with time zone,
  anulada_por uuid,
  motivo_anulacion text,
  revision bigint default 0 not null,
  bajo_lista boolean default false not null,
  constraint ventas_pkey PRIMARY KEY (id),
  constraint ventas_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint ventas_ticket_unico UNIQUE (empresa_id, ticket),
  constraint ventas_cargos_centavos_check CHECK ((cargos_centavos >= 0)),
  constraint ventas_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint ventas_descuento_centavos_check CHECK ((descuento_centavos >= 0)),
  constraint ventas_estado_check CHECK ((estado = ANY (ARRAY['activa'::text, 'anulada'::text]))),
  constraint ventas_pagado_valido CHECK (((pagado_centavos >= 0) AND (pagado_centavos <= total_centavos))),
  constraint ventas_subtotal_centavos_check CHECK ((subtotal_centavos >= 0)),
  constraint ventas_ticket_check CHECK ((ticket > 0)),
  constraint ventas_total_centavos_check CHECK ((total_centavos >= 0)),
  constraint ventas_version_check CHECK ((version > 0)),
  constraint ventas_anulada_por_fkey FOREIGN KEY (anulada_por) REFERENCES auth.users(id) ON DELETE SET NULL,
  constraint ventas_creada_por_fkey FOREIGN KEY (creada_por) REFERENCES auth.users(id) ON DELETE SET NULL,
  constraint ventas_empresa_id_cliente_id_fkey FOREIGN KEY (empresa_id, cliente_id) REFERENCES public.clientes(empresa_id, id),
  constraint ventas_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
);
create table public.lineas_venta (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  venta_id uuid not null,
  variante_id uuid not null,
  cantidad integer not null,
  precio_centavos bigint not null,
  revision bigint default 0 not null,
  precio_lista_centavos bigint,
  bajo_lista boolean default false not null,
  constraint lineas_venta_pkey PRIMARY KEY (id),
  constraint lineas_venta_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint lineas_venta_cantidad_check CHECK ((cantidad > 0)),
  constraint lineas_venta_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint lineas_venta_precio_centavos_check CHECK ((precio_centavos >= 0)),
  constraint lineas_venta_precio_lista_centavos_check CHECK ((precio_lista_centavos >= 0)),
  constraint lineas_venta_version_check CHECK ((version > 0)),
  constraint lineas_venta_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id),
  constraint lineas_venta_empresa_id_variante_id_fkey FOREIGN KEY (empresa_id, variante_id) REFERENCES public.variantes(empresa_id, id),
  constraint lineas_venta_empresa_id_venta_id_fkey FOREIGN KEY (empresa_id, venta_id) REFERENCES public.ventas(empresa_id, id)
);
create table public.movimientos (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  variante_id uuid not null,
  unidades integer not null,
  tipo text,
  venta_id uuid,
  revierte_id uuid,
  usuario_id uuid,
  creado_en timestamp with time zone default now() not null,
  revision bigint default 0 not null,
  constraint movimientos_pkey PRIMARY KEY (id),
  constraint movimientos_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint movimientos_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint movimientos_tipo_check CHECK ((tipo = ANY (ARRAY['venta'::text, 'anulacion'::text, 'entrada'::text, 'ajuste'::text, 'devolucion'::text]))),
  constraint movimientos_unidades_check CHECK ((unidades <> 0)),
  constraint movimientos_version_check CHECK ((version > 0)),
  constraint movimientos_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id),
  constraint movimientos_empresa_id_revierte_id_fkey FOREIGN KEY (empresa_id, revierte_id) REFERENCES public.movimientos(empresa_id, id),
  constraint movimientos_empresa_id_variante_id_fkey FOREIGN KEY (empresa_id, variante_id) REFERENCES public.variantes(empresa_id, id),
  constraint movimientos_empresa_id_venta_id_fkey FOREIGN KEY (empresa_id, venta_id) REFERENCES public.ventas(empresa_id, id),
  constraint movimientos_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE SET NULL
);
create table public.pagos (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  venta_id uuid not null,
  monto_centavos bigint not null,
  recibo bigint,
  estado text default 'vigente'::text not null,
  usuario_id uuid,
  creado_en timestamp with time zone default now() not null,
  anulado_en timestamp with time zone,
  anulado_por uuid,
  revision bigint default 0 not null,
  constraint pagos_pkey PRIMARY KEY (id),
  constraint pagos_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint pagos_recibo_unico UNIQUE (empresa_id, recibo),
  constraint pagos_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint pagos_estado_check CHECK ((estado = ANY (ARRAY['vigente'::text, 'anulado'::text]))),
  constraint pagos_monto_centavos_check CHECK ((monto_centavos > 0)),
  constraint pagos_recibo_check CHECK ((recibo > 0)),
  constraint pagos_version_check CHECK ((version > 0)),
  constraint pagos_anulado_por_fkey FOREIGN KEY (anulado_por) REFERENCES auth.users(id) ON DELETE SET NULL,
  constraint pagos_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id),
  constraint pagos_empresa_id_venta_id_fkey FOREIGN KEY (empresa_id, venta_id) REFERENCES public.ventas(empresa_id, id),
  constraint pagos_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE SET NULL
);
create table public.paradas (
  empresa_id uuid not null,
  id uuid not null,
  version integer default 1 not null,
  datos jsonb default '{}'::jsonb not null,
  ruta_id uuid not null,
  venta_id uuid not null,
  orden integer not null,
  estado text default 'pendiente'::text not null,
  revision bigint default 0 not null,
  constraint paradas_pkey PRIMARY KEY (id),
  constraint paradas_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint paradas_empresa_id_ruta_id_orden_key UNIQUE (empresa_id, ruta_id, orden),
  constraint paradas_datos_check CHECK ((jsonb_typeof(datos) = 'object'::text)),
  constraint paradas_estado_check CHECK ((estado = ANY (ARRAY['pendiente'::text, 'entregada'::text, 'incidencia'::text]))),
  constraint paradas_orden_check CHECK ((orden > 0)),
  constraint paradas_version_check CHECK ((version > 0)),
  constraint paradas_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id),
  constraint paradas_empresa_id_ruta_id_fkey FOREIGN KEY (empresa_id, ruta_id) REFERENCES public.rutas(empresa_id, id),
  constraint paradas_empresa_id_venta_id_fkey FOREIGN KEY (empresa_id, venta_id) REFERENCES public.ventas(empresa_id, id)
);

-- ---- routero_private: server only
create table routero_private.auditoria (
  empresa_id uuid not null,
  id uuid default gen_random_uuid() not null,
  usuario_id uuid,
  accion text not null,
  entidad text not null,
  entidad_id uuid not null,
  motivo text,
  detalle jsonb default '{}'::jsonb not null,
  creada_en timestamp with time zone default now() not null,
  constraint auditoria_pkey PRIMARY KEY (id),
  constraint auditoria_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint auditoria_detalle_check CHECK ((jsonb_typeof(detalle) = 'object'::text)),
  constraint auditoria_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id),
  constraint auditoria_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE SET NULL
);
-- Lápidas de lo que se borra físicamente o deja de ser visible para un chofer. La revisión es única por empresa.
create table routero_private.bajas (
  empresa_id uuid not null,
  revision bigint not null,
  entidad text not null,
  id uuid not null,
  chofer_id uuid,
  solo_chofer boolean default false not null,
  constraint bajas_pkey PRIMARY KEY (empresa_id, revision),
  constraint bajas_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
);
-- Sin valor por omisión: requiere decisión administrativa de retención, documentada.
create table routero_private.borrados (
  id uuid default gen_random_uuid() not null,
  usuario_id uuid not null,
  tipo text not null,
  empresa_id uuid,
  empresas uuid[] not null,
  locales uuid[] not null,
  objetos_compartidos jsonb default '[]'::jsonb not null,
  estado text default 'pendiente'::text not null,
  creada_en timestamp with time zone default now() not null,
  finalizada_en timestamp with time zone,
  evidencia_dias integer not null,
  fundamento text not null,
  lease uuid,
  lease_hasta timestamp with time zone,
  constraint borrados_pkey PRIMARY KEY (id),
  constraint borrados_estado_check CHECK ((estado = ANY (ARRAY['pendiente'::text, 'procesando'::text, 'datos_borrados'::text, 'completo'::text]))),
  constraint borrados_tipo_check CHECK ((tipo = ANY (ARRAY['cuenta'::text, 'empresa'::text])))
);
-- ---------------------------------------------------------------------------
create table routero_private.contadores (
  empresa_id uuid not null,
  tipo text not null,
  ultimo bigint default 0 not null,
  constraint contadores_pkey PRIMARY KEY (empresa_id, tipo),
  constraint contadores_tipo_check CHECK ((tipo = ANY (ARRAY['ticket'::text, 'recibo'::text]))),
  constraint contadores_ultimo_check CHECK ((ultimo >= 0)),
  constraint contadores_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
);
create table routero_private.costos (
  empresa_id uuid not null,
  variante_id uuid not null,
  costo_centavos bigint not null,
  constraint costos_pkey PRIMARY KEY (empresa_id, variante_id),
  constraint costos_costo_centavos_check CHECK ((costo_centavos >= 0)),
  constraint costos_empresa_id_variante_id_fkey FOREIGN KEY (empresa_id, variante_id) REFERENCES public.variantes(empresa_id, id)
);
create table routero_private.evidencia_retenida (
  id uuid not null,
  evento jsonb not null,
  vence timestamp with time zone not null,
  fundamento text not null,
  constraint evidencia_retenida_pkey PRIMARY KEY (id)
);
create table routero_private.invitaciones (
  empresa_id uuid not null,
  id uuid default gen_random_uuid() not null,
  correo text not null,
  rol text,
  token_hash text not null,
  vence timestamp with time zone not null,
  aceptada_en timestamp with time zone,
  perfil_id uuid,
  invitado_por uuid,
  constraint invitaciones_pkey PRIMARY KEY (id),
  constraint invitaciones_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint invitaciones_token_hash_key UNIQUE (token_hash),
  constraint invitaciones_rol_check CHECK ((rol = ANY (ARRAY['dueno'::text, 'despacho'::text, 'vendedor'::text, 'chofer'::text]))),
  constraint invitaciones_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id),
  constraint invitaciones_empresa_id_perfil_id_fkey FOREIGN KEY (empresa_id, perfil_id) REFERENCES public.perfiles(empresa_id, id) ON DELETE SET NULL (perfil_id)
);
create table routero_private.legal_vigencia (
  unico boolean default true not null,
  habilitado boolean default false not null,
  terminos_id text,
  privacidad_id text,
  cookies_id text,
  reembolsos_id text,
  constraint legal_vigencia_pkey PRIMARY KEY (unico),
  constraint legal_vigencia_unico_check CHECK (unico),
  constraint legal_vigencia_cookies_id_fkey FOREIGN KEY (cookies_id) REFERENCES public.legal_documentos(id),
  constraint legal_vigencia_privacidad_id_fkey FOREIGN KEY (privacidad_id) REFERENCES public.legal_documentos(id),
  constraint legal_vigencia_reembolsos_id_fkey FOREIGN KEY (reembolsos_id) REFERENCES public.legal_documentos(id),
  constraint legal_vigencia_terminos_id_fkey FOREIGN KEY (terminos_id) REFERENCES public.legal_documentos(id)
);
create table routero_private.operaciones_aplicadas (
  empresa_id uuid not null,
  op_id uuid not null,
  usuario_id uuid,
  solicitud jsonb not null,
  respuesta jsonb,
  aplicada_en timestamp with time zone default now() not null,
  constraint operaciones_aplicadas_pkey PRIMARY KEY (empresa_id, op_id),
  constraint operaciones_aplicadas_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id),
  constraint operaciones_aplicadas_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE SET NULL
);
create table routero_private.operadores (
  usuario_id uuid not null,
  activo boolean default true not null,
  constraint operadores_pkey PRIMARY KEY (usuario_id),
  constraint operadores_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
-- Interruptor general del cobro en línea (una sola fila).
create table routero_private.pagos (
  id boolean default true not null,
  habilitado boolean default false not null,
  actualizado_en timestamp with time zone default now() not null,
  constraint pagos_pkey PRIMARY KEY (id),
  constraint pagos_id_check CHECK (id)
);
-- ===========================================================================
create table routero_private.permisos_catalogo (
  clave text not null,
  etiqueta text not null,
  grupo text not null,
  orden integer not null,
  constraint permisos_catalogo_pkey PRIMARY KEY (clave),
  constraint permisos_catalogo_orden_key UNIQUE (orden)
);
create table routero_private.plan_historial (
  id uuid default gen_random_uuid() not null,
  plan_id text not null,
  actor uuid,
  fecha timestamp with time zone default now() not null,
  antes jsonb,
  despues jsonb not null,
  constraint plan_historial_pkey PRIMARY KEY (id),
  constraint plan_historial_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id) ON DELETE SET NULL
);
create table routero_private.planes (
  id text not null,
  nombre text not null,
  alta_centavos bigint,
  mensual_centavos bigint,
  moneda text default 'USD'::text not null,
  usuarios integer,
  dispositivos integer,
  modulos text[] not null,
  gracia_dias integer default 0 not null,
  contacto text default ''::text not null,
  activo boolean default true not null,
  version integer default 1 not null,
  visible_en_web boolean default false not null,
  asistencia_centavos bigint,
  anual_centavos bigint,
  persona_extra_centavos bigint,
  stripe_mensual text,
  stripe_anual text,
  stripe_extra_mensual text,
  stripe_extra_anual text,
  stripe_asistencia text,
  constraint planes_pkey PRIMARY KEY (id),
  constraint planes_alta_centavos_check CHECK (((alta_centavos >= 0) AND (alta_centavos <= 100000000))),
  constraint planes_anual_centavos_check CHECK (((anual_centavos >= 0) AND (anual_centavos <= 100000000))),
  constraint planes_asistencia_centavos_check CHECK (((asistencia_centavos >= 0) AND (asistencia_centavos <= 100000000))),
  constraint planes_contacto_check CHECK ((length(contacto) <= 200)),
  constraint planes_dispositivos_check CHECK (((dispositivos >= 1) AND (dispositivos <= 100000))),
  constraint planes_gracia_dias_check CHECK (((gracia_dias >= 0) AND (gracia_dias <= 365))),
  constraint planes_id_check CHECK ((id ~ '^[a-z][a-z0-9_-]{0,39}$'::text)),
  constraint planes_mensual_centavos_check CHECK (((mensual_centavos >= 0) AND (mensual_centavos <= 100000000))),
  constraint planes_moneda_check CHECK ((moneda ~ '^[A-Z]{3}$'::text)),
  constraint planes_nombre_check CHECK (((length(btrim(nombre)) >= 1) AND (length(btrim(nombre)) <= 80))),
  constraint planes_persona_extra_centavos_check CHECK (((persona_extra_centavos >= 0) AND (persona_extra_centavos <= 100000000))),
  constraint planes_stripe_anual_check CHECK ((stripe_anual ~ '^price_[A-Za-z0-9]{1,200}$'::text)),
  constraint planes_stripe_asistencia_check CHECK ((stripe_asistencia ~ '^price_[A-Za-z0-9]{1,200}$'::text)),
  constraint planes_stripe_extra_anual_check CHECK ((stripe_extra_anual ~ '^price_[A-Za-z0-9]{1,200}$'::text)),
  constraint planes_stripe_extra_mensual_check CHECK ((stripe_extra_mensual ~ '^price_[A-Za-z0-9]{1,200}$'::text)),
  constraint planes_stripe_mensual_check CHECK ((stripe_mensual ~ '^price_[A-Za-z0-9]{1,200}$'::text)),
  constraint planes_usuarios_check CHECK (((usuarios >= 1) AND (usuarios <= 100000)))
);
create table routero_private.ofertas (
  id text not null,
  plan_id text not null,
  ciclo text default 'mensual'::text not null,
  monto_centavos integer not null,
  meses integer not null,
  stripe_precio text,
  activa boolean default false not null,
  solo_clientes_nuevos boolean default true not null,
  constraint ofertas_pkey PRIMARY KEY (id),
  constraint ofertas_check CHECK (((NOT activa) OR (stripe_precio IS NOT NULL))),
  constraint ofertas_ciclo_check CHECK ((ciclo = 'mensual'::text)),
  constraint ofertas_id_check CHECK ((id ~ '^[a-z0-9-]{1,60}$'::text)),
  constraint ofertas_meses_check CHECK (((meses >= 1) AND (meses <= 12))),
  constraint ofertas_monto_centavos_check CHECK (((monto_centavos >= 1) AND (monto_centavos <= 100000000))),
  constraint ofertas_stripe_precio_check CHECK ((stripe_precio ~ '^price_[A-Za-z0-9]{1,200}$'::text)),
  constraint ofertas_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES routero_private.planes(id)
);
-- Ledger of redemptions: hashes only (no readable e-mail). empresa_id is nulled when the business is deleted; the rows stay.
create table routero_private.ofertas_canjeadas (
  id bigint generated always as identity not null,
  oferta_id text not null,
  empresa_id uuid,
  usuario_huella text,
  correo_huella text,
  creada_en timestamp with time zone default now() not null,
  origen text default 'canje'::text not null,
  constraint ofertas_canjeadas_pkey PRIMARY KEY (id),
  constraint ofertas_canjeadas_correo_huella_check CHECK ((correo_huella ~ '^[0-9a-f]{64}$'::text)),
  constraint ofertas_canjeadas_origen_check CHECK ((origen = ANY (ARRAY['canje'::text, 'pago_previo'::text]))),
  constraint ofertas_canjeadas_usuario_huella_check CHECK ((usuario_huella ~ '^[0-9a-f]{64}$'::text)),
  constraint ofertas_canjeadas_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE SET NULL,
  constraint ofertas_canjeadas_oferta_id_fkey FOREIGN KEY (oferta_id) REFERENCES routero_private.ofertas(id)
);
create table routero_private.politica_borrado (
  unico boolean default true not null,
  evidencia_dias integer not null,
  fundamento text not null,
  constraint politica_borrado_pkey PRIMARY KEY (unico),
  constraint politica_borrado_evidencia_dias_check CHECK (((evidencia_dias >= 0) AND (evidencia_dias <= 36500))),
  constraint politica_borrado_fundamento_check CHECK (((length(btrim(fundamento)) >= 10) AND (length(btrim(fundamento)) <= 2000))),
  constraint politica_borrado_unico_check CHECK (unico)
);
create table routero_private.pruebas_usadas (
  usuario_huella text not null,
  ip_huella text,
  creada_en timestamp with time zone default now() not null,
  correo_huella text,
  constraint pruebas_usadas_pkey PRIMARY KEY (usuario_huella),
  constraint pruebas_usadas_correo_huella_check CHECK (((correo_huella IS NULL) OR (correo_huella ~ '^[0-9a-f]{64}$'::text))),
  constraint pruebas_usadas_ip_huella_check CHECK (((ip_huella IS NULL) OR (ip_huella ~ '^[0-9a-f]{64}$'::text))),
  constraint pruebas_usadas_usuario_huella_check CHECK ((usuario_huella ~ '^[0-9a-f]{64}$'::text))
);
create table routero_private.secretos (
  clave text not null,
  valor text not null,
  constraint secretos_pkey PRIMARY KEY (clave),
  constraint secretos_clave_check CHECK ((clave ~ '^[a-z][a-z0-9_]{0,59}$'::text)),
  constraint secretos_valor_check CHECK ((length(valor) >= 32))
);
-- Cada evento de Stripe se procesa una sola vez (Stripe reintenta y puede repetir).
create table routero_private.stripe_eventos (
  id text not null,
  tipo text not null,
  empresa_id uuid,
  recibido timestamp with time zone default now() not null,
  resultado jsonb,
  constraint stripe_eventos_pkey PRIMARY KEY (id),
  constraint stripe_eventos_id_check CHECK ((id ~ '^evt_[A-Za-z0-9_]{1,200}$'::text)),
  constraint stripe_eventos_tipo_check CHECK (((length(tipo) >= 1) AND (length(tipo) <= 100))),
  constraint stripe_eventos_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE
);
create table routero_private.suscripcion_dispositivos (
  empresa_id uuid not null,
  sesion uuid not null,
  usuario_id uuid not null,
  activo boolean default true not null,
  ultima_actividad timestamp with time zone default now() not null,
  constraint suscripcion_dispositivos_pkey PRIMARY KEY (empresa_id, sesion),
  constraint suscripcion_dispositivos_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE,
  constraint suscripcion_dispositivos_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
create table routero_private.suscripcion_historial (
  id uuid default gen_random_uuid() not null,
  empresa_id uuid not null,
  actor uuid,
  fecha timestamp with time zone default now() not null,
  accion text not null,
  antes jsonb,
  despues jsonb,
  motivo text not null,
  op_id uuid not null,
  solicitud jsonb,
  constraint suscripcion_historial_pkey PRIMARY KEY (id),
  constraint suscripcion_historial_empresa_id_op_id_key UNIQUE (empresa_id, op_id),
  constraint suscripcion_historial_motivo_check CHECK (((length(btrim(motivo)) >= 1) AND (length(btrim(motivo)) <= 500))),
  constraint suscripcion_historial_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id) ON DELETE SET NULL,
  constraint suscripcion_historial_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE
);
create table routero_private.suscripcion_pagos (
  empresa_id uuid not null,
  id uuid not null,
  monto_centavos bigint not null,
  moneda text not null,
  fecha timestamp with time zone not null,
  referencia text not null,
  actor uuid,
  registrado_en timestamp with time zone default now() not null,
  constraint suscripcion_pagos_pkey PRIMARY KEY (id),
  constraint suscripcion_pagos_empresa_id_id_key UNIQUE (empresa_id, id),
  constraint suscripcion_pagos_moneda_check CHECK ((moneda ~ '^[A-Z]{3}$'::text)),
  constraint suscripcion_pagos_monto_centavos_check CHECK (((monto_centavos >= 1) AND (monto_centavos <= 100000000))),
  constraint suscripcion_pagos_referencia_check CHECK (((length(btrim(referencia)) >= 1) AND (length(btrim(referencia)) <= 200))),
  constraint suscripcion_pagos_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id) ON DELETE SET NULL,
  constraint suscripcion_pagos_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE
);
create table routero_private.suscripciones (
  empresa_id uuid not null,
  plan_id text default 'prueba'::text not null,
  estado text default 'prueba'::text not null,
  inicio timestamp with time zone default now() not null,
  fin_prueba timestamp with time zone default (now() + '14 days'::interval),
  proximo_cobro timestamp with time zone,
  notas text default ''::text not null,
  version integer default 1 not null,
  actualizada_en timestamp with time zone default now() not null,
  prueba_negada text,
  stripe_cliente text,
  stripe_suscripcion text,
  ciclo text default 'mensual'::text not null,
  constraint suscripciones_pkey PRIMARY KEY (empresa_id),
  constraint suscripciones_stripe_suscripcion_key UNIQUE (stripe_suscripcion),
  constraint suscripciones_ciclo_check CHECK ((ciclo = ANY (ARRAY['mensual'::text, 'anual'::text]))),
  constraint suscripciones_estado_check CHECK ((estado = ANY (ARRAY['prueba'::text, 'activa'::text, 'vencida'::text, 'suspendida'::text, 'cancelada'::text]))),
  constraint suscripciones_notas_check CHECK ((length(notas) <= 2000)),
  constraint suscripciones_prueba_negada_check CHECK ((prueba_negada = ANY (ARRAY['cuenta'::text, 'ip'::text]))),
  constraint suscripciones_stripe_cliente_check CHECK ((stripe_cliente ~ '^cus_[A-Za-z0-9]{1,200}$'::text)),
  constraint suscripciones_stripe_suscripcion_check CHECK ((stripe_suscripcion ~ '^sub_[A-Za-z0-9]{1,200}$'::text)),
  constraint suscripciones_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE CASCADE,
  constraint suscripciones_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES routero_private.planes(id)
);

-- ===== 3. Indexes and comments =====
CREATE INDEX bases_empresa_id_revision_idx ON public.bases USING btree (empresa_id, revision);
CREATE UNIQUE INDEX borrado_cuenta_pendiente ON routero_private.borrados USING btree (usuario_id) WHERE ((tipo = 'cuenta'::text) AND (estado <> 'completo'::text));
CREATE INDEX camiones_empresa_id_revision_idx ON public.camiones USING btree (empresa_id, revision);
CREATE INDEX clientes_empresa_id_revision_idx ON public.clientes USING btree (empresa_id, revision);
CREATE INDEX config_empresa_id_revision_idx ON public.config USING btree (empresa_id, revision);
CREATE INDEX lineas_venta_empresa_id_revision_idx ON public.lineas_venta USING btree (empresa_id, revision);
CREATE INDEX membresias_empresa_id_perfil_id_idx ON public.membresias USING btree (empresa_id, perfil_id);
CREATE INDEX membresias_usuario_id_empresa_id_idx ON public.membresias USING btree (usuario_id, empresa_id) WHERE activa;
CREATE INDEX movimientos_empresa_id_revision_idx ON public.movimientos USING btree (empresa_id, revision);
CREATE INDEX movimientos_empresa_id_venta_id_idx ON public.movimientos USING btree (empresa_id, venta_id) WHERE (venta_id IS NOT NULL);
CREATE UNIQUE INDEX movimientos_una_reversion ON public.movimientos USING btree (empresa_id, revierte_id) WHERE (revierte_id IS NOT NULL);
CREATE INDEX ofertas_canjeadas_correo ON routero_private.ofertas_canjeadas USING btree (oferta_id, correo_huella) WHERE (correo_huella IS NOT NULL);
CREATE UNIQUE INDEX ofertas_canjeadas_usuario ON routero_private.ofertas_canjeadas USING btree (oferta_id, usuario_huella) WHERE (usuario_huella IS NOT NULL);
CREATE INDEX pagos_empresa_id_revision_idx ON public.pagos USING btree (empresa_id, revision);
CREATE INDEX pagos_empresa_id_venta_id_idx ON public.pagos USING btree (empresa_id, venta_id);
CREATE INDEX paradas_empresa_id_revision_idx ON public.paradas USING btree (empresa_id, revision);
CREATE UNIQUE INDEX paradas_venta_pendiente_unica ON public.paradas USING btree (empresa_id, venta_id) WHERE (estado = 'pendiente'::text);
CREATE INDEX perfiles_empresa_id_revision_idx ON public.perfiles USING btree (empresa_id, revision);
CREATE UNIQUE INDEX perfiles_nombre_unico ON public.perfiles USING btree (empresa_id, lower(btrim(nombre)));
CREATE UNIQUE INDEX perfiles_plantilla_unica ON public.perfiles USING btree (empresa_id, plantilla) WHERE (plantilla IS NOT NULL);
CREATE INDEX productos_empresa_id_revision_idx ON public.productos USING btree (empresa_id, revision);
CREATE INDEX pruebas_usadas_correo ON routero_private.pruebas_usadas USING btree (correo_huella) WHERE (correo_huella IS NOT NULL);
CREATE INDEX pruebas_usadas_ip ON routero_private.pruebas_usadas USING btree (ip_huella, creada_en) WHERE (ip_huella IS NOT NULL);
CREATE INDEX rutas_empresa_id_revision_idx ON public.rutas USING btree (empresa_id, revision);
CREATE INDEX stripe_eventos_empresa_id_recibido_idx ON routero_private.stripe_eventos USING btree (empresa_id, recibido DESC);
CREATE INDEX suscripcion_dispositivos_empresa_id_idx ON routero_private.suscripcion_dispositivos USING btree (empresa_id) WHERE activo;
CREATE INDEX suscripcion_historial_empresa_id_fecha_idx ON routero_private.suscripcion_historial USING btree (empresa_id, fecha DESC);
CREATE INDEX variantes_empresa_id_revision_idx ON public.variantes USING btree (empresa_id, revision);
CREATE INDEX ventas_empresa_id_creada_en_idx ON public.ventas USING btree (empresa_id, creada_en DESC) WHERE bajo_lista;
CREATE INDEX ventas_empresa_id_revision_idx ON public.ventas USING btree (empresa_id, revision);
COMMENT ON COLUMN public.legal_aceptaciones.usuario_id IS 'Identificador pseudonimo de Auth, conservado para evidencia. Sin FK que lo borre en cascada.';
COMMENT ON COLUMN public.legal_aceptaciones.ocurrida_cliente IS 'Hora declarada por el dispositivo. No es prueba de hora del servidor; puede llegar offline.';

-- ===== 4. Reference data (loaded before triggers exist, so nothing fires) =====
-- The generated values of the original migrations stay generated here: secrets (random salts), plan_historial.fecha/id, pagos.actualizado_en, legal_documentos.creado_en.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('routero-fotos', 'routero-fotos', false, 61440, array['image/webp','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = 61440, allowed_mime_types = excluded.allowed_mime_types;
insert into lp_private.snapshot (singleton, revision, data) values
(true,0,null);
insert into public.legal_documentos (id, tipo, version, contenido, sha256, borrador) values
('terminos-2026-11-19-borrador-1','terminos','2026-11-19-borrador-1','# Términos y condiciones / Terms of service

Versión: 2026-11-19-borrador-1. Estado: BORRADOR. No vigente para contratación ni cobros.

## Español

### Operador y alcance
Routero es un servicio de gestión comercial de ventas, clientes y despacho para negocios. Operador: [PENDIENTE: operador]. Dirección comercial y estado: [PENDIENTE: direccionComercial], [PENDIENTE: estadoOperador]. Contacto: [PENDIENTE: correoPrivacidad]. Estos datos deben completarse antes del lanzamiento comercial. La web, la PWA y las futuras aplicaciones se incluyen en este documento. La oferta inicial se dirige a negocios de Estados Unidos; no está dirigida a menores.

### Cuenta y uso autorizado
Quien abre una cuenta debe tener al menos 18 años y autoridad para actuar por el negocio. Proteja su contraseña y dé a cada persona los permisos que necesita. Use el servicio de forma lícita; no intente acceder a datos de otras empresas, vulnerar la seguridad, introducir malware ni cargar contenido sin autorización. No cargue números de Seguro Social, documentos de identidad, tarjetas bancarias completas, historiales médicos ni otros datos sensibles que Routero no requiere.

### Datos y contenido del negocio
El negocio conserva sus derechos sobre los datos, fotos, logotipos y documentos que carga. Autoriza a Routero únicamente el tratamiento necesario para prestar, proteger y dar soporte al servicio, conforme al acuerdo de tratamiento aplicable. Debe tener una base legal para los datos de sus clientes y los derechos o permisos de las imágenes. Una aceptación del empleado no demuestra el consentimiento de un cliente tercero. Routero conserva obligaciones propias de seguridad y de respuesta a solicitudes legales; estas no se trasladan íntegramente al cliente.

### Funciones, precios y pagos
Los planes y funcionalidades se comunicarán antes de contratar. No hay precios finales ni contratación de pagos habilitada en esta versión. Las estimaciones comunicadas durante el desarrollo no son una oferta vinculante. Antes de cualquier cargo se indicarán por separado acceso inicial, membresía, moneda, impuestos, frecuencia, renovación, funciones, cancelación y reembolsos. La aceptación de estos términos o de privacidad no autoriza un cobro ni una renovación. Cualquier renovación requerirá su propio consentimiento expreso informado y un mecanismo sencillo de cancelación.

### Operación y soporte
Verifique precios, impuestos, existencias y comprobantes antes de usarlos. El software no sustituye asesoría contable, tributaria o legal ni certifica documentos fiscales. Las copias de trabajo offline pueden quedar desactualizadas; revise los pendientes de sincronización. Mantenga dispositivos protegidos y respaldos autorizados. Las obligaciones de disponibilidad, soporte y conservación se definirán en la oferta comercial; no se promete funcionamiento sin interrupciones.

### Cancelación, incidencias y derechos
La aceptación de estos términos incluye las condiciones de cancelación y reembolso de la versión 2026-11-19-borrador-1, que se ofrecen por separado para consulta. El aviso de cookies de esa versión es informativo y no constituye autorización de seguimiento opcional. Puede guardar una copia de cada documento antes de aceptar.

La política de reembolsos explica el estado actual y los puntos pendientes antes de cobrar. Se informarán las consecuencias de cancelar, la exportación y los plazos de eliminación antes de contratar. Una suspensión por uso ilícito o riesgo de seguridad se limitará a lo razonablemente necesario. Nada de este documento elimina garantías, reembolsos, privacidad u otros derechos irrenunciables, ni autoriza cargos engañosos. No se establece arbitraje obligatorio ni renuncia a acciones colectivas en este borrador.

### Cambios y contacto
Las versiones se conservarán con su fecha e identificador. Los cambios relevantes se notificarán y se solicitará nueva aceptación cuando corresponda; no se considerará consentido un cargo por el simple uso continuado. La ley y foro contractuales y los datos del operador están pendientes de revisión antes de publicar. Para consultas: [PENDIENTE: correoPrivacidad].

## English

### Operator and scope
Routero provides sales, customer and dispatch management for businesses. Operator: [PENDIENTE: operador]. Business address and state: [PENDIENTE: direccionComercial], [PENDIENTE: estadoOperador]. Contact: [PENDIENTE: correoPrivacidad]. These details must be completed before commercial launch. This document covers the website, PWA and future applications. The initial offering targets US businesses and is not directed to children.

### Accounts and permitted use
Account holders must be at least 18 and authorized to act for their business. Protect credentials and grant only necessary permissions. Use the service lawfully. Do not access another business''s data, compromise security, introduce malware or upload unauthorized content. Do not upload Social Security numbers, identity documents, full payment-card details, medical records or other unnecessary sensitive information.

### Business data and content
Businesses retain their rights in uploaded data and content. They authorize only processing needed to provide, secure and support the service under the applicable processing agreement. They must have a lawful basis for customer data and sufficient image and trademark permissions. An employee''s acceptance is not a third-party customer''s consent. Routero retains its own security and legal obligations.

### Plans and payments
Plans and features will be disclosed before purchase. Final prices and payment enrollment are not enabled in this version. Development estimates are not a binding offer. Before any charge, the offer must separately explain setup access, membership, currency, taxes, frequency, renewal, features, cancellation and refunds. Terms and privacy checkboxes do not authorize charges or renewals. Recurring billing requires separate express informed consent and simple cancellation.

### Operations, cancellation and changes
Accepting these terms includes the cancellation and refund conditions in version 2026-11-19-borrador-1, available as a separate document. The cookie notice for that version is informational and does not authorize optional tracking. You may save a copy of each document before acceptance.

Verify sales, tax and inventory records. Routero does not provide legal, tax or accounting advice or certify tax documents. Offline copies may be outdated; review synchronization status and protect devices and backups. Final support, availability, export and retention terms remain to be defined. No uninterrupted-service promise is made. Security restrictions must be proportionate. Nonwaivable statutory rights remain intact. This draft imposes no mandatory arbitration or class-action waiver. Material changes will be disclosed; continued use alone does not authorize a charge. Governing law, venue and operator details require review before publication. Contact: [PENDIENTE: correoPrivacidad].
','14669ab3270f4ee4497ed617d2dbf5250457cf6f797a479a612dfa1a012a8b4e',true),
('privacidad-2026-11-19-borrador-1','privacidad','2026-11-19-borrador-1','# Política de privacidad / Privacy notice

Versión: 2026-11-19-borrador-1. BORRADOR: faltan datos del responsable, plazos y validación operativa. No se presenta como política definitiva.

## Español

### Quién trata los datos
Operador de Routero: [PENDIENTE: operador], [PENDIENTE: direccionComercial], [PENDIENTE: estadoOperador]. Correo para privacidad y soporte: [PENDIENTE: correoPrivacidad]. Routero decide el tratamiento de cuentas, seguridad, contratación y soporte. En los registros comerciales que una empresa carga, esa empresa normalmente decide los fines y Routero actúa como proveedor o encargado según el contrato y las leyes aplicables.

### Datos y finalidades
Para la cuenta se usan correo, credenciales administradas por Supabase Auth, identificador de usuario, nombre visible opcional y empresa/perfil. El nombre legal o identificación fiscal de una persona no son requisitos del registro básico. La app maneja clientes, contactos, direcciones de reparto, pedidos, ventas, abonos, rutas y contenido que el negocio decide cargar para su operación. Los campos de contacto adicionales son opcionales salvo los necesarios para identificar al cliente y contactar o entregar un pedido. Las firmas de entrega y fotos solo se usan cuando el negocio activa esas funciones.

El navegador conserva sesión, permisos, preferencias y registros offline mediante almacenamiento local, IndexedDB y cachés del service worker. Los servidores y proveedores pueden procesar datos técnicos de conexión, incluida IP, para prestar y proteger el servicio. El registro de aceptación guarda usuario autenticado, empresa si corresponde, documentos y versiones exactas, huella de su contenido, dos decisiones separadas, formulario, método y fecha del servidor. Routero no añade huella digital del dispositivo, IP ni agente de navegador a ese registro.

### Servicios y comunicaciones externas
La infraestructura actual usa Netlify para servir la web y Supabase para autenticación y datos. Las funciones de Google Sheets/Drive requieren configuración y autorización específicas. Una acción del usuario puede abrir WhatsApp, correo, impresión o mapas; esos servicios aplican sus condiciones y pueden recibir los datos que se compartan. Los enlaces de imágenes externos pueden revelar datos de conexión a su proveedor. No hay analítica publicitaria ni publicidad comportamental habilitada en esta versión. No se autoriza venta de datos, marketing ni tratamiento sensible mediante la casilla de lectura de esta política. Proveedores, contratos, regiones y transferencias deben validarse antes del lanzamiento; no se promete que todos los datos permanezcan en un estado concreto.

### Bases, seguridad y conservación
Los tratamientos necesarios se realizan para prestar el servicio solicitado, gestionar seguridad y cumplir obligaciones aplicables; un consentimiento específico se pedirá cuando la ley y la finalidad lo requieran. Se usan controles por empresa y permisos, autenticación y conexiones cifradas. Ningún sistema es infalible. Los dispositivos y respaldos requieren protección adicional del negocio. Los periodos de conservación, eliminación tras cierre, respaldos y evidencia contractual están PENDIENTES de aprobación y deben fijarse antes de publicar. No se promete borrado inmediato de todas las copias.

### Solicitudes y derechos
Solicite información, acceso, corrección, exportación o eliminación a [PENDIENTE: correoPrivacidad]. Indique la cuenta o empresa y el derecho solicitado; no envíe documentos sensibles ni contraseñas. Se verificará la identidad de forma proporcionada. Los derechos y excepciones dependen del estado, el contexto comercial o de consumidor y los umbrales legales. Si los datos los administra un negocio cliente, dirija primero la solicitud a ese negocio; Routero le asistirá conforme a sus obligaciones. Las solicitudes válidas de representantes autorizados y las apelaciones que exija la ley se atenderán por el canal publicado. No se cobrarán ni negarán derechos por no autorizar publicidad.

### Niños, señales y cambios
Routero no está dirigido a menores ni requiere fecha de nacimiento completa; la cuenta comercial se reserva a mayores de 18 años. Si se detectan datos de menores o sensibles innecesarios, se evaluará su retirada y las obligaciones aplicables. No se usan datos para publicidad dirigida, venta ni perfiles con efectos jurídicos. Se respetarán las señales de exclusión exigibles cuando exista un tratamiento al que apliquen; no hay una exclusión de publicidad que activar en esta versión porque ese tratamiento está deshabilitado. Los cambios materiales se notificarán. Las versiones previas se conservarán como evidencia.

## English

### Roles, data and purposes
Operator: [PENDIENTE: operador], [PENDIENTE: direccionComercial], [PENDIENTE: estadoOperador]. Privacy/support: [PENDIENTE: correoPrivacidad]. Routero determines account, security, contracting and support processing. Business customers normally determine purposes for their customer and transaction records; Routero acts as their service provider or processor under the applicable agreement.

Account data includes email, Supabase-managed authentication credentials, user ID, optional display name, business and permissions. Basic registration does not require legal identity documents or tax IDs. Businesses upload customer/contact/delivery details, orders, sales, payments, routes and their own content. Additional contact fields are optional unless needed for identification, contact or delivery. Signatures and photos depend on enabled features. Avoid unnecessary sensitive information.

Local storage, IndexedDB and service-worker caches support authentication, preferences and offline work. Infrastructure providers may process connection metadata, including IP addresses, for service and security. Acceptance evidence includes authenticated user, applicable business, exact document versions and content hashes, separate checkbox decisions, form/method and server timestamp. That ledger adds no device fingerprint, IP address or browser user agent.

### Providers and disclosures
Current providers include Netlify hosting and Supabase authentication/data. Google integrations require specific configuration/authorization. User actions may share selected data with WhatsApp, email, printing or map providers. External images may disclose connection metadata to their host. Advertising analytics and behavioral advertising are disabled. The privacy checkbox does not authorize marketing, data sales or sensitive processing. Provider contracts, locations and transfers require final validation; state-only storage is not promised.

### Security, retention and rights
Processing serves the requested service, security and legal obligations; specific consent will be requested where required. Controls include tenant separation, permissions, authentication and encrypted connections, without guaranteeing perfect security. Retention for accounts, business records, backups and contractual evidence remains PENDING and must be finalized before publication.

Contact [PENDIENTE: correoPrivacidad] for information, access, correction, export or deletion without sending passwords or sensitive IDs. Proportionate verification applies. State law, thresholds, business context and exceptions affect rights. For business-controlled records, contact that business first; Routero assists as required. Legally required authorized-agent requests and appeals will be supported. No marketing consent is required to exercise rights.

The service is for business account holders aged 18 or older and is not directed to children. No full date of birth is required. No sale, targeted advertising or legally significant profiling is enabled. Applicable opt-out signals must be honored if relevant processing is introduced. Material changes will be communicated and previous versions preserved.
','42cc2057289953c496d50382e0808ceeaa0c7eca78fe8c0e3cfc5629ade51fbd',true),
('cookies-2026-11-19-borrador-1','cookies','2026-11-19-borrador-1','# Cookies y almacenamiento / Cookies and storage

Versión: 2026-11-19-borrador-1. BORRADOR. Contacto: [PENDIENTE: correoPrivacidad].

## Español

### Qué utiliza esta versión
El código de Routero revisado no instala cookies de analítica ni publicidad. Usa tecnologías equivalentes necesarias para la app: Supabase Auth conserva sesión y recuperación de acceso; localStorage conserva preferencias y datos de sesión/perfil; IndexedDB conserva datos de negocio y operaciones pendientes; el service worker conserva los archivos de la app y fotos vistas para trabajar sin conexión. Algunos nombres técnicos heredados del piloto permanecen por compatibilidad y no implican seguimiento publicitario.

### Duración y terceros
La sesión termina al cerrar sesión o al vencer/revocarse sus credenciales según la configuración de Auth. Preferencias, datos offline y cachés pueden persistir hasta que se reemplacen o borren; cerrar sesión no garantiza eliminar registros comerciales de un dispositivo compartido. No borre almacenamiento con ventas pendientes sin respaldar o sincronizar. Los proveedores de hosting y autenticación pueden aplicar medidas técnicas de seguridad; sus configuraciones deben revisarse en el entorno de producción. Una imagen externa o un servicio abierto voluntariamente puede aplicar su propia política.

### Consentimiento y control
Para el uso inicial en Estados Unidos, esta versión no activa un banner de “aceptar todo”: solo habilita almacenamiento funcional para el servicio y no incorpora seguimiento opcional. Esta es una decisión basada en las funciones revisadas, no una exención general de las leyes estatales. Leer privacidad o aceptar términos no autoriza cookies opcionales. Antes de añadir analítica, publicidad o tecnologías no esenciales se revisarán los estados y países atendidos y se implementarán opciones independientes de aceptación y rechazo, sin activación previa cuando corresponda.

Puede administrar o borrar cookies y almacenamiento en su navegador; algunas funciones, el inicio de sesión y el trabajo offline dejarán de funcionar. No hay categorías opcionales activas para aceptar ni datos vendidos por medio de ellas. Las señales de privacidad exigibles deberán respetarse si se introduce un tratamiento relevante.

## English

The reviewed Routero code does not install analytics or advertising cookies. Functional equivalents support the service: Supabase authentication/session recovery, localStorage preferences and permissions, IndexedDB business records and pending operations, and service-worker app/image caches for offline use. Legacy storage names are compatibility identifiers, not advertising tracking.

Session duration depends on logout, expiry, revocation and Auth settings. Preferences, offline data and caches may persist until replaced or removed; logout does not guarantee business records are erased from a shared device. Do not clear pending transactions without backup or synchronization. Hosting/authentication security settings require production verification. External images and voluntarily opened third-party services have their own policies.

For this initial US-only feature set, no “accept all” banner is enabled because optional tracking is not enabled. This is a feature-based assessment, not a blanket legal exemption. Terms acceptance and privacy acknowledgement never authorize optional tracking. Before adding analytics, advertising or nonessential storage, review applicable jurisdictions and provide independent choices and prior consent where required.

Browser controls can remove or block storage, affecting login and offline work. There are no active optional categories to accept. Legally required privacy signals must be honored if relevant processing is introduced. Contact: [PENDIENTE: correoPrivacidad].
','3d3a5c5f805935280fff7bd2b2774f177982945ef7682ed4a7153b972b0e4b23',true),
('reembolsos-2026-11-19-borrador-1','reembolsos','2026-11-19-borrador-1','# Cancelación y reembolsos / Cancellation and refunds

Versión: 2026-11-19-borrador-1. BORRADOR: condiciones comerciales pendientes. Operador: [PENDIENTE: operador]. Contacto: [PENDIENTE: correoPrivacidad].

## Español

### Estado actual
Esta versión no habilita contratación de planes ni cobros. Los precios de acceso y membresía y las funcionalidades de cada plan siguen en definición. Las estimaciones compartidas durante el desarrollo no autorizan ningún cargo. Este borrador no impone una regla de “no reembolsos” ni sustituye las garantías legales.

### Información necesaria antes de cobrar
La oferta final deberá indicar el precio de acceso inicial y qué servicio entrega, la membresía y su frecuencia, impuestos, moneda, fecha del primer cobro, renovación, prueba gratuita si existe, funciones incluidas y restricciones, cómo cancelar y desde cuándo surte efecto. Deberá definir expresamente si hay periodo comercial de reembolso, su plazo, condiciones y tratamiento del acceso inicial y los periodos usados. Estos puntos siguen PENDIENTES y no pueden quedar en blanco en una oferta de pago.

### Cargos y solicitudes
Los cargos duplicados, no autorizados, posteriores a una cancelación efectiva u otros errores deben investigarse y corregirse conforme al caso y a las leyes aplicables. Los derechos obligatorios de reembolso y las vías de disputa se conservan aunque una política comercial limite devoluciones voluntarias. Para una solicitud, use [PENDIENTE: correoPrivacidad] e indique cuenta, fecha y referencia del cargo, sin enviar números completos de tarjeta ni contraseñas. El canal debe estar operativo antes de cobrar.

### Cancelación de renovaciones
La versión comercial deberá permitir iniciar y completar la cancelación por un mecanismo sencillo y accesible, con confirmación y sin obstáculos indebidos. Cancelar una renovación y solicitar devolución de un periodo ya cobrado son decisiones diferentes. Se informarán antes de comprar la fecha final de acceso, exportación de datos y conservación posterior. Las notificaciones de renovación, cambios de precio y pruebas se adaptarán a la oferta y a las leyes aplicables, incluidas las de los estados atendidos.

## English

This version does not enable paid enrollment or charges. Setup access, memberships and plan features remain undecided. Development estimates do not authorize payment. This draft does not impose a blanket no-refunds policy or waive statutory rights.

Before payment enrollment, the offer must state setup price and deliverable, recurring price/frequency, currency, taxes, first-charge date, renewal, any trial, included features, cancellation method/effective date and refund terms. Any voluntary refund window, eligibility and treatment of the setup fee and used periods remain PENDING and must be finalized before accepting payment.

Duplicate, unauthorized, post-cancellation and erroneous charges must be investigated and corrected as applicable. Mandatory refund and dispute rights remain available. Contact [PENDIENTE: correoPrivacidad] with account, charge date and reference, never full card details or passwords. The channel must operate before charging.

Paid subscriptions must provide simple, accessible cancellation and confirmation without unreasonable barriers. Stopping renewal differs from requesting a refund of an already paid period. End-of-access, export and retention terms must be disclosed before purchase. Renewal, trial and price-change notices must match the offer and applicable state and federal law.
','0bf60d0f4fb5a5530b20c08a78a3dc17ab59959b5f395b050ff386f78eaca8fa',true);
insert into public.lp_sync_signal (singleton, revision) values
(true,0);
insert into routero_private.legal_vigencia (unico, habilitado, terminos_id, privacidad_id, cookies_id, reembolsos_id) values
(true,false,null,null,null,null);
insert into routero_private.pagos (id, habilitado) values
(true,false);
-- CATALOGO-INICIO
insert into routero_private.permisos_catalogo (clave, etiqueta, grupo, orden) values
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
insert into routero_private.plan_historial (plan_id, actor, fecha, antes, despues) values
('esencial',null,clock_timestamp(),null,'{"id": "esencial", "activo": true, "moneda": "USD", "nombre": "Essential", "modulos": ["inventario", "bloquearSinExistencias", "cobros", "impuestos", "pedidoMinimo", "preciosCliente", "cotizaciones", "impresion", "fotos", "reportes", "importar"], "version": 2, "contacto": "Extra person USD 10/month. Assisted setup USD 99 (optional). routero.support@gmail.com", "usuarios": 3, "gracia_dias": 7, "dispositivos": null, "alta_centavos": 0, "visible_en_web": true, "mensual_centavos": 3900, "asistencia_centavos": 9900}'),
('distribucion',null,clock_timestamp(),null,'{"id": "distribucion", "activo": true, "moneda": "USD", "nombre": "Distribution", "modulos": ["inventario", "bloquearSinExistencias", "entregas", "cobros", "impuestos", "pedidoMinimo", "preciosCliente", "cotizaciones", "impresion", "fotos", "zonas", "camiones", "reportes", "importar"], "version": 2, "contacto": "Extra person USD 10/month. Assisted setup USD 99 (optional). routero.support@gmail.com", "usuarios": 7, "gracia_dias": 7, "dispositivos": null, "alta_centavos": 0, "visible_en_web": true, "mensual_centavos": 6900, "asistencia_centavos": 9900}'),
('business',null,clock_timestamp(),null,'{"id": "business", "activo": true, "moneda": "USD", "nombre": "Business", "modulos": ["inventario", "bloquearSinExistencias", "entregas", "cobros", "impuestos", "pedidoMinimo", "preciosCliente", "cotizaciones", "impresion", "fotos", "zonas", "camiones", "reportes", "importar"], "version": 2, "contacto": "Extra person USD 10/month. Priority support in business hours and quarterly setup review. routero.support@gmail.com", "usuarios": 15, "gracia_dias": 7, "dispositivos": null, "alta_centavos": 0, "visible_en_web": true, "mensual_centavos": 11900, "asistencia_centavos": 9900}'),
('esencial',null,clock_timestamp(),null,'{"id": "esencial", "activo": true, "moneda": "USD", "nombre": "Essential", "modulos": ["inventario", "bloquearSinExistencias", "cobros", "impuestos", "pedidoMinimo", "preciosCliente", "cotizaciones", "impresion", "fotos", "reportes", "importar"], "version": 3, "contacto": "Extra person USD 15/month. Assisted setup USD 99 (optional). routero.support@gmail.com", "usuarios": 3, "gracia_dias": 7, "dispositivos": null, "alta_centavos": 0, "anual_centavos": 49000, "visible_en_web": true, "mensual_centavos": 4900, "asistencia_centavos": 9900, "persona_extra_centavos": 1500}'),
('distribucion',null,clock_timestamp(),null,'{"id": "distribucion", "activo": true, "moneda": "USD", "nombre": "Distribution", "modulos": ["inventario", "bloquearSinExistencias", "entregas", "cobros", "impuestos", "pedidoMinimo", "preciosCliente", "cotizaciones", "impresion", "fotos", "zonas", "camiones", "reportes", "importar"], "version": 3, "contacto": "Extra person USD 15/month. Assisted setup USD 99 (optional). routero.support@gmail.com", "usuarios": 7, "gracia_dias": 7, "dispositivos": null, "alta_centavos": 0, "anual_centavos": 99000, "visible_en_web": true, "mensual_centavos": 9900, "asistencia_centavos": 9900, "persona_extra_centavos": 1500}'),
('business',null,clock_timestamp(),null,'{"id": "business", "activo": true, "moneda": "USD", "nombre": "Business", "modulos": ["inventario", "bloquearSinExistencias", "entregas", "cobros", "impuestos", "pedidoMinimo", "preciosCliente", "cotizaciones", "impresion", "fotos", "zonas", "camiones", "reportes", "importar"], "version": 3, "contacto": "Extra person USD 15/month. Priority support in business hours and quarterly setup review. routero.support@gmail.com", "usuarios": 15, "gracia_dias": 7, "dispositivos": null, "alta_centavos": 0, "anual_centavos": 179000, "visible_en_web": true, "mensual_centavos": 17900, "asistencia_centavos": 9900, "persona_extra_centavos": 1500}'),
('esencial-fundador',null,clock_timestamp(),null,'{"id": "esencial-fundador", "activo": true, "moneda": "USD", "nombre": "Essential (founding)", "modulos": ["inventario", "bloquearSinExistencias", "cobros", "impuestos", "pedidoMinimo", "preciosCliente", "cotizaciones", "impresion", "fotos", "reportes", "importar"], "version": 1, "contacto": "Founding price, locked while subscribed. Extra person USD 10/month. routero.support@gmail.com", "usuarios": 3, "gracia_dias": 7, "dispositivos": null, "alta_centavos": 0, "anual_centavos": 39000, "visible_en_web": false, "mensual_centavos": 3900, "asistencia_centavos": 9900, "persona_extra_centavos": 1000}'),
('distribucion-fundador',null,clock_timestamp(),null,'{"id": "distribucion-fundador", "activo": true, "moneda": "USD", "nombre": "Distribution (founding)", "modulos": ["inventario", "bloquearSinExistencias", "entregas", "cobros", "impuestos", "pedidoMinimo", "preciosCliente", "cotizaciones", "impresion", "fotos", "zonas", "camiones", "reportes", "importar"], "version": 1, "contacto": "Founding price, locked while subscribed. Extra person USD 10/month. routero.support@gmail.com", "usuarios": 7, "gracia_dias": 7, "dispositivos": null, "alta_centavos": 0, "anual_centavos": 69000, "visible_en_web": false, "mensual_centavos": 6900, "asistencia_centavos": 9900, "persona_extra_centavos": 1000}'),
('business-fundador',null,clock_timestamp(),null,'{"id": "business-fundador", "activo": true, "moneda": "USD", "nombre": "Business (founding)", "modulos": ["inventario", "bloquearSinExistencias", "entregas", "cobros", "impuestos", "pedidoMinimo", "preciosCliente", "cotizaciones", "impresion", "fotos", "zonas", "camiones", "reportes", "importar"], "version": 1, "contacto": "Founding price, locked while subscribed. Extra person USD 10/month. routero.support@gmail.com", "usuarios": 15, "gracia_dias": 7, "dispositivos": null, "alta_centavos": 0, "anual_centavos": 119000, "visible_en_web": false, "mensual_centavos": 11900, "asistencia_centavos": 9900, "persona_extra_centavos": 1000}');
insert into routero_private.planes (id, nombre, alta_centavos, mensual_centavos, moneda, usuarios, dispositivos, modulos, gracia_dias, contacto, activo, version, visible_en_web, asistencia_centavos, anual_centavos, persona_extra_centavos, stripe_mensual, stripe_anual, stripe_extra_mensual, stripe_extra_anual, stripe_asistencia) values
('prueba','Trial (14 days of Distribution)',0,0,'USD',null,null,'{inventario,bloquearSinExistencias,entregas,cobros,impuestos,pedidoMinimo,preciosCliente,cotizaciones,impresion,fotos,zonas,camiones,reportes,importar}',0,'Choose a plan: routero.support@gmail.com',true,2,false,null,null,null,null,null,null,null,null),
('basico','Basic',null,null,'USD',null,null,'{inventario,bloquearSinExistencias,entregas,cobros,impuestos,pedidoMinimo,preciosCliente,cotizaciones,impresion,fotos,zonas,camiones,reportes,importar,sheets}',0,'',false,2,false,null,null,null,null,null,null,null,null),
('pro','Pro',null,null,'USD',null,null,'{inventario,bloquearSinExistencias,entregas,cobros,impuestos,pedidoMinimo,preciosCliente,cotizaciones,impresion,fotos,zonas,camiones,reportes,importar,sheets}',0,'',false,2,false,null,null,null,null,null,null,null,null),
('esencial','Essential',0,4900,'USD',3,null,'{inventario,bloquearSinExistencias,cobros,impuestos,pedidoMinimo,preciosCliente,cotizaciones,impresion,fotos,reportes,importar}',7,'Extra person USD 15/month. Assisted setup USD 99 (optional). routero.support@gmail.com',true,3,true,9900,49000,1500,null,null,null,null,null),
('distribucion','Distribution',0,9900,'USD',7,null,'{inventario,bloquearSinExistencias,entregas,cobros,impuestos,pedidoMinimo,preciosCliente,cotizaciones,impresion,fotos,zonas,camiones,reportes,importar}',7,'Extra person USD 15/month. Assisted setup USD 99 (optional). routero.support@gmail.com',true,3,true,9900,99000,1500,null,null,null,null,null),
('business','Business',0,17900,'USD',15,null,'{inventario,bloquearSinExistencias,entregas,cobros,impuestos,pedidoMinimo,preciosCliente,cotizaciones,impresion,fotos,zonas,camiones,reportes,importar}',7,'Extra person USD 15/month. Priority support in business hours and quarterly setup review. routero.support@gmail.com',true,3,true,9900,179000,1500,null,null,null,null,null),
('esencial-fundador','Essential (founding)',0,3900,'USD',3,null,'{inventario,bloquearSinExistencias,cobros,impuestos,pedidoMinimo,preciosCliente,cotizaciones,impresion,fotos,reportes,importar}',7,'Founding price, locked while subscribed. Extra person USD 10/month. routero.support@gmail.com',true,1,false,9900,39000,1000,null,null,null,null,null),
('distribucion-fundador','Distribution (founding)',0,6900,'USD',7,null,'{inventario,bloquearSinExistencias,entregas,cobros,impuestos,pedidoMinimo,preciosCliente,cotizaciones,impresion,fotos,zonas,camiones,reportes,importar}',7,'Founding price, locked while subscribed. Extra person USD 10/month. routero.support@gmail.com',true,1,false,9900,69000,1000,null,null,null,null,null),
('business-fundador','Business (founding)',0,11900,'USD',15,null,'{inventario,bloquearSinExistencias,entregas,cobros,impuestos,pedidoMinimo,preciosCliente,cotizaciones,impresion,fotos,zonas,camiones,reportes,importar}',7,'Founding price, locked while subscribed. Extra person USD 10/month. routero.support@gmail.com',true,1,false,9900,119000,1000,null,null,null,null,null);
insert into routero_private.ofertas (id, plan_id, ciclo, monto_centavos, meses, stripe_precio, activa, solo_clientes_nuevos) values
('distribucion-2m-69','distribucion','mensual',6900,2,null,false,true);
insert into routero_private.secretos (clave, valor) values
('sal_usuarios',encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'utf8')), 'hex')),
('sal_ip',encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'utf8')), 'hex'));

-- ===== 5. Functions (grouped by the feature that introduced them; alphabetical inside each group) =====

-- ---- Pilot single-company app: sync, numbering, sheets inbox
CREATE FUNCTION lp_private.enqueue_google() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
begin
  -- Revision 1 is the historical import. Send new receipts after cutover.
  if old.data is null then return new; end if;
  insert into lp_private.google_outbox (kind, entity_id, revision, payload)
  select 'drive_receipt', v->>'id', new.revision,
    jsonb_build_object('venta', v, 'config', new.data->'config')
  from jsonb_array_elements(new.data->'ventas') v
  where v->>'tipo' = 'venta' and v->>'estado' is distinct from 'anulada'
    and not exists (select 1 from jsonb_array_elements(old.data->'ventas') o where o->>'id' = v->>'id')
  on conflict (kind, entity_id) do nothing;

  insert into lp_private.google_outbox (kind, entity_id, revision, payload)
  select 'sheet_last_order', c.id, new.revision, jsonb_build_object(
    'fecha', (select max((v->>'fecha')::timestamptz) from jsonb_array_elements(new.data->'ventas') v
      where v->>'clienteId' = c.id and v->>'tipo' = 'venta' and v->>'estado' is distinct from 'anulada'))
  from (
    select distinct v->>'clienteId' as id
    from (
      select v from jsonb_array_elements(new.data->'ventas') v
      except select o from jsonb_array_elements(old.data->'ventas') o
      union all
      (select o from jsonb_array_elements(old.data->'ventas') o
       except select v from jsonb_array_elements(new.data->'ventas') v)
    ) cambios(v)
    where v->>'tipo' = 'venta' and coalesce(v->>'clienteId', '') not in ('', 'CL-0000')
  ) c
  on conflict (kind, entity_id) do update set
    revision = excluded.revision, payload = excluded.payload, completed_at = null;
  return new;
end;
$$;
CREATE FUNCTION lp_private.link_sheet_order() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
declare
  sale jsonb;
begin
  for sale in
    select v from jsonb_array_elements(new.data->'ventas') v
    where v ? 'pedidoHojaId' and v->>'tipo' = 'venta'
      and v->>'estado' is distinct from 'anulada'
  loop
    update lp_private.sheet_orders set sale_id = sale->>'id'
    where id = sale->>'pedidoHojaId' and client_id = sale->>'clienteId'
      and (sale_id is null or sale_id = sale->>'id');
    if not found then
      raise exception 'El pedido de la hoja no corresponde a esta venta o ya tiene un ticket'
        using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;
CREATE FUNCTION lp_private.record_receipt_payments() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
begin
  update lp_private.google_outbox job
  set payload = job.payload || jsonb_build_object('pagos', coalesce((
    select jsonb_agg(pago) from jsonb_array_elements(new.data->'pagos') pago
    where coalesce(pago->>'anulado', 'false') <> 'true'
      and exists (
        select 1 from jsonb_array_elements(pago->'aplicaciones') aplicacion
        where aplicacion->>'ventaId' = job.entity_id
      )
  ), '[]'::jsonb))
  where job.kind = 'drive_receipt' and job.revision = new.revision;
  return new;
end;
$$;
CREATE FUNCTION public.lp_commit(p_id uuid, p_base integer, p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  current_revision integer;
  applied_revision integer;
  collection text;
begin
  if not public.lp_device_enabled() then
    raise exception 'Dispositivo sin autorización' using errcode = '42501';
  end if;
  if p_id is null or p_base is null or p_base < 0
    or jsonb_typeof(p_data) is distinct from 'object'
    or jsonb_typeof(p_data->'config') is distinct from 'object'
    or jsonb_typeof(p_data->'config'->'numeracion') is distinct from 'object'
    or pg_column_size(p_data) > 8000000 then
    raise exception 'Respaldo inválido o demasiado grande' using errcode = '22023';
  end if;
  foreach collection in array array['clientes','productos','ventas','pagos','movimientos'] loop
    if jsonb_typeof(p_data->collection) is distinct from 'array' then
      raise exception 'Colección inválida' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(p_data->collection) item
      where jsonb_typeof(item->'id') is distinct from 'string'
         or item->>'id' = '' or item->'demo' = 'true'::jsonb)
      or exists (select 1 from jsonb_array_elements(p_data->collection) item
        group by item->>'id' having count(*) > 1) then
      raise exception 'IDs vacíos o repetidos, o datos DEMO' using errcode = '22023';
    end if;
  end loop;
  if exists (
    select 1 from jsonb_array_elements(p_data->'ventas') item
    where item->>'ticket' is not null
    group by item->>'ticket' having count(*) > 1
  ) or exists (
    select 1 from jsonb_array_elements(p_data->'pagos') item
    group by item->>'recibo' having count(*) > 1
  ) then
    raise exception 'Numeración repetida' using errcode = '22023';
  end if;

  select revision into current_revision from lp_private.snapshot for update;
  select revision into applied_revision from lp_private.applied
    where operation_id = p_id and user_id = auth.uid();
  if found then
    return jsonb_build_object('status', 'applied', 'revision', applied_revision);
  end if;
  if current_revision <> p_base then
    return jsonb_build_object('status', 'conflict', 'revision', current_revision);
  end if;
  current_revision := current_revision + 1;
  update lp_private.snapshot set revision = current_revision, data = p_data;
  insert into lp_private.applied values (p_id, auth.uid(), current_revision);
  update public.lp_sync_signal set revision = current_revision;
  return jsonb_build_object('status', 'applied', 'revision', current_revision);
end;
$$;
CREATE FUNCTION public.lp_device_enabled() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists (select 1 from lp_private.devices
    where user_id = auth.uid() and enabled);
$$;
CREATE FUNCTION public.lp_reservar(p_tipo text, p_cantidad integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  datos jsonb;
  minimo integer;
  inicio integer;
begin
  if not public.lp_device_enabled() then
    raise exception 'Dispositivo sin autorización' using errcode = '42501';
  end if;
  if p_tipo not in ('ticket', 'recibo') or p_cantidad is null or p_cantidad < 1 or p_cantidad > 500 then
    raise exception 'Reserva inválida' using errcode = '22023';
  end if;

  select data into datos from lp_private.snapshot for update;
  if datos is null then
    raise exception 'La base compartida está vacía. Publique primero los datos del iPad principal.' using errcode = '55000';
  end if;
  if p_tipo = 'ticket' then
    minimo := greatest(
      coalesce((datos->'config'->'numeracion'->>'proximoTicket')::integer, 1),
      coalesce((select max((v->>'ticket')::integer) from jsonb_array_elements(datos->'ventas') v
        where jsonb_typeof(v->'ticket') = 'number'), 0) + 1);
  else
    minimo := greatest(
      coalesce((datos->'config'->'numeracion'->>'proximoRecibo')::integer, 1),
      coalesce((select max(nullif(regexp_replace(p->>'recibo', '\D', '', 'g'), '')::integer)
        from jsonb_array_elements(datos->'pagos') p), 0) + 1);
  end if;

  insert into lp_private.counters (tipo, siguiente) values (p_tipo, minimo)
    on conflict (tipo) do nothing;
  update lp_private.counters set siguiente = greatest(siguiente, minimo) + p_cantidad
    where tipo = p_tipo
    returning siguiente - p_cantidad into inicio;

  insert into lp_private.reservas (user_id, tipo, desde, hasta)
    values (auth.uid(), p_tipo, inicio, inicio + p_cantidad - 1);
  return jsonb_build_object('desde', inicio, 'hasta', inicio + p_cantidad - 1);
end;
$$;
CREATE FUNCTION public.lp_sheet_orders() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare result jsonb;
begin
  if not public.lp_device_enabled() then
    raise exception 'Dispositivo sin autorización' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'clienteId', client_id,
    'fecha', order_date, 'cajas', boxes) order by order_date, id), '[]'::jsonb)
    into result from lp_private.sheet_orders where sale_id is null;
  return result;
end;
$$;
CREATE FUNCTION public.lp_snapshot() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare result jsonb;
begin
  if not public.lp_device_enabled() then
    raise exception 'Dispositivo sin autorización' using errcode = '42501';
  end if;
  select jsonb_build_object('revision', revision, 'data', data)
    into result from lp_private.snapshot;
  return result;
end;
$$;

-- ---- Routero core: v1, login, v2 RPCs, catalog and driver, dispatch sales and payments
CREATE FUNCTION public.routero_abono_registrar(p_empresa uuid, p_op uuid, p_abono jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.abono_registrar(p_empresa, p_op, p_abono) $$;
CREATE FUNCTION public.routero_aceptar_invitacion(p_codigo text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin perform routero_private.legal_exigir(); return public.routero_aceptar_invitacion_sin_legal(p_codigo); end $$;
CREATE FUNCTION public.routero_aplicar(p_empresa uuid, p_op uuid, p_entidad text, p_id uuid, p_version integer, p_cambios jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$
  select routero_private.aplicar(p_empresa,p_op,p_entidad,p_id,p_version,p_cambios)
$$;
CREATE FUNCTION public.routero_cambiar_miembro(p_empresa uuid, p_usuario uuid, p_rol text, p_activa boolean) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.cambiar_miembro(p_empresa,p_usuario,p_rol,p_activa) $$;
CREATE FUNCTION public.routero_cambios_desde(p_empresa uuid, p_revision bigint, p_limite integer DEFAULT 200) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.cambios_desde(p_empresa, p_revision, p_limite) $$;
CREATE FUNCTION public.routero_camion_guardar(p_empresa uuid, p_op uuid, p_version integer, p_camion jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.camion_guardar(p_empresa, p_op, p_version, p_camion) $$;
CREATE FUNCTION public.routero_choferes(p_empresa uuid) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.choferes(p_empresa) $$;
CREATE FUNCTION public.routero_contadores_iniciar(p_empresa uuid, p_proximo_ticket bigint, p_proximo_recibo bigint) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.contadores_iniciar(p_empresa, p_proximo_ticket, p_proximo_recibo) $$;
CREATE FUNCTION public.routero_crear_empresa(p_nombre text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin perform routero_private.legal_exigir(); return public.routero_crear_empresa_sin_legal(p_nombre); end $$;
CREATE FUNCTION public.routero_equipo(p_empresa uuid) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.equipo(p_empresa) $$;
CREATE FUNCTION public.routero_guardar_marca(p_empresa uuid, p_marca jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.guardar_marca(p_empresa,p_marca) $$;
CREATE FUNCTION public.routero_inventario_registrar(p_empresa uuid, p_op uuid, p_mov jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.inventario_registrar(p_empresa, p_op, p_mov) $$;
CREATE FUNCTION public.routero_invitar(p_empresa uuid, p_correo text, p_rol text) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.invitar(p_empresa,p_correo,p_rol) $$;
CREATE FUNCTION public.routero_mis_membresias() RETURNS jsonb LANGUAGE sql STABLE SET search_path TO '' AS $$
  select coalesce(jsonb_agg(jsonb_build_object('empresa_id', e.id, 'empresa', e.nombre, 'rol', coalesce(m.rol, 'personalizado'), 'marca', e.marca,
    'personalizacion', e.personalizacion, 'personalizacion_version', e.personalizacion_version,
    'perfil', jsonb_build_object('id', p.id, 'nombre', p.nombre, 'color', p.color, 'permisos', to_jsonb(p.permisos), 'alcance_ventas', p.alcance_ventas,
                                 'pantalla_inicial', p.pantalla_inicial, 'version', p.version)) order by e.nombre), '[]'::jsonb)
  from public.membresias m join public.empresas e on e.id = m.empresa_id
  join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
  where m.usuario_id = (select auth.uid()) and m.activa
$$;
CREATE FUNCTION public.routero_ruta_guardar(p_empresa uuid, p_op uuid, p_version integer, p_ruta jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.ruta_guardar(p_empresa, p_op, p_version, p_ruta) $$;
CREATE FUNCTION public.routero_variante_guardar(p_empresa uuid, p_op uuid, p_version integer, p_variante jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.variante_guardar(p_empresa, p_op, p_version, p_variante) $$;
CREATE FUNCTION public.routero_venta_anular(p_empresa uuid, p_op uuid, p_venta uuid, p_motivo text) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.venta_anular(p_empresa, p_op, p_venta, p_motivo) $$;
CREATE FUNCTION public.routero_venta_confirmar(p_empresa uuid, p_op uuid, p_venta jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.venta_confirmar(p_empresa, p_op, p_venta) $$;
CREATE FUNCTION routero_private.abono_registrar(p_empresa uuid, p_op uuid, p_abono jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.aceptar_invitacion(p_codigo text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  v_usuario uuid := auth.uid(); v_correo text; v_inv routero_private.invitaciones%rowtype; v_pf public.perfiles%rowtype; v_ok boolean;
  v_codigo text := upper(regexp_replace(coalesce(p_codigo,''), '[^A-Za-z0-9]', '', 'g'));
begin
  select lower(btrim(email)) into v_correo from auth.users where id = v_usuario;
  select * into v_inv from routero_private.invitaciones where token_hash = encode(sha256(convert_to(v_codigo,'utf8')),'hex');
  if found and v_inv.aceptada_en is null and v_inv.vence > now() and v_inv.correo is not distinct from v_correo and v_inv.perfil_id is not null then
    select * into v_pf from public.perfiles p where p.empresa_id = v_inv.empresa_id and p.id = v_inv.perfil_id;
    if found then
      if v_inv.invitado_por is null then
        v_ok := v_pf.plantilla is distinct from 'dueno';                     -- invitaciones anteriores a esta migración: nunca para el Dueño
      else
        v_ok := routero_private.es_dueno_de(v_inv.empresa_id, v_inv.invitado_por)
             or (v_pf.plantilla is distinct from 'dueno'
                 and exists (select 1 from public.membresias m join public.perfiles q on q.empresa_id = m.empresa_id and q.id = m.perfil_id
                             where m.empresa_id = v_inv.empresa_id and m.usuario_id = v_inv.invitado_por and m.activa
                               and 'equipo:gestionar' = any (q.permisos) and v_pf.permisos <@ q.permisos));
      end if;
      if not v_ok then raise exception 'sin permiso' using errcode = '42501'; end if;
    end if;
  end if;
  return routero_private.aceptar_invitacion_sin_revision(p_codigo);
end $$;
CREATE FUNCTION routero_private.aplicar(p_empresa uuid, p_op uuid, p_entidad text, p_id uuid, p_version integer, p_cambios jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare
  v_usuario uuid := auth.uid();
  v_perfil public.perfiles%rowtype;
  v_solicitud jsonb := jsonb_build_array(p_entidad,p_id,p_version,p_cambios);
  v_anterior routero_private.operaciones_aplicadas%rowtype;
  v_resultado jsonb; v_version integer; v_revision bigint; v_estado text; v_todas boolean; v_firma bytea; v_datos jsonb;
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
    if p_version = 0 or p_cambios - array['estado','recibido_por','entregado_en','firma','firma_nombre'] <> '{}' or
       v_estado is null or v_estado not in ('pendiente','entregada','incidencia') or
       (not v_todas and v_estado = 'pendiente') then
      raise exception 'estado no permitido' using errcode = '22023';
    end if;
    if (p_cambios ?| array['recibido_por','entregado_en','firma','firma_nombre']) and v_estado <> 'entregada' then
      raise exception 'evidencia requiere entrega' using errcode = '22023';
    end if;
    if (p_cambios ? 'recibido_por' and (jsonb_typeof(p_cambios->'recibido_por') <> 'string' or length(p_cambios->>'recibido_por') > 120))
       or (p_cambios ? 'firma_nombre' and (jsonb_typeof(p_cambios->'firma_nombre') <> 'string' or length(p_cambios->>'firma_nombre') > 120))
       or (p_cambios ? 'firma_nombre' and not (p_cambios ? 'firma'))
       or (p_cambios ? 'entregado_en' and (jsonb_typeof(p_cambios->'entregado_en') <> 'string' or
          (p_cambios->>'entregado_en') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,3})?Z$')) then
      raise exception 'evidencia invalida' using errcode = '22023';
    end if;
    if p_cambios ? 'entregado_en' then
      begin
        perform (p_cambios->>'entregado_en')::timestamptz;
      exception when invalid_datetime_format or datetime_field_overflow then
        raise exception 'fecha de entrega invalida' using errcode = '22023';
      end;
    end if;
    if p_cambios ? 'firma' then
      if jsonb_typeof(p_cambios->'firma') <> 'string' or length(p_cambios->>'firma') > 200022 or
         (p_cambios->>'firma') !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$' then
        raise exception 'firma invalida' using errcode = '22023';
      end if;
      begin
        v_firma := decode(substring(p_cambios->>'firma' from 23), 'base64');
        if octet_length(v_firma) < 33 or substring(v_firma from 1 for 8) <> decode('89504e470d0a1a0a','hex')
           or substring(v_firma from 13 for 4) <> decode('49484452','hex')
           or get_byte(v_firma,16) <> 0 or get_byte(v_firma,17) <> 0
           or (get_byte(v_firma,18)*256+get_byte(v_firma,19)) not between 1 and 400
           or get_byte(v_firma,20) <> 0 or get_byte(v_firma,21) <> 0
           or (get_byte(v_firma,22)*256+get_byte(v_firma,23)) not between 1 and 1200 then
          raise exception 'firma invalida' using errcode = '22023';
        end if;
      exception when invalid_parameter_value or invalid_text_representation then
        raise exception 'firma invalida' using errcode = '22023';
      end;
    end if;
    v_datos := p_cambios - 'estado';
    if v_estado = 'entregada' and p_cambios ? 'recibido_por' then
      v_datos := v_datos || jsonb_build_object('registrado_en_servidor', clock_timestamp());
    end if;
    begin
      update public.paradas p set estado = v_estado, datos = p.datos || v_datos, version = p.version+1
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
end $_$;
CREATE FUNCTION routero_private.baja_chofer_ventas(p_empresa uuid, p_chofer uuid, p_ventas uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_venta uuid; v_cli uuid; v_clientes uuid[] := '{}'; v_id uuid;
begin
  if p_chofer is null then return; end if;
  foreach v_venta in array coalesce(p_ventas, '{}') loop
    if exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
               where p.empresa_id = p_empresa and p.venta_id = v_venta and r.chofer_id = p_chofer) then
      continue;                                         -- otra parada suya la sigue necesitando
    end if;
    for v_id in select id from public.pagos where empresa_id = p_empresa and venta_id = v_venta order by id loop
      insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
        values (p_empresa, routero_private.siguiente_revision(p_empresa), 'pagos', v_id, p_chofer, true);
    end loop;
    for v_id in select id from public.lineas_venta where empresa_id = p_empresa and venta_id = v_venta order by id loop
      insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
        values (p_empresa, routero_private.siguiente_revision(p_empresa), 'lineas_venta', v_id, p_chofer, true);
    end loop;
    insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
      values (p_empresa, routero_private.siguiente_revision(p_empresa), 'ventas', v_venta, p_chofer, true);
    select cliente_id into v_cli from public.ventas where empresa_id = p_empresa and id = v_venta;
    if v_cli is not null and not (v_cli = any (v_clientes)) then v_clientes := v_clientes || v_cli; end if;
  end loop;
  foreach v_cli in array v_clientes loop
    if not exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                   join public.ventas v on v.empresa_id = p.empresa_id and v.id = p.venta_id
                   where p.empresa_id = p_empresa and r.chofer_id = p_chofer and v.cliente_id = v_cli) then
      insert into routero_private.bajas(empresa_id, revision, entidad, id, chofer_id, solo_chofer)
        values (p_empresa, routero_private.siguiente_revision(p_empresa), 'clientes', v_cli, p_chofer, true);
    end if;
  end loop;
end $$;
CREATE FUNCTION routero_private.cambiar_miembro(p_empresa uuid, p_usuario uuid, p_rol text, p_activa boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_pf uuid;
begin
  perform routero_private.exigir_permiso(p_empresa, 'equipo:gestionar');
  select p.id into v_pf from public.perfiles p where p.empresa_id = p_empresa and p.plantilla = p_rol;
  if p_rol is null or v_pf is null or p_activa is null then raise exception 'datos invalidos' using errcode = '22023'; end if;
  return routero_private.asignar_perfil(p_empresa, p_usuario, v_pf, p_activa);
end $$;
CREATE FUNCTION routero_private.cambios_desde(p_empresa uuid, p_revision bigint, p_limite integer DEFAULT 200) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  v_r jsonb; v_tope bigint; v_extra jsonb; v_todo jsonb; v_usuario uuid := auth.uid();
  v_bases boolean; v_chofer boolean;
begin
  v_r := routero_private.cambios_desde_sin_bases(p_empresa, p_revision, p_limite);
  if v_r ->> 'estado' is distinct from 'ok' then return v_r; end if;
  v_tope := (v_r ->> 'revision')::bigint;
  v_bases := routero_private.puede_alguno(p_empresa, array['ver:entregas','ruta:editar','ruta:ver_propias','camiones:editar','config:empresa']);
  v_chofer := routero_private.puede(p_empresa, 'ruta:ver_propias')
    and not routero_private.puede_alguno(p_empresa, array['ruta:editar','camiones:editar','config:camiones','venta:crear','ver:inventario']);
  select coalesce(jsonb_agg(x.f order by x.rev, x.ent, x.id), '[]') into v_extra from (
    select 'bases' as ent, b.id, b.revision as rev,
           jsonb_build_object('entidad', 'bases', 'id', b.id, 'revision', b.revision, 'baja', false, 'fila', to_jsonb(b) - 'empresa_id') as f
      from public.bases b
      where v_bases and b.empresa_id = p_empresa and b.revision > p_revision and b.revision <= v_tope
    union all
    select 'camiones', c.id, c.rev,
           jsonb_build_object('entidad', 'camiones', 'id', c.id, 'revision', c.rev, 'baja', false, 'fila', c.fila)
      from (select t.id, greatest(t.revision, max(r.revision)) as rev, to_jsonb(t) - 'empresa_id' as fila
              from public.camiones t join public.rutas r on r.empresa_id = t.empresa_id and r.camion_id = t.id and r.chofer_id = v_usuario
              where v_chofer and t.empresa_id = p_empresa
              group by t.empresa_id, t.id) c
      where c.rev > p_revision and c.rev <= v_tope
  ) x;
  if jsonb_array_length(v_extra) = 0 then return v_r; end if;
  select coalesce(jsonb_agg(q.e order by (q.e ->> 'revision')::bigint, q.e ->> 'entidad', q.e ->> 'id'), '[]') into v_todo
    from (select e from jsonb_array_elements(v_r -> 'cambios') e union all select e from jsonb_array_elements(v_extra) e) q;
  return v_r || jsonb_build_object('cambios', v_todo);
end $$;
CREATE FUNCTION routero_private.camion_guardar(p_empresa uuid, p_op uuid, p_version integer, p_camion jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  v_prev jsonb; v_id uuid; v_nuevos jsonb := '{}'; v_nombre text; v_cap bigint; v_chofer uuid; v_base uuid; v_version integer; v_revision bigint; v_resp jsonb;
  v_clave text; v_tipo text;
begin
  perform routero_private.exigir_permiso(p_empresa, 'camiones:editar');
  if p_version is null or p_version < 0 or jsonb_typeof(p_camion) is distinct from 'object'
     or p_camion - array['id','nombre','capacidad','chofer_id','activo','base_salida_id','base_estacionamiento_id'] <> '{}' then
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
  -- bases: null = la predeterminada de la empresa; si se elige una, debe ser de esta empresa y del tipo que corresponde
  foreach v_clave in array array['base_salida_id','base_estacionamiento_id'] loop
    if p_camion ? v_clave then
      v_tipo := case v_clave when 'base_salida_id' then 'salida' else 'estacionamiento' end;
      v_base := routero_private.v_uuid(p_camion, v_clave, false);
      if v_base is not null and not exists (select 1 from public.bases b where b.empresa_id = p_empresa and b.id = v_base and b.datos -> 'tipos' ? v_tipo) then
        raise exception 'base invalida' using errcode = '22023';
      end if;
      v_nuevos := v_nuevos || jsonb_build_object(v_clave, v_base);
    end if;
  end loop;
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
CREATE FUNCTION routero_private.chofer_ve_cliente(p_empresa uuid, p_cliente uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                 join public.ventas v on v.empresa_id = p.empresa_id and v.id = p.venta_id
                 where p.empresa_id = p_empresa and v.cliente_id = p_cliente and r.chofer_id = (select auth.uid()))
$$;
CREATE FUNCTION routero_private.chofer_ve_venta(p_empresa uuid, p_venta uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists (select 1 from public.paradas p join public.rutas r on r.empresa_id = p.empresa_id and r.id = p.ruta_id
                 where p.empresa_id = p_empresa and p.venta_id = p_venta and r.chofer_id = (select auth.uid()))
$$;
CREATE FUNCTION routero_private.choferes(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  perform routero_private.exigir_alguno(p_empresa, array['ruta:editar','camiones:editar']);
  return coalesce((select jsonb_agg(jsonb_build_object('usuario_id', m.usuario_id, 'correo', u.email) order by u.email)
                   from public.membresias m join auth.users u on u.id = m.usuario_id
                   join public.perfiles pf on pf.empresa_id = m.empresa_id and pf.id = m.perfil_id
                   where m.empresa_id = p_empresa and m.activa and 'ruta:ver_propias' = any (pf.permisos)), '[]');
end $$;
CREATE FUNCTION routero_private.contadores_iniciar(p_empresa uuid, p_proximo_ticket bigint, p_proximo_recibo bigint) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if current_setting('role', true) is distinct from 'service_role' then
    -- El permiso va primero: quien no es miembro recibe 42501 y no deja ninguna fila (ni cupo de dispositivo) en la empresa ajena.
    perform routero_private.exigir_permiso(p_empresa, 'config:numeracion');
    perform routero_private.comprobar_suscripcion(p_empresa);   -- P0402 si la empresa está en solo lectura o sin cupo
  end if;
  return routero_private.contadores_iniciar_sin_plan(p_empresa, p_proximo_ticket, p_proximo_recibo);
end $$;
CREATE FUNCTION routero_private.crear_empresa(p_nombre text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare r jsonb := routero_private.crear_empresa_sin_prueba(p_nombre); v text := routero_private.consumir_prueba(auth.uid());
begin
 if v is not null then
   update routero_private.suscripciones set estado = 'vencida', fin_prueba = now(), prueba_negada = v where empresa_id = (r->>'empresa_id')::uuid;
 end if;
 return r;
end $$;
CREATE FUNCTION routero_private.equipo(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.guardar_marca(p_empresa uuid, p_marca jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare k text; v jsonb; s text; lim integer;
begin
  perform routero_private.exigir_permiso(p_empresa, 'config:empresa');
  if jsonb_typeof(p_marca) is distinct from 'object' or length(p_marca::text) > 300000
     or p_marca - array['nombre','nombreCorto','eslogan','logo','colorPrincipal','colorAcento','telefono','email','sitioWeb','ciudad','estado','logoEnRecibo'] <> '{}' then
    raise exception 'marca invalida' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_marca) loop
    if jsonb_typeof(v) = 'null' then continue; end if;
    if k = 'logoEnRecibo' then
      if jsonb_typeof(v) <> 'boolean' then raise exception 'marca invalida: logoEnRecibo' using errcode = '22023'; end if;
      continue;
    end if;
    if jsonb_typeof(v) <> 'string' then raise exception 'marca invalida: %', k using errcode = '22023'; end if;
    s := v #>> '{}';
    if k = 'logo' then
      if s <> '' and not ((s ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' and length(s) <= 280000)
                          or (s ~ '^https://[^\s<>"''\\\u0001-\u001f\u007f-\u009f]+$' and length(s) <= 500)) then
        raise exception 'marca invalida: logo' using errcode = '22023';
      end if;
    elsif k in ('colorPrincipal', 'colorAcento') then
      if s <> '' and s !~ '^#[0-9a-fA-F]{6}$' then raise exception 'marca invalida: %', k using errcode = '22023'; end if;
    else
      lim := case k when 'nombre' then 120 when 'nombreCorto' then 40 when 'telefono' then 40 when 'ciudad' then 100 when 'estado' then 100 else 200 end;
      if length(s) > lim or s ~ '[<>\u0001-\u001f\u007f-\u009f]' then raise exception 'marca invalida: %', k using errcode = '22023'; end if;
      if k = 'sitioWeb' and s <> '' and s !~* '^https?://[^\s<>"''\\]+$' then raise exception 'marca invalida: sitioWeb' using errcode = '22023'; end if;
      if k = 'email' and s <> '' and s !~ '^[^@\s<>"'']+@[^@\s<>"'']+\.[^@\s<>"'']+$' then raise exception 'marca invalida: email' using errcode = '22023'; end if;
      if k = 'telefono' and s !~ '^[0-9 +()-]*$' then raise exception 'marca invalida: telefono' using errcode = '22023'; end if;
    end if;
  end loop;
  update public.empresas set marca = p_marca, nombre = coalesce(nullif(btrim(p_marca->>'nombre'),''), nombre) where id = p_empresa;
  return jsonb_build_object('estado', 'aplicada');
end $_$;
CREATE FUNCTION routero_private.guardar_respuesta(p_empresa uuid, p_op uuid, p_respuesta jsonb) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  update routero_private.operaciones_aplicadas set respuesta = p_respuesta
    where empresa_id = p_empresa and op_id = p_op returning respuesta
$$;
CREATE FUNCTION routero_private.inventario_registrar(p_empresa uuid, p_op uuid, p_mov jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.invitar(p_empresa uuid, p_correo text, p_rol text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_pf uuid;
begin
  perform routero_private.exigir_permiso(p_empresa, 'equipo:gestionar');
  select p.id into v_pf from public.perfiles p where p.empresa_id = p_empresa and p.plantilla = p_rol;
  if p_rol is null or v_pf is null then raise exception 'rol invalido' using errcode = '22023'; end if;
  return routero_private.invitar_perfil(p_empresa, p_correo, v_pf);
end $$;
CREATE FUNCTION routero_private.marcar_revision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  new.revision := routero_private.siguiente_revision(new.empresa_id);
  return new;
end $$;
CREATE FUNCTION routero_private.parada_borrada() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_chofer uuid;
begin
  select chofer_id into v_chofer from public.rutas where empresa_id = old.empresa_id and id = old.ruta_id;
  perform routero_private.baja_chofer_ventas(old.empresa_id, v_chofer, array[old.venta_id]);
  return null;
end $$;
CREATE FUNCTION routero_private.reclamar_op(p_empresa uuid, p_op uuid, p_solicitud jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.rol(p_empresa uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select coalesce(m.rol, 'personalizado') from public.membresias m
  where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa
$$;
CREATE FUNCTION routero_private.ruta_cambio_chofer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if new.chofer_id is distinct from old.chofer_id then
    perform routero_private.baja_chofer_ventas(new.empresa_id, old.chofer_id,
      array(select p.venta_id from public.paradas p where p.empresa_id = new.empresa_id and p.ruta_id = new.id));
  end if;
  return null;
end $$;
CREATE FUNCTION routero_private.ruta_guardar(p_empresa uuid, p_op uuid, p_version integer, p_ruta jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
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
end $_$;
CREATE FUNCTION routero_private.siguiente_numero(p_empresa uuid, p_tipo text) RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  insert into routero_private.contadores(empresa_id, tipo, ultimo) values (p_empresa, p_tipo, 1)
  on conflict (empresa_id, tipo) do update set ultimo = routero_private.contadores.ultimo + 1
  returning ultimo
$$;
CREATE FUNCTION routero_private.siguiente_revision(p_empresa uuid) RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  insert into public.routero_senal(empresa_id, revision) values (p_empresa, 1)
  on conflict (empresa_id) do update set revision = public.routero_senal.revision + 1
  returning revision
$$;
CREATE FUNCTION routero_private.v_datos(p jsonb, p_clave text) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
declare v jsonb := p -> p_clave;
begin
  if v is null or jsonb_typeof(v) = 'null' then return '{}'; end if;
  if jsonb_typeof(v) <> 'object' or length(v::text) > 20000 then
    raise exception 'campo invalido: %', p_clave using errcode = '22023';
  end if;
  return v;
end $$;
CREATE FUNCTION routero_private.v_datos_variante(p jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
declare v jsonb;
begin
  v := routero_private.v_datos_variante_sin_fotos(
    case when jsonb_typeof(p->'datos') = 'object' then jsonb_set(p, '{datos}', (p->'datos') - 'foto') else p end);
  if (p->'datos') ? 'foto' then v := v || jsonb_build_object('foto', p->'datos'->'foto'); end if;
  return v;
end $$;
CREATE FUNCTION routero_private.v_entero(p jsonb, p_clave text, p_min bigint, p_max bigint, p_obligatorio boolean DEFAULT true) RETURNS bigint LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $_$
declare v jsonb := p -> p_clave; n bigint;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_obligatorio then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'number' or (p ->> p_clave) !~ '^-?[0-9]{1,15}$' then
    raise exception 'campo invalido: %', p_clave using errcode = '22023';
  end if;
  n := (p ->> p_clave)::bigint;
  if n < p_min or n > p_max then raise exception 'campo fuera de rango: %', p_clave using errcode = '22023'; end if;
  return n;
end $_$;
CREATE FUNCTION routero_private.v_uuid(p jsonb, p_clave text, p_obligatorio boolean DEFAULT true) RETURNS uuid LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $_$
declare v jsonb := p -> p_clave;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_obligatorio then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'string' or (p ->> p_clave) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'campo invalido: %', p_clave using errcode = '22023';
  end if;
  return (p ->> p_clave)::uuid;
end $_$;
CREATE FUNCTION routero_private.variante_guardar(p_empresa uuid, p_op uuid, p_version integer, p_variante jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.venta_anular(p_empresa uuid, p_op uuid, p_venta uuid, p_motivo text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.venta_confirmar(p_empresa uuid, p_op uuid, p_venta jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare
  v_usuario uuid := auth.uid(); v_perfil public.perfiles%rowtype;
  v_prev jsonb;
  v_id uuid; v_cliente uuid; v_datos jsonb; v_pago jsonb; v_lineas jsonb; v_l jsonb; v_asig jsonb;
  v_descuento bigint; v_cargos bigint; v_subtotal bigint := 0; v_total bigint; v_monto bigint := 0;
  v_ticket bigint; v_recibo bigint; v_pago_id uuid;
  v_lid uuid; v_var uuid; v_cant bigint; v_precio bigint; v_ids uuid[] := '{}';
  v_lista bigint; v_activa boolean; v_cambia boolean; v_precios bigint[] := '{}'; v_listas bigint[] := '{}'; v_bajos boolean[] := '{}';
  v_especial bigint; v_origen text; v_origenes text[] := '{}'; v_especiales bigint[] := '{}';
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
    v_especial := routero_private.precio_especial(p_empresa, v_cliente, v_var);
    if (v_lista is null or v_precio <> v_lista) and v_precio is distinct from v_especial and not v_cambia then
      raise exception 'sin permiso para cambiar precio' using errcode = '42501';
    end if;
    v_origen := case when v_precio = v_especial then 'especial' when v_precio = v_lista then 'lista' else 'manual' end;
    v_origenes := v_origenes || v_origen; v_especiales := array_append(v_especiales, v_especial);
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

  v_datos := v_datos || jsonb_build_object('precio_especial_aplicado', 'especial' = any(v_origenes),
    'cambio_manual_precio', v_descuento > 0 or 'manual' = any(v_origenes));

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
        values (p_empresa, v_lid, routero_private.v_datos(v_l, 'datos') || jsonb_build_object('origen_precio', v_origenes[v_i], 'especial', v_origenes[v_i] = 'especial', 'precio_especial_centavos', v_especiales[v_i]), v_id, v_var, v_cant, v_precios[v_i], v_listas[v_i], v_bajos[v_i]);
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
    'precio_especial_aplicado', 'especial' = any(v_origenes), 'cambio_manual_precio', v_descuento > 0 or 'manual' = any(v_origenes),
    'precios_lineas', (select jsonb_agg(jsonb_build_object('id', l.id, 'origen', l.datos->>'origen_precio', 'lista', l.precio_lista_centavos)) from public.lineas_venta l where l.empresa_id=p_empresa and l.venta_id=v_id),
    'pago', case when v_pago_id is null then null else
       jsonb_build_object('id', v_pago_id, 'recibo', v_recibo, 'recibo_texto', 'REC-' || lpad(v_recibo::text, 5, '0')) end,
    'ruta_id', v_ruta, 'parada_id', case when v_ruta is null then null else v_parada end);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $_$;

-- ---- Profiles and permissions
CREATE FUNCTION public.routero_asignar_perfil(p_empresa uuid, p_usuario uuid, p_perfil uuid, p_activa boolean) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.asignar_perfil(p_empresa,p_usuario,p_perfil,p_activa) $$;
CREATE FUNCTION public.routero_invitar_perfil(p_empresa uuid, p_correo text, p_perfil uuid) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.invitar_perfil(p_empresa,p_correo,p_perfil) $$;
CREATE FUNCTION public.routero_perfil_eliminar(p_empresa uuid, p_perfil uuid) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.perfil_eliminar(p_empresa,p_perfil) $$;
CREATE FUNCTION public.routero_perfil_guardar(p_empresa uuid, p_perfil jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.perfil_guardar(p_empresa,p_perfil) $$;
CREATE FUNCTION public.routero_perfiles(p_empresa uuid) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.perfiles_listar(p_empresa) $$;
CREATE FUNCTION routero_private.alcanza_venta(p_empresa uuid, p_venta uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select routero_private.ve_venta_id(p_empresa, p_venta)
      or (routero_private.puede(p_empresa, 'ruta:ver_propias') and routero_private.chofer_ve_venta(p_empresa, p_venta))
$$;
CREATE FUNCTION routero_private.asignar_perfil(p_empresa uuid, p_usuario uuid, p_perfil uuid, p_activa boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.bloquear_senal(p_empresa uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  insert into public.routero_senal(empresa_id, revision) values (p_empresa, 0) on conflict do nothing;
  perform 1 from public.routero_senal s where s.empresa_id = p_empresa for update;
end $$;
CREATE FUNCTION routero_private.crear_plantillas(p_empresa uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.empresa_nueva() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin perform routero_private.crear_plantillas(new.id); return null; end $$;
CREATE FUNCTION routero_private.es_chofer(p_empresa uuid, p_usuario uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists (select 1 from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
                 where m.empresa_id = p_empresa and m.usuario_id = p_usuario and m.activa and 'ruta:ver_propias' = any (p.permisos))
$$;
CREATE FUNCTION routero_private.es_miembro(p_empresa uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists (select 1 from public.membresias m where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa)
$$;
CREATE FUNCTION routero_private.exigir_alguno(p_empresa uuid, p_permisos text[]) RETURNS public.perfiles LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.exigir_no_escalar(p_empresa uuid, p_perfil public.perfiles) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_mis text[] := routero_private.permisos_de(p_empresa);
begin
  if routero_private.es_dueno(p_empresa) then return; end if;
  -- el perfil Dueño (plantilla) abre es_dueno: jamás lo da quien no es dueño, aunque sus permisos lo cubran
  if p_perfil.plantilla = 'dueno' then raise exception 'sin permiso' using errcode = '42501'; end if;
  if v_mis is null or not (p_perfil.permisos <@ v_mis) then raise exception 'sin permiso' using errcode = '42501'; end if;
end $$;
CREATE FUNCTION routero_private.exigir_permiso(p_empresa uuid, p_permiso text) RETURNS public.perfiles LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare p public.perfiles%rowtype; modulo text; r jsonb;
begin
 p:=routero_private.exigir_permiso_sin_plan(p_empresa,p_permiso);
 modulo:=case p_permiso when 'inventario:registrar' then 'inventario' when 'ruta:editar' then 'entregas'
 when 'cobro:registrar' then 'cobros' when 'camiones:editar' then 'camiones' end;
 r:=routero_private.estado_suscripcion(p_empresa);
 if modulo is not null and not (r->'modulos' ? modulo) then raise exception 'Module is not included in this plan' using errcode='P0402'; end if;
 return p;
end $$;
CREATE FUNCTION routero_private.hoy_empresa(p_empresa uuid) RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select (now() at time zone routero_private.zona_empresa(p_empresa))::date
$$;
CREATE FUNCTION routero_private.invitar_perfil(p_empresa uuid, p_correo text, p_perfil uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare r jsonb := routero_private.invitar_perfil_sin_autor(p_empresa, p_correo, p_perfil);
begin
  update routero_private.invitaciones set invitado_por = (select auth.uid())
    where empresa_id = p_empresa and token_hash = encode(sha256(convert_to(r->>'codigo','utf8')),'hex');
  return r;
end $$;
CREATE FUNCTION routero_private.membresia_avisa() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if tg_op = 'DELETE' then perform routero_private.siguiente_revision(old.empresa_id); return null; end if;
  if tg_op = 'INSERT' or new.perfil_id is distinct from old.perfil_id or new.activa is distinct from old.activa then
    perform routero_private.siguiente_revision(new.empresa_id);
  end if;
  return null;
end $$;
CREATE FUNCTION routero_private.membresia_perfil_por_defecto() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.perfil_eliminar(p_empresa uuid, p_perfil uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_viejos text[]; v_plant text;
begin
  perform routero_private.exigir_permiso(p_empresa, 'perfiles:editar');
  if not routero_private.es_dueno(p_empresa) then
    select p.permisos, p.plantilla into v_viejos, v_plant from public.perfiles p where p.empresa_id = p_empresa and p.id = p_perfil;
    if v_plant = 'dueno' or (v_viejos is not null and not (v_viejos <@ routero_private.permisos_de(p_empresa))) then raise exception 'sin permiso' using errcode = '42501'; end if;
  end if;
  return routero_private.perfil_eliminar_sin_tope(p_empresa, p_perfil);
end $$;
CREATE FUNCTION routero_private.perfil_guardar(p_empresa uuid, p_perfil jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_mis text[]; v_nuevos text[]; v_viejos text[]; v_plant text; v_id uuid;
begin
  perform routero_private.exigir_permiso(p_empresa, 'perfiles:editar');
  if not routero_private.es_dueno(p_empresa) then
    v_mis := routero_private.permisos_de(p_empresa);
    if jsonb_typeof(p_perfil) = 'object' then
      if jsonb_typeof(p_perfil -> 'permisos') = 'array' then
        select coalesce(array_agg(x), '{}') into v_nuevos from jsonb_array_elements_text(p_perfil -> 'permisos') x;
        if not (v_nuevos <@ v_mis) then raise exception 'sin permiso' using errcode = '42501'; end if;
      end if;
      begin v_id := nullif(p_perfil ->> 'id', '')::uuid; exception when others then v_id := null; end;
      select p.permisos, p.plantilla into v_viejos, v_plant from public.perfiles p where p.empresa_id = p_empresa and p.id = v_id;
      if v_plant = 'dueno' or (v_viejos is not null and not (v_viejos <@ v_mis)) then raise exception 'sin permiso' using errcode = '42501'; end if;
    end if;
  end if;
  return routero_private.perfil_guardar_sin_tope(p_empresa, p_perfil);
end $$;
CREATE FUNCTION routero_private.perfiles_listar(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  perform routero_private.exigir_alguno(p_empresa, array['perfiles:editar','equipo:gestionar']);
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'version', p.version, 'nombre', p.nombre, 'color', p.color, 'permisos', to_jsonb(p.permisos),
      'alcance_ventas', p.alcance_ventas, 'pantalla_inicial', p.pantalla_inicial, 'plantilla', p.plantilla,
      'en_uso', (select count(*) from public.membresias m where m.empresa_id = p.empresa_id and m.perfil_id = p.id)
              + (select count(*) from routero_private.invitaciones i where i.empresa_id = p.empresa_id and i.perfil_id = p.id and i.aceptada_en is null and i.vence > now()))
      order by coalesce(array_position(array['dueno','despacho','vendedor','chofer'], p.plantilla), 9), lower(p.nombre))
    from public.perfiles p where p.empresa_id = p_empresa), '[]');
end $$;
CREATE FUNCTION routero_private.permisos_de(p_empresa uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select p.permisos from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
  where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa
$$;
CREATE FUNCTION routero_private.plantilla(p_clave text) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.proteger_gestion_membresia() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_perm text; v_antes boolean; v_ahora boolean; v_creador uuid;
begin
 if tg_op='INSERT' then return null; end if;
 if routero_private.empresa_en_borrado(old.empresa_id) then return null; end if;
 select creador_id into v_creador from public.empresas where id=old.empresa_id;
 foreach v_perm in array array['equipo:gestionar','perfiles:editar'] loop
   v_antes:=old.activa and exists(select 1 from public.perfiles p where p.empresa_id=old.empresa_id and p.id=old.perfil_id and v_perm=any(p.permisos));
   v_ahora:=tg_op='UPDATE' and new.empresa_id=old.empresa_id and new.usuario_id=old.usuario_id and new.activa
     and exists(select 1 from public.perfiles p where p.empresa_id=new.empresa_id and p.id=new.perfil_id and v_perm=any(p.permisos));
   if v_antes and not v_ahora then
     if v_creador=old.usuario_id then raise exception 'el creador de la empresa conserva % siempre',v_perm using errcode='23514'; end if;
     if not routero_private.tiene_gestion(old.empresa_id,v_perm,old.usuario_id) then
       raise exception 'debe quedar al menos un miembro activo con %',v_perm using errcode='23514';
     end if;
   end if;
 end loop;
 return null;
end $$;
CREATE FUNCTION routero_private.proteger_gestion_perfil() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.puede(p_empresa uuid, p_permiso text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select coalesce(p_permiso = any (routero_private.permisos_de(p_empresa)), false)
$$;
CREATE FUNCTION routero_private.puede_alguno(p_empresa uuid, p_permisos text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select coalesce(routero_private.permisos_de(p_empresa) && p_permisos, false)
$$;
CREATE FUNCTION routero_private.tiene_gestion(p_empresa uuid, p_permiso text, p_excepto uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists (select 1 from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
                 where m.empresa_id = p_empresa and m.activa and p_permiso = any (p.permisos)
                   and (p_excepto is null or m.usuario_id <> p_excepto))
$$;
CREATE FUNCTION routero_private.v_texto(p jsonb, p_clave text, p_max integer) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
declare v jsonb := p -> p_clave;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) <> 'string' or length(v #>> '{}') > p_max then raise exception 'campo invalido: %', p_clave using errcode = '22023'; end if;
  return v #>> '{}';
end $$;
CREATE FUNCTION routero_private.validar_cambios(p_empresa uuid, p_entidad text, p_cambios jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare v jsonb; k text; x jsonb;
begin
  if p_entidad in ('clientes','productos') and p_cambios ? 'campos' then
    v := p_cambios->'campos';
    if jsonb_typeof(v) is distinct from 'object' then raise exception 'campo invalido: campos' using errcode = '22023'; end if;
    if (select count(*) from jsonb_object_keys(v)) > 60 then raise exception 'campo invalido: demasiados campos' using errcode = '22023'; end if;
    for k, x in select * from jsonb_each(v) loop
      if k !~ '^f[a-z0-9]{3,15}$' then raise exception 'campo invalido: id de campo' using errcode = '22023'; end if;
      if jsonb_typeof(x) = 'string' then
        if length(x #>> '{}') > 200 or (x #>> '{}') ~ '[\x01-\x1f\x7f]' then raise exception 'campo invalido: valor de texto' using errcode = '22023'; end if;
      elsif jsonb_typeof(x) = 'number' then
        if abs((x #>> '{}')::numeric) >= 1000000000000 then raise exception 'campo invalido: valor numerico' using errcode = '22023'; end if;
      elsif jsonb_typeof(x) <> 'boolean' then
        raise exception 'campo invalido: valor de campo' using errcode = '22023';
      end if;
    end loop;
  end if;
  perform routero_private.validar_cambios_sin_campos(p_empresa, p_entidad,
    case when p_entidad in ('clientes','productos') then p_cambios - 'campos' else p_cambios end);
end $_$;
CREATE FUNCTION routero_private.ve_ruta(p_empresa uuid, p_chofer uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select coalesce((
    select p.permisos && array['ruta:editar']
        or ('ver:entregas' = any (p.permisos) and not ('ruta:ver_propias' = any (p.permisos)))
        or ('ruta:ver_propias' = any (p.permisos) and p_chofer = (select auth.uid()))
    from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa), false)
$$;
CREATE FUNCTION routero_private.ve_venta(p_empresa uuid, p_creada_por uuid, p_creada_en timestamp with time zone) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select coalesce((
    select p.permisos && array['ver:ventas','ver:pagos','venta:crear','cobro:registrar','ver:clientes']
       and (p.alcance_ventas = 'todas'
            or (p_creada_por is not null and p_creada_por = (select auth.uid())
                and (p.alcance_ventas = 'propias'
                     or (p_creada_en at time zone routero_private.zona_empresa(p_empresa))::date = routero_private.hoy_empresa(p_empresa))))
    from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = (select auth.uid()) and m.activa), false)
$$;
CREATE FUNCTION routero_private.ve_venta_id(p_empresa uuid, p_venta uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists (select 1 from public.ventas v where v.empresa_id = p_empresa and v.id = p_venta
                 and routero_private.ve_venta(v.empresa_id, v.creada_por, v.creada_en))
$$;
CREATE FUNCTION routero_private.zona_empresa(p_empresa uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select coalesce((select c.datos ->> 'zona_horaria' from public.config c
                   where c.empresa_id = p_empresa and c.id = p_empresa
                     and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = c.datos ->> 'zona_horaria')),
                  'America/New_York')
$$;

-- ---- Photos (Storage)
CREATE FUNCTION routero_private.foto_acceso(p_nombre text, p_escribir boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare e uuid; r jsonb;
begin
 if not routero_private.foto_acceso_sin_plan(p_nombre,p_escribir) then return false; end if;
 if not p_escribir then return true; end if;
 e:=split_part(p_nombre,'/',1)::uuid; r:=routero_private.estado_suscripcion(e);
 perform routero_private.comprobar_suscripcion(e);
 return not coalesce((r->>'solo_lectura')::boolean,false) and r->'modulos' ? 'fotos';
end $$;
CREATE FUNCTION routero_private.foto_empresa(p_ruta text) RETURNS uuid LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $_$
begin
  if p_ruta !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/(productos|variantes)/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(webp|jpeg|png)$' then return null; end if;
  return split_part(p_ruta, '/', 1)::uuid;
end $_$;
CREATE FUNCTION routero_private.v_datos_variante_sin_fotos(p jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
declare v jsonb := p -> 'datos'; k text; x jsonb;
begin
  if v is null or jsonb_typeof(v) = 'null' then return '{}'; end if;
  if jsonb_typeof(v) <> 'object' then raise exception 'campo invalido: datos' using errcode = '22023'; end if;
  for k, x in select key, value from jsonb_each(v) loop
    if k not in ('tamano','sabor','unidades','oz','sku','minimo','desde','sugerido') then
      raise exception 'campo no permitido: %', k using errcode = '22023';
    end if;
    if jsonb_typeof(x) = 'null' then continue; end if;
    if k in ('tamano','sabor','sku') then
      if jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 120 then raise exception 'campo invalido: %', k using errcode = '22023'; end if;
    elsif k in ('unidades','minimo') then
      if jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric <> trunc((x #>> '{}')::numeric)
         or (x #>> '{}')::numeric not between 0 and 1000000 then raise exception 'campo invalido: %', k using errcode = '22023'; end if;
    elsif k = 'oz' then
      if jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric not between 0 and 1000000 then raise exception 'campo invalido: oz' using errcode = '22023'; end if;
    else
      if jsonb_typeof(x) <> 'boolean' then raise exception 'campo invalido: %', k using errcode = '22023'; end if;
    end if;
  end loop;
  return v;
end $$;
CREATE FUNCTION routero_private.validar_cambios_sin_fotos(p_empresa uuid, p_entidad text, p_cambios jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.validar_foto_fila() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v text; ruta text;
begin
  if not (new.datos ? 'foto') then return new; end if;
  v := routero_private.v_texto(new.datos, 'foto', 300);
  if v = '' then return new; end if;
  if v is null or left(v, 8) <> 'storage:' then raise exception 'foto invalida' using errcode = '22023'; end if;
  ruta := substring(v from 9);
  if routero_private.foto_empresa(ruta) is distinct from new.empresa_id
    or split_part(ruta, '/', 2) <> tg_table_name or split_part(ruta, '/', 3) <> new.id::text then
    raise exception 'foto de otra empresa o entidad' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'routero-fotos' and name = ruta) then
    raise exception 'foto no subida' using errcode = '22023';
  end if;
  return new;
end $$;

-- ---- Legal documents
CREATE FUNCTION public.routero_aceptar_invitacion_sin_legal(p_codigo text) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.aceptar_invitacion(p_codigo) $$;
CREATE FUNCTION public.routero_crear_empresa_sin_legal(p_nombre text) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.crear_empresa(p_nombre) $$;
CREATE FUNCTION public.routero_legal_aceptar(p_evento uuid, p_empresa uuid, p_contexto text, p_documentos jsonb, p_terminos boolean, p_privacidad boolean, p_ocurrida_cliente timestamp with time zone DEFAULT NULL::timestamp with time zone, p_usuario_esperado uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare u uuid:=auth.uid(); confirmado boolean;
begin
 if u is null then raise exception 'requiere sesion' using errcode='42501'; end if;
 if p_usuario_esperado is distinct from u then raise exception 'la sesion cambio' using errcode='PT401';end if;
 select email_confirmed_at is not null into confirmado from auth.users where id=u;
 if not coalesce(confirmado,false) then raise exception 'correo sin confirmar' using errcode='PT401'; end if;
 if p_empresa is not null and not exists(select 1 from public.membresias m where empresa_id=p_empresa and usuario_id=u and activa) then
  raise exception 'empresa inaccesible' using errcode='42501'; end if;
 return routero_private.legal_guardar(u,p_evento,p_empresa,p_contexto,p_documentos,p_terminos,p_privacidad,p_ocurrida_cliente,'formulario',true);
end $$;
CREATE FUNCTION public.routero_legal_estado() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select jsonb_build_object('usuario_id',auth.uid(),'habilitado',v.habilitado,'vigente',not v.habilitado or exists(
   select 1 from public.legal_aceptaciones a where a.usuario_id=auth.uid() and a.correo_confirmado
    and a.terminos_id=v.terminos_id and a.privacidad_id=v.privacidad_id
    and a.documentos->'cookies'->>'id'=v.cookies_id and a.documentos->'reembolsos'->>'id'=v.reembolsos_id),
   'terminos_id',v.terminos_id,'privacidad_id',v.privacidad_id,'cookies_id',v.cookies_id,'reembolsos_id',v.reembolsos_id)
 from routero_private.legal_vigencia v where unico
$$;
CREATE FUNCTION public.routero_legal_evidencias(p_empresa uuid DEFAULT NULL::uuid, p_cursor uuid DEFAULT NULL::uuid, p_hasta timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare u uuid:=auth.uid(); hasta timestamptz:=coalesce(p_hasta,clock_timestamp()); filas jsonb; ultimo uuid; mas boolean; docs jsonb;
begin
 if u is null then raise exception 'requiere sesion' using errcode='42501'; end if;
 if p_empresa is not null and not routero_private.puede(p_empresa,'equipo:gestionar') then raise exception 'sin permiso' using errcode='42501'; end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') into filas from (
  select a.* from public.legal_aceptaciones a where a.fecha_servidor<=hasta and (p_cursor is null or a.id>p_cursor)
    and (case when p_empresa is null then a.usuario_id=u else a.empresa_id=p_empresa end) order by a.id limit 200
 ) x;
 ultimo := (filas->-1->>'id')::uuid;
 select exists(select 1 from public.legal_aceptaciones a where a.fecha_servidor<=hasta and a.id>ultimo
   and (case when p_empresa is null then a.usuario_id=u else a.empresa_id=p_empresa end)) into mas;
 select coalesce(jsonb_agg(to_jsonb(d)),'[]') into docs from public.legal_documentos d where d.id in (
  select x.value->>'id' from jsonb_array_elements(filas) f cross join lateral jsonb_each(f->'documentos') x);
 return jsonb_build_object('eventos',filas,'documentos',docs,'cursor',ultimo,'hay_mas',mas,'hasta',hasta);
end $$;
CREATE FUNCTION routero_private.legal_activar() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
declare k text; v text;
begin
 if new.habilitado then
  foreach k in array array['terminos','privacidad','cookies','reembolsos'] loop
   v := to_jsonb(new)->>(k||'_id');
   if not exists(select 1 from public.legal_documentos d where d.id=v and d.tipo=k and not d.borrador
      and d.contenido !~* 'PENDIENTE|BORRADOR') then raise exception 'documentos legales incompletos' using errcode='22023'; end if;
  end loop;
 end if;
 return new;
end $$;
CREATE FUNCTION routero_private.legal_alta_auth() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare c jsonb:=new.raw_user_meta_data->'routero_legal';
begin
 if not (select habilitado from routero_private.legal_vigencia where unico) then return new; end if;
 if c is null then raise exception 'falta aceptacion inicial' using errcode='22023'; end if;
 perform routero_private.legal_guardar(new.id,gen_random_uuid(),null,'registro',c->'documentos',
   (c->>'terminos')::boolean,(c->>'privacidad')::boolean,null,'alta_auth',new.email_confirmed_at is not null);
 return new;
end $$;
CREATE FUNCTION routero_private.legal_documento_validar() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
begin
 if tg_op <> 'INSERT' then raise exception 'documento inmutable: crear otra version' using errcode='42501'; end if;
 if new.sha256 <> encode(sha256(convert_to(new.contenido,'UTF8')),'hex') then raise exception 'huella legal invalida' using errcode='22023'; end if;
 return new;
end $$;
CREATE FUNCTION routero_private.legal_exigir() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
 if auth.uid() is null then raise exception 'requiere sesion' using errcode='42501'; end if;
 if (public.routero_legal_estado()->>'vigente')::boolean is distinct from true then
  raise exception 'falta aceptacion legal vigente' using errcode='42501'; end if;
end $$;
CREATE FUNCTION routero_private.legal_guardar(p_usuario uuid, p_evento uuid, p_empresa uuid, p_contexto text, p_documentos jsonb, p_terminos boolean, p_privacidad boolean, p_ocurrida_cliente timestamp with time zone, p_origen text, p_confirmado boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare t public.legal_documentos%rowtype; p public.legal_documentos%rowtype; viejo public.legal_aceptaciones%rowtype; docs jsonb; k text; d public.legal_documentos%rowtype;
begin
 if p_usuario is null or p_evento is null or p_terminos is distinct from true or p_privacidad is distinct from true then
  raise exception 'se requieren dos decisiones separadas' using errcode='22023'; end if;
 select * into t from public.legal_documentos where id=p_documentos->'terminos'->>'id' and tipo='terminos' and not borrador;
 if not found or t.sha256 is distinct from p_documentos->'terminos'->>'sha256' then raise exception 'terminos desconocidos o borrador' using errcode='22023'; end if;
 select * into p from public.legal_documentos where id=p_documentos->'privacidad'->>'id' and tipo='privacidad' and not borrador;
 if not found or p.sha256 is distinct from p_documentos->'privacidad'->>'sha256' then raise exception 'privacidad desconocida o borrador' using errcode='22023'; end if;
 docs := jsonb_build_object('terminos',jsonb_build_object('id',t.id,'sha256',t.sha256),
   'privacidad',jsonb_build_object('id',p.id,'sha256',p.sha256));
 foreach k in array array['cookies','reembolsos'] loop
  select * into d from public.legal_documentos where id=p_documentos->k->>'id' and tipo=k and not borrador;
  if not found or d.sha256 is distinct from p_documentos->k->>'sha256' then raise exception 'anexo desconocido o borrador' using errcode='22023';end if;
  docs:=docs||jsonb_build_object(k,jsonb_build_object('id',d.id,'sha256',d.sha256));
 end loop;
 if p_documentos is distinct from docs then raise exception 'documentos invalidos' using errcode='22023'; end if;
 insert into public.legal_aceptaciones(id,usuario_id,empresa_id,contexto,terminos_id,privacidad_id,documentos,
   acepto_terminos,reconocio_privacidad,ocurrida_cliente,correo_confirmado,origen,documentos_vigentes_al_recibir)
 values(p_evento,p_usuario,p_empresa,p_contexto,t.id,p.id,docs,true,true,p_ocurrida_cliente,p_confirmado,p_origen,
   coalesce((select habilitado and terminos_id=t.id and privacidad_id=p.id and cookies_id=docs->'cookies'->>'id'
      and reembolsos_id=docs->'reembolsos'->>'id' from routero_private.legal_vigencia where unico),false))
 on conflict(id) do nothing;
 select * into viejo from public.legal_aceptaciones where id=p_evento;
 if viejo.usuario_id is distinct from p_usuario or viejo.empresa_id is distinct from p_empresa or viejo.documentos is distinct from docs
  or viejo.contexto is distinct from p_contexto or viejo.ocurrida_cliente is distinct from p_ocurrida_cliente or viejo.origen is distinct from p_origen then
  raise exception 'id de aceptacion reutilizado' using errcode='22023'; end if;
 return jsonb_build_object('id',viejo.id,'fecha_servidor',viejo.fecha_servidor,'documentos',viejo.documentos,'correo_confirmado',viejo.correo_confirmado,
  'documentos_vigentes_al_recibir',viejo.documentos_vigentes_al_recibir);
end $$;

-- ---- Per-company customization: settings, special prices, templates, route view, custom fields, bases
CREATE FUNCTION public.routero_base_guardar(p_empresa uuid, p_op uuid, p_version integer, p_base jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.base_guardar(p_empresa, p_op, p_version, p_base) $$;
CREATE FUNCTION public.routero_guardar_personalizacion(p_empresa uuid, p_personalizacion jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO '' AS $$ select routero_private.guardar_personalizacion(p_empresa, p_personalizacion) $$;
CREATE FUNCTION public.routero_personalizacion(p_empresa uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO '' AS $$
  select jsonb_build_object('version', e.personalizacion_version, 'datos', e.personalizacion) from public.empresas e where e.id = p_empresa
$$;
CREATE FUNCTION routero_private.base_guardar(p_empresa uuid, p_op uuid, p_version integer, p_base jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  v_prev jsonb; v_id uuid; v_nuevos jsonb := '{}'; v_t text; v_tipos jsonb := null; v_e jsonb; v_final jsonb;
  v_lat numeric; v_lng numeric; v_version integer; v_revision bigint; v_resp jsonb; v_viejos jsonb;
begin
  perform routero_private.exigir_alguno(p_empresa, array['config:empresa','camiones:editar']);
  if p_version is null or p_version < 0 or jsonb_typeof(p_base) is distinct from 'object'
     or p_base - array['id','nombre','tipos','direccion','notas','lat','lng','activo','defecto_salida','defecto_estacionamiento'] <> '{}' then
    raise exception 'base invalida' using errcode = '22023';
  end if;
  v_prev := routero_private.reclamar_op(p_empresa, p_op, jsonb_build_array('base', p_version, p_base));
  if v_prev is not null then return v_prev; end if;

  v_id := routero_private.v_uuid(p_base, 'id');
  if p_version = 0 and (not p_base ? 'nombre' or not p_base ? 'tipos' or not p_base ? 'direccion') then
    raise exception 'base invalida' using errcode = '22023';
  end if;
  if p_base ? 'nombre' then
    if jsonb_typeof(p_base -> 'nombre') <> 'string' then raise exception 'campo invalido: nombre' using errcode = '22023'; end if;
    v_t := btrim(p_base ->> 'nombre');
    if length(v_t) not between 1 and 80 then raise exception 'campo invalido: nombre' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('nombre', v_t);
  end if;
  if p_base ? 'direccion' then
    if jsonb_typeof(p_base -> 'direccion') <> 'string' then raise exception 'campo invalido: direccion' using errcode = '22023'; end if;
    v_t := btrim(p_base ->> 'direccion');
    if length(v_t) not between 1 and 300 then raise exception 'campo invalido: direccion' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('direccion', v_t);
  end if;
  if p_base ? 'notas' then
    if jsonb_typeof(p_base -> 'notas') = 'null' then v_t := '';
    elsif jsonb_typeof(p_base -> 'notas') <> 'string' then raise exception 'campo invalido: notas' using errcode = '22023';
    else v_t := btrim(p_base ->> 'notas'); end if;
    if length(v_t) > 500 then raise exception 'campo invalido: notas' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('notas', v_t);
  end if;
  if p_base ? 'tipos' then
    v_tipos := p_base -> 'tipos';
    if jsonb_typeof(v_tipos) <> 'array' or jsonb_array_length(v_tipos) not between 1 and 2 then raise exception 'campo invalido: tipos' using errcode = '22023'; end if;
    for v_e in select * from jsonb_array_elements(v_tipos) loop
      if jsonb_typeof(v_e) <> 'string' or (v_e #>> '{}') not in ('salida','estacionamiento') then raise exception 'campo invalido: tipos' using errcode = '22023'; end if;
    end loop;
    if jsonb_array_length(v_tipos) = 2 and (v_tipos ->> 0) = (v_tipos ->> 1) then raise exception 'campo invalido: tipos' using errcode = '22023'; end if;
    v_nuevos := v_nuevos || jsonb_build_object('tipos', v_tipos);
  end if;
  -- coordenadas: las dos o ninguna; números reales en rango (las escribe la empresa, nunca salen del GPS del aparato)
  if p_base ? 'lat' or p_base ? 'lng' then
    if not (p_base ? 'lat' and p_base ? 'lng') then raise exception 'campo invalido: lat/lng' using errcode = '22023'; end if;
    if jsonb_typeof(p_base -> 'lat') = 'null' and jsonb_typeof(p_base -> 'lng') = 'null' then
      v_nuevos := v_nuevos || jsonb_build_object('lat', null, 'lng', null);
    else
      if jsonb_typeof(p_base -> 'lat') <> 'number' or jsonb_typeof(p_base -> 'lng') <> 'number' then raise exception 'campo invalido: lat/lng' using errcode = '22023'; end if;
      v_lat := (p_base ->> 'lat')::numeric; v_lng := (p_base ->> 'lng')::numeric;
      if v_lat < -90 or v_lat > 90 or v_lng < -180 or v_lng > 180 then raise exception 'campo invalido: lat/lng' using errcode = '22023'; end if;
      v_nuevos := v_nuevos || jsonb_build_object('lat', round(v_lat, 6), 'lng', round(v_lng, 6));
    end if;
  end if;
  foreach v_t in array array['activo','defecto_salida','defecto_estacionamiento'] loop
    if p_base ? v_t then
      if jsonb_typeof(p_base -> v_t) <> 'boolean' then raise exception 'campo invalido: %', v_t using errcode = '22023'; end if;
      v_nuevos := v_nuevos || jsonb_build_object(v_t, (p_base ->> v_t)::boolean);
    end if;
  end loop;

  -- estado final (lo de antes + lo nuevo) coherente: una base predeterminada de un tipo debe ser de ese tipo y estar activa
  if p_version = 0 then
    v_final := jsonb_build_object('activo', true, 'defecto_salida', false, 'defecto_estacionamiento', false, 'notas', '', 'lat', null, 'lng', null) || v_nuevos;
    if (select count(*) from public.bases b where b.empresa_id = p_empresa) >= 100 then raise exception 'demasiadas bases' using errcode = '22023'; end if;
  else
    select b.datos into v_viejos from public.bases b where b.empresa_id = p_empresa and b.id = v_id;
    if v_viejos is null then
      return routero_private.guardar_respuesta(p_empresa, p_op, jsonb_build_object('estado', 'conflicto'));
    end if;
    v_final := v_viejos || v_nuevos;
  end if;
  if ((v_final ->> 'defecto_salida')::boolean and (not (v_final -> 'tipos') ? 'salida' or not (v_final ->> 'activo')::boolean))
     or ((v_final ->> 'defecto_estacionamiento')::boolean and (not (v_final -> 'tipos') ? 'estacionamiento' or not (v_final ->> 'activo')::boolean)) then
    raise exception 'campo invalido: predeterminada' using errcode = '22023';
  end if;

  if p_version = 0 then
    insert into public.bases(empresa_id, id, datos) values (p_empresa, v_id, v_final)
      on conflict do nothing returning version into v_version;
  else
    update public.bases set datos = datos || v_nuevos, version = version + 1
      where empresa_id = p_empresa and id = v_id and version = p_version returning version into v_version;
  end if;
  if v_version is null then
    return routero_private.guardar_respuesta(p_empresa, p_op, jsonb_build_object('estado', 'conflicto'));
  end if;
  -- una sola predeterminada por tipo: las demás la pierden (su versión sube y la cambios_desde las reparte)
  if (v_final ->> 'defecto_salida')::boolean and p_base ? 'defecto_salida' then
    update public.bases set datos = datos || '{"defecto_salida":false}', version = version + 1
      where empresa_id = p_empresa and id <> v_id and datos ->> 'defecto_salida' = 'true';
  end if;
  if (v_final ->> 'defecto_estacionamiento')::boolean and p_base ? 'defecto_estacionamiento' then
    update public.bases set datos = datos || '{"defecto_estacionamiento":false}', version = version + 1
      where empresa_id = p_empresa and id <> v_id and datos ->> 'defecto_estacionamiento' = 'true';
  end if;
  select revision into v_revision from public.routero_senal where empresa_id = p_empresa;
  v_resp := jsonb_build_object('estado', 'aplicada', 'base_id', v_id, 'version', v_version, 'revision', v_revision);
  return routero_private.guardar_respuesta(p_empresa, p_op, v_resp);
end $$;
CREATE FUNCTION routero_private.cambios_desde_sin_bases(p_empresa uuid, p_revision bigint, p_limite integer DEFAULT 200) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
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
end $_$;
CREATE FUNCTION routero_private.guardar_personalizacion(p_empresa uuid, p_personalizacion jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_actual jsonb;
begin
  perform routero_private.exigir_permiso(p_empresa, 'config:empresa');
  select coalesce(e.personalizacion #> '{campos,productos}', '[]'::jsonb) into v_actual from public.empresas e where e.id = p_empresa;
  if coalesce(p_personalizacion #> '{campos,productos}', '[]'::jsonb) is distinct from coalesce(v_actual, '[]'::jsonb)
     and not routero_private.puede(p_empresa, 'catalogo:editar') then
    raise exception 'permiso insuficiente: catalogo:editar' using errcode = '42501';
  end if;
  return routero_private.guardar_personalizacion_sin_catalogo(p_empresa, p_personalizacion);
end $$;
CREATE FUNCTION routero_private.guardar_personalizacion_sin_catalogo(p_empresa uuid, p_personalizacion jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_version integer;
begin
  perform routero_private.exigir_permiso(p_empresa, 'config:empresa');
  perform routero_private.validar_personalizacion(p_personalizacion);
  update public.empresas set personalizacion = p_personalizacion, personalizacion_version = personalizacion_version + 1
    where id = p_empresa returning personalizacion_version into v_version;
  return jsonb_build_object('estado', 'aplicada', 'version', v_version);
end $$;
CREATE FUNCTION routero_private.precio_especial(p_empresa uuid, p_cliente uuid, p_variante uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select (c.datos->'precios_especiales'->>p_variante::text)::bigint
  from public.clientes c where c.empresa_id=p_empresa and c.id=p_cliente
$$;
CREATE FUNCTION routero_private.validar_cambios_sin_campos(p_empresa uuid, p_entidad text, p_cambios jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_t text;
begin
  if p_entidad = 'productos' and p_cambios ? 'categoria' then
    v_t := routero_private.v_texto(p_cambios, 'categoria', 120);
    if v_t is null then raise exception 'campo invalido: categoria' using errcode = '22023'; end if;
  end if;
  perform routero_private.validar_cambios_sin_piloto(p_empresa, p_entidad,
    case when p_entidad = 'productos' then p_cambios - 'categoria' else p_cambios end);
end $$;
CREATE FUNCTION routero_private.validar_cambios_sin_especiales(p_empresa uuid, p_entidad text, p_cambios jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  perform routero_private.validar_cambios_sin_fotos(p_empresa, p_entidad,
    case when p_entidad = 'productos' then p_cambios - 'foto' else p_cambios end);
end $$;
CREATE FUNCTION routero_private.validar_personalizacion(p jsonb) RETURNS void LANGUAGE plpgsql SET search_path TO '' AS $_$
declare ent text; v jsonb; l jsonb; e jsonb; ids text[]; etq text;
begin
  perform routero_private.validar_personalizacion_sin_campos(p - 'campos');
  if jsonb_typeof(p) = 'object' and p ? 'campos' then
    v := p->'campos';
    if jsonb_typeof(v) <> 'object' or v - array['clientes','productos'] <> '{}' then raise exception 'personalizacion invalida: campos' using errcode = '22023'; end if;
    for ent in select jsonb_object_keys(v) loop
      l := v->ent;
      if jsonb_typeof(l) <> 'array' or jsonb_array_length(l) > 20 then raise exception 'personalizacion invalida: lista de campos de %', ent using errcode = '22023'; end if;
      ids := array[]::text[];
      for e in select value from jsonb_array_elements(l) loop
        if jsonb_typeof(e) <> 'object' or e - array['id','etiqueta','tipo','requerido','activo'] <> '{}' then raise exception 'personalizacion invalida: campo de %', ent using errcode = '22023'; end if;
        if jsonb_typeof(e->'id') is distinct from 'string' or (e->>'id') !~ '^f[a-z0-9]{3,15}$' or (e->>'id') = any (ids) then raise exception 'personalizacion invalida: id de campo' using errcode = '22023'; end if;
        ids := ids || (e->>'id');
        etq := e->>'etiqueta';
        if jsonb_typeof(e->'etiqueta') is distinct from 'string' or length(etq) not between 1 and 40 or etq ~ '[\x01-\x1f\x7f<>]' or btrim(etq) = '' then raise exception 'personalizacion invalida: etiqueta de campo' using errcode = '22023'; end if;
        if jsonb_typeof(e->'tipo') is distinct from 'string' or (e->>'tipo') <> all (array['texto','numero','sino']) then raise exception 'personalizacion invalida: tipo de campo' using errcode = '22023'; end if;
        if e ? 'requerido' and jsonb_typeof(e->'requerido') <> 'boolean' then raise exception 'personalizacion invalida: requerido' using errcode = '22023'; end if;
        if e ? 'activo' and jsonb_typeof(e->'activo') <> 'boolean' then raise exception 'personalizacion invalida: activo' using errcode = '22023'; end if;
      end loop;
    end loop;
  end if;
end $_$;
CREATE FUNCTION routero_private.validar_personalizacion_sin_campos(p jsonb) RETURNS void LANGUAGE plpgsql SET search_path TO '' AS $$
begin
  perform routero_private.validar_personalizacion_sin_plantilla(p-'plantilla');
  if length(p::text)>20000 then raise exception 'personalizacion invalida: demasiado grande' using errcode='22023'; end if;
  if p ? 'plantilla' and (jsonb_typeof(p->'plantilla') is distinct from 'string' or coalesce(p->>'plantilla','') <> all(array['bebidas','abarrotes','panaderia','desechables','generica'])) then
    raise exception 'personalizacion invalida: plantilla' using errcode='22023';
  end if;
end $$;
CREATE FUNCTION routero_private.validar_personalizacion_sin_plantilla(p jsonb) RETURNS void LANGUAGE plpgsql SET search_path TO '' AS $_$
declare
  k text; k2 text; v jsonb; w jsonb; e jsonb;
  c_voc text[] := array['cliente','vehiculo','unidad','pedido','chofer','vendedor','producto','ruta'];
  c_mod text[] := array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar','sheets'];
  c_rec text[] := array['vendedor','zona','entrega','telefonoCliente','telefonoEmpresa','notas','desglosePagos','firma'];
  c_tar text[] := array['ventasHoy','cajasHoy','cartera','stockBajo','entregasHoy','entregasManana','ultimosTickets','deudores','productosBajos'];
  c_ord text[] := array['categoria','az','za','precioAsc','precioDesc','vendidos','existencias','recientes'];
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'personalizacion invalida: no es un objeto' using errcode = '22023'; end if;
  if length(p::text) > 20000 then raise exception 'personalizacion invalida: demasiado grande' using errcode = '22023'; end if;
  if p - array['v','vocabulario','modulos','vistas','recibo','aspecto'] <> '{}' then raise exception 'personalizacion invalida: clave desconocida' using errcode = '22023'; end if;
  if p ? 'v' and (jsonb_typeof(p->'v') <> 'number' or (p->>'v') !~ '^[1-9][0-9]?$') then raise exception 'personalizacion invalida: version' using errcode = '22023'; end if;

  if p ? 'vocabulario' then
    v := p->'vocabulario';
    if jsonb_typeof(v) <> 'object' then raise exception 'personalizacion invalida: vocabulario' using errcode = '22023'; end if;
    for k in select jsonb_object_keys(v) loop
      if not k = any (c_voc) then raise exception 'personalizacion invalida: concepto %', left(k, 40) using errcode = '22023'; end if;
      e := v->k;
      if jsonb_typeof(e) <> 'object' or e - array['s','p','g'] <> '{}' then raise exception 'personalizacion invalida: concepto %', k using errcode = '22023'; end if;
      if e ? 's' and (jsonb_typeof(e->'s') <> 'string' or length(e->>'s') not between 1 and 30 or (e->>'s') ~ '[\x01-\x1f\x7f<>]') then raise exception 'personalizacion invalida: singular de %', k using errcode = '22023'; end if;
      if e ? 'p' and (jsonb_typeof(e->'p') <> 'string' or length(e->>'p') not between 1 and 30 or (e->>'p') ~ '[\x01-\x1f\x7f<>]') then raise exception 'personalizacion invalida: plural de %', k using errcode = '22023'; end if;
      if e ? 'g' and coalesce(e->>'g', '') <> all (array['m','f']) then raise exception 'personalizacion invalida: genero de %', k using errcode = '22023'; end if;
    end loop;
  end if;

  if p ? 'modulos' then
    v := p->'modulos';
    if jsonb_typeof(v) <> 'object' then raise exception 'personalizacion invalida: modulos' using errcode = '22023'; end if;
    for k in select jsonb_object_keys(v) loop
      if not k = any (c_mod) or jsonb_typeof(v->k) <> 'boolean' then raise exception 'personalizacion invalida: modulo %', left(k, 40) using errcode = '22023'; end if;
    end loop;
  end if;

  if p ? 'vistas' then
    v := p->'vistas';
    if jsonb_typeof(v) <> 'object' or v - array['pos','inicio','ruta'] <> '{}' then raise exception 'personalizacion invalida: vistas' using errcode = '22023'; end if;
    if v ? 'pos' then
      w := v->'pos';
      if jsonb_typeof(w) <> 'object' or w - array['vista','orden','foto','existencias','precio','sku'] <> '{}' then raise exception 'personalizacion invalida: vista del punto de venta' using errcode = '22023'; end if;
      if w ? 'vista' and coalesce(w->>'vista', '') <> all (array['lista','cuadricula','categorias']) then raise exception 'personalizacion invalida: vista' using errcode = '22023'; end if;
      if w ? 'orden' and coalesce(w->>'orden', '') <> all (c_ord) then raise exception 'personalizacion invalida: orden' using errcode = '22023'; end if;
      for k2 in select unnest(array['foto','existencias','precio','sku']) loop
        if w ? k2 and jsonb_typeof(w->k2) <> 'boolean' then raise exception 'personalizacion invalida: %', k2 using errcode = '22023'; end if;
      end loop;
    end if;
    if v ? 'ruta' then
      w := v->'ruta';
      if jsonb_typeof(w) <> 'object' or w - array['modo','campos'] <> '{}' then raise exception 'personalizacion invalida: vista de la ruta' using errcode = '22023'; end if;
      if w ? 'modo' and coalesce(w->>'modo', '') <> all (array['lista','zona']) then raise exception 'personalizacion invalida: modo de la ruta' using errcode = '22023'; end if;
      if w ? 'campos' then
        e := w->'campos';
        if jsonb_typeof(e) <> 'object' then raise exception 'personalizacion invalida: campos de la ruta' using errcode = '22023'; end if;
        for k2 in select jsonb_object_keys(e) loop
          if not k2 = any (array['direccion','telefono','saldo','productos','notas']) or jsonb_typeof(e->k2) <> 'boolean' then raise exception 'personalizacion invalida: campo de la ruta %', left(k2, 40) using errcode = '22023'; end if;
        end loop;
      end if;
    end if;
    if v ? 'inicio' then
      w := v->'inicio';
      if jsonb_typeof(w) <> 'array' or jsonb_array_length(w) > 20 then raise exception 'personalizacion invalida: tarjetas del inicio' using errcode = '22023'; end if;
      for e in select value from jsonb_array_elements(w) loop
        if jsonb_typeof(e) <> 'string' or not (e #>> '{}') = any (c_tar) then raise exception 'personalizacion invalida: tarjeta del inicio' using errcode = '22023'; end if;
      end loop;
    end if;
  end if;

  if p ? 'recibo' then
    v := p->'recibo';
    if jsonb_typeof(v) <> 'object' then raise exception 'personalizacion invalida: recibo' using errcode = '22023'; end if;
    for k in select jsonb_object_keys(v) loop
      if not k = any (c_rec) or jsonb_typeof(v->k) <> 'boolean' then raise exception 'personalizacion invalida: campo del recibo %', left(k, 40) using errcode = '22023'; end if;
    end loop;
  end if;

  if p ? 'aspecto' then
    v := p->'aspecto';
    if jsonb_typeof(v) <> 'object' or v - array['tema','fuente'] <> '{}' then raise exception 'personalizacion invalida: aspecto' using errcode = '22023'; end if;
    if v ? 'tema' and coalesce(v->>'tema', '') <> all (array['claro','oscuro','auto']) then raise exception 'personalizacion invalida: tema' using errcode = '22023'; end if;
    if v ? 'fuente' and coalesce(v->>'fuente', '') <> all (array['estandar','grande','clasica']) then raise exception 'personalizacion invalida: tipografia' using errcode = '22023'; end if;
  end if;
end $_$;
CREATE FUNCTION routero_private.validate_custom_field_record_values() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  v_definiciones jsonb;
  v_campos jsonb;
  v_previos jsonb := '{}'::jsonb;
  v_clave text;
  v_valor jsonb;
  v_definicion jsonb;
  v_tipo text;
  v_historico_igual boolean;
begin
  if jsonb_typeof(new.datos) is distinct from 'object' then
    raise exception 'invalid record data' using errcode = '22023';
  end if;

  if not (new.datos ? 'campos') then
    return new;
  end if;

  v_campos := new.datos->'campos';
  if jsonb_typeof(v_campos) is distinct from 'object' then
    raise exception 'invalid custom fields object' using errcode = '22023';
  end if;

  if tg_op = 'UPDATE'
     and old.empresa_id = new.empresa_id
     and old.id = new.id
     and jsonb_typeof(old.datos->'campos') = 'object' then
    v_previos := old.datos->'campos';
  end if;

  select case
    when jsonb_typeof(e.personalizacion #> array['campos', tg_table_name]) = 'array'
      then e.personalizacion #> array['campos', tg_table_name]
    else '[]'::jsonb
  end
    into v_definiciones
    from public.empresas as e
   where e.id = new.empresa_id;
  v_definiciones := coalesce(v_definiciones, '[]'::jsonb);

  for v_clave, v_valor in select key, value from jsonb_each(v_campos) loop
    v_definicion := null;
    select d.value into v_definicion
      from jsonb_array_elements(v_definiciones) as d(value)
     where d.value->>'id' = v_clave
     limit 1;

    v_historico_igual := v_previos ? v_clave
      and v_previos->v_clave = v_valor;
    if v_historico_igual then
      continue;
    end if;

    if v_definicion is null then
      raise exception 'undefined custom-field id for %', tg_table_name using errcode = '22023';
    end if;

    v_tipo := v_definicion->>'tipo';
    if (case v_tipo
         when 'texto' then jsonb_typeof(v_valor) is distinct from 'string'
         when 'numero' then jsonb_typeof(v_valor) is distinct from 'number'
         when 'sino' then jsonb_typeof(v_valor) is distinct from 'boolean'
         else true
       end) then
      raise exception 'invalid custom-field type for %', v_clave using errcode = '22023';
    end if;
  end loop;

  return new;
end $$;

-- ---- Operator panel
CREATE FUNCTION public.routero_panel(p_empresa uuid, p_periodo text DEFAULT 'hoy'::text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.panel(p_empresa uuid, p_periodo text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare
  cfg jsonb; ini date; fin date; hoy date; desde timestamptz; hasta timestamptz;
  cobros boolean; entregas boolean; resultado jsonb;
begin
  if not exists (
    select 1 from public.membresias m join public.perfiles p
      on p.empresa_id=m.empresa_id and p.id=m.perfil_id
    where m.empresa_id=p_empresa and m.usuario_id=auth.uid() and m.activa
      and p.alcance_ventas='todas' and 'ver:ventas'=any(p.permisos)
  ) then raise exception 'sin permiso para el panel' using errcode='42501'; end if;
  select personalizacion into cfg from public.empresas where id=p_empresa;
  if cfg #> '{modulos,reportes}' = 'false'::jsonb then
    raise exception 'reportes desactivados' using errcode='42501';
  end if;
  cobros := coalesce(cfg #> '{modulos,cobros}' <> 'false'::jsonb,true);
  entregas := coalesce(cfg #> '{modulos,entregas}' <> 'false'::jsonb,true);
  hoy := routero_private.hoy_empresa(p_empresa);
  case p_periodo
    when 'hoy' then ini:=hoy;
    when 'semana' then ini:=date_trunc('week',hoy::timestamp)::date;
    when 'mes' then ini:=date_trunc('month',hoy::timestamp)::date;
    else raise exception 'periodo invalido' using errcode='22023';
  end case;
  -- Semana y mes hasta hoy inclusive; medianoches en la zona de la empresa (incluye DST).
  fin := hoy+1;
  desde := ini::timestamp at time zone routero_private.zona_empresa(p_empresa);
  hasta := fin::timestamp at time zone routero_private.zona_empresa(p_empresa);
  with
  unidades as (
    select l.venta_id,sum(l.cantidad)::bigint as unidades
    from public.lineas_venta l where l.empresa_id=p_empresa group by l.venta_id
  ),
  ventas as (
    select v.*,coalesce(u.unidades,0) as unidades
    from public.ventas v left join unidades u on u.venta_id=v.id
    where v.empresa_id=p_empresa and v.estado='activa'
  ),
  ultima_entrega as (
    select distinct on (p.venta_id) p.venta_id,p.estado
    from public.paradas p join public.rutas r on r.empresa_id=p.empresa_id and r.id=p.ruta_id
    where entregas and p.empresa_id=p_empresa
    order by p.venta_id,r.fecha desc,p.revision desc,p.id
  ),
  periodo as (
    select v.*,u.estado as estado_entrega from ventas v left join ultima_entrega u on u.venta_id=v.id
    where v.creada_en>=desde and v.creada_en<hasta
  ),
  vendedores as (
    select v.creada_por as usuario_id,
      coalesce(nullif(max(a.raw_user_meta_data->>'nombre'),''),'Usuario '||left(v.creada_por::text,8),'Sin asignar') as nombre,
      count(*) as ventas, sum(v.total_centavos) as total_centavos,sum(v.unidades) as unidades,
      case when cobros then sum(v.pagado_centavos) end as cobrado_centavos,
      case when cobros then sum(v.total_centavos-v.pagado_centavos) end as saldo_centavos,
      count(*) filter(where v.bajo_lista) as bajo_lista,
      count(*) filter(where v.bajo_lista and v.datos->>'precio_especial_aplicado'='true') as precio_especial,
      count(*) filter(where v.bajo_lista and v.datos->>'cambio_manual_precio'='true') as cambio_manual,
      case when entregas then count(*) filter(where v.estado_entrega='entregada') end as entregadas,
      case when entregas then count(*) filter(where v.estado_entrega='pendiente' or v.estado_entrega is null) end as pendientes,
      case when entregas then count(*) filter(where v.estado_entrega='incidencia') end as incidencias
    from periodo v left join auth.users a on a.id=v.creada_por group by v.creada_por
  ),
  -- Una venta se cuenta una vez: su última parada del periodo. No suma pagos x líneas x paradas.
  asignadas as (
    select distinct on (p.venta_id) r.chofer_id,p.estado as estado_parada,v.*
    from public.paradas p join public.rutas r on r.empresa_id=p.empresa_id and r.id=p.ruta_id
    join ventas v on v.id=p.venta_id
    where entregas and p.empresa_id=p_empresa and r.fecha>=ini and r.fecha<fin
    order by p.venta_id,r.fecha desc,p.revision desc,p.id
  ),
  choferes as (
    select v.chofer_id as usuario_id,
      coalesce(nullif(max(a.raw_user_meta_data->>'nombre'),''),'Usuario '||left(v.chofer_id::text,8)) as nombre,
      count(*) as ventas,sum(v.total_centavos) as total_centavos,sum(v.unidades) as unidades,
      case when cobros then sum(v.pagado_centavos) end as cobrado_centavos,
      case when cobros then sum(v.total_centavos-v.pagado_centavos) end as saldo_centavos,
      count(*) filter(where v.estado_parada='entregada') as entregadas,
      count(*) filter(where v.estado_parada='pendiente') as pendientes,
      count(*) filter(where v.estado_parada='incidencia') as incidencias,
      count(*) filter(where v.bajo_lista) as bajo_lista,
      count(*) filter(where v.bajo_lista and v.datos->>'precio_especial_aplicado'='true') as precio_especial,
      count(*) filter(where v.bajo_lista and v.datos->>'cambio_manual_precio'='true') as cambio_manual
    from asignadas v left join auth.users a on a.id=v.chofer_id group by v.chofer_id
  ),
  cobrado as (
    select coalesce(sum(p.monto_centavos),0) as total
    from public.pagos p join ventas v on v.id=p.venta_id
    where cobros and p.empresa_id=p_empresa and p.estado='vigente' and p.creado_en>=desde and p.creado_en<hasta
  )
  select jsonb_build_object(
    'periodo',p_periodo,'desde',ini,'hasta',hoy,'zona',routero_private.zona_empresa(p_empresa),
    'modulos',jsonb_build_object('cobros',cobros,'entregas',entregas),
    'resumen',jsonb_build_object('ventas',(select count(*) from periodo),
      'total_centavos',(select coalesce(sum(total_centavos),0) from periodo),
      'unidades',(select coalesce(sum(unidades),0) from periodo),
      'cobrado_centavos',case when cobros then (select coalesce(sum(pagado_centavos),0) from periodo) end,
      'saldo_centavos',case when cobros then (select coalesce(sum(total_centavos-pagado_centavos),0) from periodo) end,
      'cobros_periodo_centavos',case when cobros then (select total from cobrado) end,
      'entregadas',case when entregas then (select count(*) from asignadas where estado_parada='entregada') end,
      'pendientes',case when entregas then (select count(*) from asignadas where estado_parada='pendiente') end,
      'incidencias',case when entregas then (select count(*) from asignadas where estado_parada='incidencia') end),
    'vendedores',coalesce((select jsonb_agg(to_jsonb(s) order by s.total_centavos desc,s.nombre,s.usuario_id) from vendedores s),'[]'::jsonb),
    'choferes',coalesce((select jsonb_agg(to_jsonb(s) order by s.total_centavos desc,s.nombre,s.usuario_id) from choferes s),'[]'::jsonb)
  ) into resultado;
  return resultado;
end $$;

-- ---- Import from the pilot
CREATE FUNCTION routero_private.validar_cambios_sin_piloto(p_empresa uuid, p_entidad text, p_cambios jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare v jsonb; k text; valor jsonb;
begin
  perform routero_private.validar_cambios_sin_especiales(p_empresa,p_entidad,
    case when p_entidad='clientes' then p_cambios-'precios_especiales' else p_cambios end);
  if p_entidad='clientes' and p_cambios ? 'precios_especiales' then
    perform routero_private.exigir_permiso(p_empresa,'catalogo:editar');
    v:=p_cambios->'precios_especiales';
    if jsonb_typeof(v) is distinct from 'object' then raise exception 'precios especiales invalidos' using errcode='22023'; end if;
    if (select count(*) from jsonb_object_keys(v)) > 2000 then raise exception 'demasiados precios especiales' using errcode='22023'; end if;
    for k,valor in select * from jsonb_each(v) loop
      if k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or jsonb_typeof(valor) is distinct from 'number' or (valor#>>'{}') !~ '^[0-9]{1,11}$' then
        raise exception 'precio especial invalido' using errcode='22023';
      end if;
      if (valor#>>'{}')::numeric not between 1 and 10000000000 or not exists(select 1 from public.variantes x where x.empresa_id=p_empresa and x.id=k::uuid) then
        raise exception 'precio especial invalido' using errcode='22023';
      end if;
    end loop;
  end if;
end $_$;

-- ---- Account and company deletion
CREATE FUNCTION public.routero_borrado_completar(p_id uuid, p_lease uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare b routero_private.borrados%rowtype;
begin
 select * into b from routero_private.borrados where id=p_id and lease=p_lease and lease_hasta>now() and estado='datos_borrados' for update;
 if not found then raise exception 'lease o estado invalido' using errcode='42501'; end if;
 if b.tipo='cuenta' and exists(select 1 from auth.users where id=b.usuario_id) then
   raise exception 'falta eliminar Auth' using errcode='55000'; end if;
 update routero_private.borrados set estado='completo',finalizada_en=now(),objetos_compartidos='[]',lease=null,lease_hasta=null where id=b.id;
end $$;
CREATE FUNCTION public.routero_borrado_datos(p_id uuid, p_lease uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare b routero_private.borrados%rowtype; e uuid; t text; evento record;
begin
 select * into b from routero_private.borrados where id=p_id and lease=p_lease and lease_hasta>now() for update;
 if not found then raise exception 'lease invalido' using errcode='42501'; end if;
 if b.estado='datos_borrados' then return; end if;
 if b.objetos_compartidos<>'[]'::jsonb then raise exception 'faltan fotos compartidas' using errcode='55000';end if;
 if exists(select 1 from storage.objects o where o.bucket_id='routero-fotos' and split_part(o.name,'/',1)=any(array(select x::text from unnest(b.empresas)x))) then
   raise exception 'faltan fotos por borrar' using errcode='55000'; end if;
 -- La evidencia se separa del uso ordinario y tiene vencimiento obligatorio. No se conservan ventas del negocio eliminado.
 for evento in select * from public.legal_aceptaciones where empresa_id=any(b.empresas) or (b.tipo='cuenta' and usuario_id=b.usuario_id) loop
   if b.evidencia_dias>0 then
     insert into routero_private.evidencia_retenida(id,evento,vence,fundamento)
       values(evento.id,to_jsonb(evento),b.creada_en+make_interval(days=>b.evidencia_dias),b.fundamento) on conflict(id) do nothing;
   end if;
 end loop;
 delete from public.legal_aceptaciones where empresa_id=any(b.empresas) or (b.tipo='cuenta' and usuario_id=b.usuario_id);
 foreach e in array b.empresas loop
   -- Orden de dependencias explícito: si una tabla nueva falta, el FK revierte TODO y permite corregir/reintentar.
   delete from public.paradas where empresa_id=e;
   delete from public.rutas where empresa_id=e;
   delete from public.pagos where empresa_id=e;
   delete from public.lineas_venta where empresa_id=e;
   delete from public.movimientos where empresa_id=e;
   delete from routero_private.costos where empresa_id=e;
   delete from public.ventas where empresa_id=e;
   delete from public.variantes where empresa_id=e;
   delete from public.productos where empresa_id=e;
   delete from public.clientes where empresa_id=e;
   delete from public.bases where empresa_id=e;
   delete from public.camiones where empresa_id=e;
   delete from public.config where empresa_id=e;
   delete from routero_private.invitaciones where empresa_id=e;
   delete from public.membresias where empresa_id=e;
   delete from public.perfiles where empresa_id=e;
   delete from routero_private.operaciones_aplicadas where empresa_id=e;
   delete from routero_private.auditoria where empresa_id=e;
   delete from routero_private.bajas where empresa_id=e;
   delete from routero_private.contadores where empresa_id=e;
   delete from public.routero_senal where empresa_id=e;
   delete from public.empresas where id=e;
 end loop;
 if b.tipo='cuenta' then
   delete from routero_private.operaciones_aplicadas where usuario_id=b.usuario_id;
   update routero_private.auditoria set usuario_id=null,motivo=null,detalle='{}' where usuario_id=b.usuario_id;
   update public.ventas set datos=datos-array['vendedor','creadaPor','correoVendedor'] where creada_por=b.usuario_id;
   update public.pagos set datos=datos-array['vendedor','usuario','correo'] where usuario_id=b.usuario_id;
   update public.rutas set datos=datos-array['chofer','choferNombre'],chofer_id=null where chofer_id=b.usuario_id;
   delete from routero_private.invitaciones where correo=(select email from auth.users where id=b.usuario_id);
   delete from public.membresias where usuario_id=b.usuario_id;
 end if;
 update routero_private.borrados set estado='datos_borrados' where id=b.id;
end $$;
CREATE FUNCTION public.routero_borrado_objeto_listo(p_id uuid, p_lease uuid, p_nombre text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
 update routero_private.borrados b set objetos_compartidos=coalesce((
   select jsonb_agg(x) from jsonb_array_elements(b.objetos_compartidos)x where x->>'name'<>p_nombre
 ),'[]') where b.id=p_id and b.lease=p_lease and b.lease_hasta>now();
 if not found then raise exception 'lease invalido' using errcode='42501';end if;
end $$;
CREATE FUNCTION public.routero_borrado_tomar(p_id uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare b routero_private.borrados%rowtype; fotos jsonb;
begin
 delete from routero_private.evidencia_retenida where vence<=now();
 delete from routero_private.borrados where estado='completo' and finalizada_en<now()-interval '30 days';
 select * into b from routero_private.borrados where estado<>'completo' and (p_id is null or id=p_id)
   and (lease_hasta is null or lease_hasta<now()) order by creada_en for update skip locked limit 1;
 if not found then return null; end if;
 update routero_private.borrados set lease=gen_random_uuid(),lease_hasta=now()+interval '10 minutes',
   estado=case when estado='pendiente' then 'procesando' else estado end where id=b.id returning * into b;
 select coalesce(jsonb_agg(o.name),'[]') into fotos from storage.objects o where o.bucket_id='routero-fotos'
   and split_part(o.name,'/',1)=any(array(select x::text from unnest(b.empresas)x));
 return to_jsonb(b)||jsonb_build_object('fotos',fotos);
end $$;
CREATE FUNCTION public.routero_estado_borrado(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select jsonb_build_object('id',b.id,'tipo',b.tipo,'estado',b.estado,'locales',b.locales)
 from routero_private.borrados b where b.id=p_id and b.usuario_id=auth.uid()
$$;
CREATE FUNCTION public.routero_politica_borrado() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select coalesce((select jsonb_build_object('configurada',true,'evidencia_dias',evidencia_dias,'fundamento',fundamento)
 from routero_private.politica_borrado where unico),jsonb_build_object('configurada',false))
$$;
CREATE FUNCTION public.routero_solicitar_borrado(p_tipo text, p_confirmacion text, p_empresa uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
 u uuid:=auth.uid(); b routero_private.borrados%rowtype; pol routero_private.politica_borrado%rowtype;
 empresas uuid[]:='{}'; locales uuid[]:='{}'; e record; sucesor uuid; objetos jsonb;
begin
 if u is null or not exists(select 1 from auth.users where id=u) then raise exception 'requiere sesion' using errcode='42501'; end if;
 if p_tipo is null or p_tipo not in ('cuenta','empresa') or p_confirmacion is distinct from
   (case p_tipo when 'cuenta' then 'ELIMINAR MI CUENTA' else 'ELIMINAR EMPRESA' end) then
   raise exception 'escriba la confirmacion exacta' using errcode='22023';
 end if;
 if (p_tipo='cuenta' and p_empresa is not null) or (p_tipo='empresa' and p_empresa is null) then
   raise exception 'solicitud invalida' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 select * into b from routero_private.borrados where usuario_id=u and tipo=p_tipo
   and empresa_id is not distinct from p_empresa and estado<>'completo' order by creada_en desc limit 1;
 if found then return jsonb_build_object('id',b.id,'estado',b.estado,'locales',b.locales); end if;
 if exists(select 1 from routero_private.borrados where usuario_id=u and tipo='cuenta' and estado<>'completo') then
   raise exception 'su cuenta ya se esta eliminando' using errcode='55000'; end if;
 select * into pol from routero_private.politica_borrado where unico;
 if not found then raise exception 'falta configurar la politica de conservacion; contacte a soporte' using errcode='55000'; end if;
 if p_tipo='empresa' then
   perform 1 from public.empresas where id=p_empresa for update;
   perform 1 from public.membresias where empresa_id=p_empresa order by usuario_id for update;
   perform 1 from public.perfiles where empresa_id=p_empresa order by id for share;
   if not routero_private.puede(p_empresa,'equipo:gestionar') or
      not exists(select 1 from public.empresas where id=p_empresa and creador_id=u) then
     raise exception 'solo el propietario puede eliminar la empresa' using errcode='42501'; end if;
   empresas:=array[p_empresa];locales:=empresas;
 else
   -- Bloqueo estable, también contra cambios de perfiles/gestión y solicitudes paralelas.
   perform 1 from public.empresas where id in(select empresa_id from public.membresias where usuario_id=u) order by id for update;
   perform 1 from public.membresias where empresa_id in(select empresa_id from public.membresias where usuario_id=u) order by empresa_id,usuario_id for update;
   perform 1 from public.perfiles where empresa_id in(select empresa_id from public.membresias where usuario_id=u) order by empresa_id,id for share;
   for e in select distinct m.empresa_id from public.membresias m where m.usuario_id=u order by m.empresa_id loop
     locales:=array_append(locales,e.empresa_id);
     if exists(select 1 from public.membresias where empresa_id=e.empresa_id and usuario_id<>u) then
       if not routero_private.tiene_gestion(e.empresa_id,'equipo:gestionar',u) or not routero_private.tiene_gestion(e.empresa_id,'perfiles:editar',u) then
         raise exception 'Transfiera la gestion en Equipo o elimine la empresa primero; es el ultimo gestor.' using errcode='23514'; end if;
       if exists(select 1 from public.empresas where id=e.empresa_id and creador_id=u) then
         select m.usuario_id into sucesor from public.membresias m join public.perfiles p on p.empresa_id=m.empresa_id and p.id=m.perfil_id
           where m.empresa_id=e.empresa_id and m.usuario_id<>u and m.activa and p.permisos @> array['equipo:gestionar','perfiles:editar']
           order by m.usuario_id limit 1;
         if sucesor is null then raise exception 'Asigne a otra persona ambos permisos de gestion antes de salir.' using errcode='23514'; end if;
         update public.empresas set creador_id=sucesor where id=e.empresa_id;
       end if;
     else empresas:=array_append(empresas,e.empresa_id);
     end if;
   end loop;
 end if;
 if exists(select 1 from unnest(empresas) x where routero_private.empresa_en_borrado(x)) then
   raise exception 'la empresa ya se esta eliminando' using errcode='55000'; end if;
 -- Los archivos de otras empresas siguen perteneciendo al negocio: el worker les quita la propiedad Auth,
 -- por API de Storage (copy/remove/move), sin modificar las tablas de Storage con SQL.
 select coalesce(jsonb_agg(jsonb_build_object('bucket',o.bucket_id,'name',o.name)),'[]') into objetos
 from storage.objects o where p_tipo='cuenta' and coalesce(nullif(to_jsonb(o)->>'owner_id',''),to_jsonb(o)->>'owner')=u::text
   and not(split_part(o.name,'/',1)=any(array(select x::text from unnest(empresas)x)));
 if exists(select 1 from jsonb_array_elements(objetos) x where x->>'bucket'<>'routero-fotos') then
   raise exception 'hay archivos fuera de Routero; soporte debe resolver su propiedad antes del borrado' using errcode='55000'; end if;
 insert into routero_private.borrados(usuario_id,tipo,empresa_id,empresas,locales,objetos_compartidos,evidencia_dias,fundamento)
 values(u,p_tipo,p_empresa,empresas,locales,objetos,pol.evidencia_dias,pol.fundamento) returning * into b;
 update public.membresias set activa=false where empresa_id=any(empresas) or (p_tipo='cuenta' and usuario_id=u);
 return jsonb_build_object('id',b.id,'estado',b.estado,'locales',locales);
end $$;
CREATE FUNCTION routero_private.empresa_en_borrado(e uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select exists(select 1 from routero_private.borrados b where e=any(b.empresas) and b.estado<>'completo')
$$;
CREATE FUNCTION routero_private.membresia_no_borrando() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.usuario_id::text,0));
 if new.activa and (routero_private.empresa_en_borrado(new.empresa_id) or exists(
   select 1 from routero_private.borrados b where b.usuario_id=new.usuario_id and b.tipo='cuenta' and b.estado<>'completo'
 )) then raise exception 'hay una eliminacion en curso' using errcode='55000'; end if;
 return new;
end $$;

-- ---- Subscriptions, plans, billing, Stripe and offers
CREATE FUNCTION public.routero_acceso_plan(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare r jsonb;
begin
 if not routero_private.es_miembro(p_empresa) then raise exception 'Membership required' using errcode='42501'; end if;
 r:=routero_private.estado_suscripcion(p_empresa);
 return r-array['alta_centavos','mensual_centavos','moneda','contacto','inicio','proximo_cobro'];
end $$;
CREATE FUNCTION public.routero_catalogo_planes(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare planes jsonb; s routero_private.suscripciones%rowtype; habil boolean := routero_private.pagos_habilitados();
begin
 if not routero_private.puede(p_empresa,'config:empresa') then
 raise exception 'Company management access required' using errcode='42501'; end if;
 select * into s from routero_private.suscripciones where empresa_id = p_empresa;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'nombre',p.nombre,'moneda',p.moneda,
 'mensual_centavos',p.mensual_centavos,'alta_centavos',p.alta_centavos,'asistencia_centavos',p.asistencia_centavos,
 'anual_centavos',p.anual_centavos,'persona_extra_centavos',p.persona_extra_centavos,
 'usuarios',p.usuarios,'modulos',p.modulos,'version',p.version,'propio',not p.visible_en_web,
 'en_linea',habil and p.stripe_mensual is not null,'en_linea_anual',habil and p.stripe_anual is not null and p.anual_centavos is not null)
 order by p.mensual_centavos,p.id),'[]') into planes
 from (select * from routero_private.planes x where routero_private.plan_comprable(p_empresa, x) order by mensual_centavos,id limit 50) p;
 return jsonb_build_object('planes',planes,'actual',routero_private.estado_suscripcion(p_empresa),'pagos_habilitados',habil,
  'facturacion',s.stripe_cliente is not null,'ciclo',s.ciclo);
end $$;
CREATE FUNCTION public.routero_checkout_datos(p_empresa uuid, p_plan text, p_ciclo text, p_asistencia boolean, p_consentimiento jsonb, p_oferta text DEFAULT NULL::text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare s routero_private.suscripciones%rowtype; p routero_private.planes%rowtype; est jsonb; activos integer; extras integer := 0;
 precio text; precio_extra text; correo text; o routero_private.ofertas%rowtype; r jsonb;
begin
 if not routero_private.puede(p_empresa,'config:empresa') then
 raise exception 'Company management access required' using errcode='42501'; end if;
 if not routero_private.pagos_habilitados() then raise exception 'Online payments are not enabled yet' using errcode='55000'; end if;
 if p_ciclo is null or p_ciclo not in ('mensual','anual') then raise exception 'Invalid billing cycle' using errcode='22023'; end if;
 if jsonb_typeof(p_consentimiento) is distinct from 'object' or (p_consentimiento->>'terminos') is distinct from 'true'
  or (p_consentimiento->>'privacidad') is distinct from 'true' or (p_consentimiento->>'recurrente') is distinct from 'true' then
 raise exception 'Accept the Terms, the Privacy Policy and the recurring charge first' using errcode='22023'; end if;
 if routero_private.empresa_en_borrado(p_empresa) then raise exception 'Company unavailable' using errcode='55000'; end if;
 select * into s from routero_private.suscripciones where empresa_id = p_empresa;
 if not found then raise exception 'Company unavailable' using errcode='55000'; end if;
 if s.estado = 'suspendida' then raise exception 'This account is suspended; contact support' using errcode='55000'; end if;
 est := routero_private.estado_suscripcion(p_empresa);
 if s.stripe_suscripcion is not null and est->>'estado' = 'activa' then
 raise exception 'Already subscribed; use Manage billing' using errcode='55000'; end if;
 select * into p from routero_private.planes where id = p_plan;
 if not found or not routero_private.plan_comprable(p_empresa, p) then raise exception 'Plan unavailable' using errcode='22023'; end if;
 if p_oferta is not null then
  select * into o from routero_private.ofertas where id = p_oferta;
  if not found or o.plan_id is distinct from p.id or p_ciclo <> o.ciclo or routero_private.oferta_elegible(p_empresa, p_oferta) is not null then
   raise exception 'This offer is not available for this business' using errcode='22023'; end if;
 end if;
 precio := case p_ciclo when 'anual' then p.stripe_anual else p.stripe_mensual end;
 if precio is null then raise exception 'Plan not available online yet' using errcode='22023'; end if;
 select count(*) into activos from public.membresias m where m.empresa_id = p_empresa and m.activa;
 if p.usuarios is not null then extras := greatest(0, activos - p.usuarios); end if;
 precio_extra := case p_ciclo when 'anual' then p.stripe_extra_anual else p.stripe_extra_mensual end;
 if extras > 0 and precio_extra is null then raise exception 'Extra people are not available online for this plan yet' using errcode='22023'; end if;
 if p_oferta is not null and extras > 0 and p.persona_extra_centavos is null then raise exception 'This offer is not available for this business' using errcode='22023'; end if;
 if coalesce(p_asistencia,false) and p.stripe_asistencia is null then raise exception 'Assisted setup is not available online yet' using errcode='22023'; end if;
 select u.email into correo from auth.users u where u.id = auth.uid();
 r := jsonb_build_object('empresa_id',p_empresa,'empresa',(select e.nombre from public.empresas e where e.id=p_empresa),
  'plan_id',p.id,'ciclo',p_ciclo,'precio',precio,'extras',extras,'precio_extra',case when extras>0 then precio_extra end,
  'asistencia',case when coalesce(p_asistencia,false) then p.stripe_asistencia end,
  'cliente',s.stripe_cliente,'correo',correo,'usuario_id',auth.uid());
 if p_oferta is not null then
  r := r || jsonb_build_object('oferta_id', o.id, 'oferta_precio', o.stripe_precio, 'oferta_monto_centavos', o.monto_centavos, 'oferta_meses', o.meses,
   'trial_end', extract(epoch from now() + make_interval(months => o.meses))::bigint,
   'extra_centavos_promo', case when extras > 0 then p.persona_extra_centavos * o.meses end);
 end if;
 return r;
end $$;
CREATE FUNCTION public.routero_mi_plan(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
begin
 if not routero_private.puede(p_empresa,'config:empresa') then raise exception 'Company management access required' using errcode='42501'; end if;
 return routero_private.estado_suscripcion(p_empresa);
end $$;
CREATE FUNCTION public.routero_oferta_disponible(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare o routero_private.ofertas%rowtype;
begin
 if not routero_private.puede(p_empresa, 'config:empresa') then
  raise exception 'Company management access required' using errcode = '42501'; end if;
 if not routero_private.pagos_habilitados() or routero_private.empresa_en_borrado(p_empresa) then return jsonb_build_object('disponible', false); end if;
 for o in select * from routero_private.ofertas where activa order by id loop
  if routero_private.oferta_elegible(p_empresa, o.id) is null
   and exists (select 1 from routero_private.planes p where p.id = o.plan_id and p.activo and p.stripe_mensual is not null) then
   return jsonb_build_object('disponible', true, 'oferta_id', o.id, 'plan_id', o.plan_id, 'monto_centavos', o.monto_centavos, 'meses', o.meses);
  end if;
 end loop;
 return jsonb_build_object('disponible', false);
end $$;
CREATE FUNCTION public.routero_operador_cambiar(p_empresa uuid, p_version integer, p_op uuid, p_cambios jsonb, p_motivo text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION public.routero_operador_dispositivos(p_empresa uuid, p_revocar uuid DEFAULT NULL::uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
 perform routero_private.exigir_operador();
 perform pg_advisory_xact_lock(hashtextextended(p_empresa::text,9406));
 if p_revocar is not null then update routero_private.suscripcion_dispositivos set activo=false where empresa_id=p_empresa and sesion=p_revocar; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('sesion',sesion,'activo',activo,'ultima_actividad',ultima_actividad) order by ultima_actividad desc)
 from routero_private.suscripcion_dispositivos where empresa_id=p_empresa),'[]');
end $$;
CREATE FUNCTION public.routero_operador_empresas(p_buscar text DEFAULT ''::text, p_offset integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
begin
 perform routero_private.exigir_operador();
 if p_offset<0 or p_buscar is null or length(p_buscar)>100 then raise exception 'Invalid search' using errcode='22023'; end if;
 return coalesce((select jsonb_agg(x.d order by x.nombre,x.id) from (
 select e.nombre,e.id,routero_private.estado_suscripcion(e.id)||jsonb_build_object('empresa',e.nombre,'notas',s.notas,
 'ultima_actividad',(select max(d.ultima_actividad) from routero_private.suscripcion_dispositivos d where d.empresa_id=e.id)) d
 from public.empresas e join routero_private.suscripciones s on s.empresa_id=e.id
 where e.nombre ilike '%'||p_buscar||'%' order by e.nombre,e.id limit 50 offset p_offset) x),'[]');
end $$;
CREATE FUNCTION public.routero_operador_guardar_plan(p_plan jsonb, p_version integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare p routero_private.planes%rowtype; anterior jsonb;
begin
 perform routero_private.exigir_operador();
 if p_version is null or p_version<0 or jsonb_typeof(p_plan) is distinct from 'object' or
 p_plan-array['id','nombre','alta_centavos','mensual_centavos','moneda','usuarios','dispositivos','modulos','gracia_dias','contacto','activo','visible_en_web','asistencia_centavos',
  'anual_centavos','persona_extra_centavos','stripe_mensual','stripe_anual','stripe_extra_mensual','stripe_extra_anual','stripe_asistencia']<>'{}'
 then raise exception 'Invalid plan' using errcode='22023'; end if;
 select * into p from routero_private.planes where id=p_plan->>'id' for update;
 anterior:=case when found then to_jsonb(p) else null end;
 if (p_version=0 and anterior is not null) or (p_version>0 and (anterior is null or p.version is distinct from p_version))
 then raise exception 'Plan changed; refresh' using errcode='40001'; end if;
 p:=jsonb_populate_record(p,p_plan);
 if p.modulos is null or not p.modulos <@ array['inventario','bloquearSinExistencias','entregas','cobros','impuestos','pedidoMinimo','preciosCliente','cotizaciones','impresion','fotos','zonas','camiones','reportes','importar','sheets'] then raise exception 'Invalid modules' using errcode='22023'; end if;
 if p_version=0 then
 insert into routero_private.planes(id,nombre,alta_centavos,mensual_centavos,moneda,usuarios,dispositivos,modulos,gracia_dias,contacto,activo,visible_en_web,asistencia_centavos,
  anual_centavos,persona_extra_centavos,stripe_mensual,stripe_anual,stripe_extra_mensual,stripe_extra_anual,stripe_asistencia)
 values(p.id,p.nombre,p.alta_centavos,p.mensual_centavos,p.moneda,p.usuarios,p.dispositivos,p.modulos,p.gracia_dias,p.contacto,p.activo,coalesce(p.visible_en_web,false),p.asistencia_centavos,
  p.anual_centavos,p.persona_extra_centavos,p.stripe_mensual,p.stripe_anual,p.stripe_extra_mensual,p.stripe_extra_anual,p.stripe_asistencia);
 else
 update routero_private.planes set nombre=p.nombre,alta_centavos=p.alta_centavos,mensual_centavos=p.mensual_centavos,moneda=p.moneda,
 usuarios=p.usuarios,dispositivos=p.dispositivos,modulos=p.modulos,gracia_dias=p.gracia_dias,contacto=p.contacto,activo=p.activo,
 visible_en_web=p.visible_en_web,asistencia_centavos=p.asistencia_centavos,anual_centavos=p.anual_centavos,persona_extra_centavos=p.persona_extra_centavos,
 stripe_mensual=p.stripe_mensual,stripe_anual=p.stripe_anual,stripe_extra_mensual=p.stripe_extra_mensual,stripe_extra_anual=p.stripe_extra_anual,
 stripe_asistencia=p.stripe_asistencia,version=version+1 where id=p.id;
 end if;
 insert into routero_private.plan_historial(plan_id,actor,antes,despues)
 select p.id,auth.uid(),anterior,to_jsonb(x) from routero_private.planes x where id=p.id;
 return (select to_jsonb(x) from routero_private.planes x where id=p.id);
end $$;
CREATE FUNCTION public.routero_operador_historial(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
begin perform routero_private.exigir_operador(); return coalesce((select jsonb_agg(to_jsonb(x) order by fecha desc,id) from (
 select * from routero_private.suscripcion_historial where empresa_id=p_empresa order by fecha desc,id limit 100) x),'[]'); end $$;
CREATE FUNCTION public.routero_operador_oferta(p_oferta text, p_stripe_precio text, p_activa boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare o routero_private.ofertas%rowtype; v_precio text;
begin
 perform routero_private.exigir_operador();
 select * into o from routero_private.ofertas where id = p_oferta for update;
 if not found then raise exception 'Unknown offer' using errcode = '22023'; end if;
 if p_stripe_precio is not null and p_stripe_precio !~ '^price_[A-Za-z0-9]{1,200}$' then raise exception 'Invalid Stripe price id' using errcode = '22023'; end if;
 v_precio := coalesce(p_stripe_precio, o.stripe_precio);
 if p_activa is true and v_precio is null then raise exception 'Set the Stripe price before activating the offer' using errcode = '22023'; end if;
 update routero_private.ofertas set stripe_precio = v_precio, activa = coalesce(p_activa, activa) where id = p_oferta returning * into o;
 return jsonb_build_object('id', o.id, 'plan_id', o.plan_id, 'monto_centavos', o.monto_centavos, 'meses', o.meses, 'stripe_precio', o.stripe_precio, 'activa', o.activa);
end $_$;
CREATE FUNCTION public.routero_operador_pago(p_empresa uuid, p_id uuid, p_centavos bigint, p_moneda text, p_fecha timestamp with time zone, p_referencia text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION public.routero_operador_pagos(p_habilitado boolean DEFAULT NULL::boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
 perform routero_private.exigir_operador();
 if p_habilitado is not null then
  update routero_private.pagos set habilitado = p_habilitado, actualizado_en = now() where id;
 end if;
 return (select jsonb_build_object('habilitado',habilitado,'actualizado_en',actualizado_en) from routero_private.pagos where id);
end $$;
CREATE FUNCTION public.routero_operador_planes() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
begin perform routero_private.exigir_operador(); return (select jsonb_agg(to_jsonb(p) order by id) from routero_private.planes p); end $$;
CREATE FUNCTION public.routero_portal_datos(p_empresa uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare c text;
begin
 if not routero_private.puede(p_empresa,'config:empresa') then
 raise exception 'Company management access required' using errcode='42501'; end if;
 select stripe_cliente into c from routero_private.suscripciones where empresa_id = p_empresa;
 if c is null then raise exception 'No billing account yet' using errcode='55000'; end if;
 return jsonb_build_object('cliente',c);
end $$;
CREATE FUNCTION public.routero_soy_operador() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select routero_private.es_operador()
$$;
CREATE FUNCTION public.routero_stripe_evento(p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
declare v_id text := p->>'id'; v_tipo text := p->>'tipo';
 v_cliente text := nullif(p->>'cliente',''); v_sub text := nullif(p->>'suscripcion','');
 v_plan text := nullif(p->>'plan_id',''); v_ciclo text := nullif(p->>'ciclo',''); v_fin timestamptz;
 v_monto bigint; v_moneda text := upper(nullif(p->>'moneda','')); v_factura text := nullif(p->>'factura',''); v_oferta text := nullif(p->>'oferta',''); v_uid text := nullif(p->>'usuario_id','');
 e uuid; s routero_private.suscripciones%rowtype; n routero_private.suscripciones%rowtype; v_op uuid; accion text; pago routero_private.suscripcion_pagos%rowtype;
begin
 if jsonb_typeof(p) is distinct from 'object' or v_id is null or v_id !~ '^evt_[A-Za-z0-9_]{1,200}$'
  or v_tipo is null or length(v_tipo) not between 1 and 100
  or (v_cliente is not null and v_cliente !~ '^cus_[A-Za-z0-9]{1,200}$')
  or (v_sub is not null and v_sub !~ '^sub_[A-Za-z0-9]{1,200}$')
  or (v_factura is not null and v_factura !~ '^in_[A-Za-z0-9]{1,200}$') then
 raise exception 'Invalid Stripe event' using errcode='22023'; end if;
 insert into routero_private.stripe_eventos(id,tipo) values (v_id,v_tipo) on conflict (id) do nothing;
 if not found then return jsonb_build_object('duplicado',true); end if;
 v_op := md5('stripe:' || v_id)::uuid;
 if (p->>'empresa_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then e := (p->>'empresa_id')::uuid; end if;
 if e is null and v_sub is not null then select empresa_id into e from routero_private.suscripciones where stripe_suscripcion = v_sub; end if;
 if e is null and v_cliente is not null then select empresa_id into e from routero_private.suscripciones where stripe_cliente = v_cliente limit 1; end if;
 if e is not null then
  perform pg_advisory_xact_lock(hashtextextended(e::text,9406));
  select * into s from routero_private.suscripciones where empresa_id = e for update;
  if not found or routero_private.empresa_en_borrado(e) then e := null; end if;
 end if;
 if e is null then
  update routero_private.stripe_eventos set resultado = jsonb_build_object('accion','sin_empresa') where id = v_id;
  return jsonb_build_object('accion','sin_empresa');
 end if;
 update routero_private.stripe_eventos set empresa_id = e where id = v_id;
 -- Una empresa ya ligada a un cliente de Stripe solo acepta eventos de ese cliente.
 if s.stripe_cliente is not null and v_cliente is not null and s.stripe_cliente <> v_cliente then
  update routero_private.stripe_eventos set resultado = jsonb_build_object('accion','cliente_distinto') where id = v_id;
  return jsonb_build_object('accion','cliente_distinto');
 end if;
 if v_ciclo is not null and v_ciclo not in ('mensual','anual') then v_ciclo := null; end if;
 if v_plan is not null and not exists (select 1 from routero_private.planes x where x.id = v_plan and x.activo and x.id <> 'prueba') then v_plan := null; end if;
 if (p->>'periodo_fin') ~ '^[0-9]{9,11}$' then v_fin := to_timestamp((p->>'periodo_fin')::bigint); end if;
 if (p->>'monto_centavos') ~ '^[0-9]{1,9}$' then v_monto := (p->>'monto_centavos')::bigint; end if;
 if v_moneda is not null and v_moneda !~ '^[A-Z]{3}$' then v_moneda := null; end if;
 n := s;
 if v_tipo = 'checkout.session.completed' then
  n.stripe_cliente := coalesce(v_cliente, n.stripe_cliente); n.stripe_suscripcion := coalesce(v_sub, n.stripe_suscripcion);
  n.ciclo := coalesce(v_ciclo, n.ciclo); accion := 'stripe_checkout';
  -- New-customer offer: remember who used it (one-way hashes) so it can be used once per business, even after deletions.
  if v_oferta is not null and v_oferta ~ '^[a-z0-9-]{1,60}$' then
   perform routero_private.canjear_oferta(v_oferta, e,
    case when v_uid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_uid::uuid end);
  end if;
 elsif v_tipo = 'invoice.paid' then
  if v_plan is null or v_fin is null then
   accion := 'stripe_payment_unmatched';
  else
   n.estado := 'activa'; n.plan_id := v_plan; n.ciclo := coalesce(v_ciclo, n.ciclo);
   n.proximo_cobro := case when s.estado = 'activa' and s.proximo_cobro is not null then greatest(s.proximo_cobro, v_fin) else v_fin end;
   n.stripe_cliente := coalesce(v_cliente, n.stripe_cliente); n.stripe_suscripcion := coalesce(v_sub, n.stripe_suscripcion);
   accion := 'stripe_payment';
  end if;
  if v_monto >= 1 and v_moneda is not null and v_factura is not null then
   insert into routero_private.suscripcion_pagos(empresa_id,id,monto_centavos,moneda,fecha,referencia,actor)
   values (e, md5('stripe-invoice:' || v_factura)::uuid, v_monto, v_moneda, now(), 'Stripe ' || v_factura, null)
   on conflict (empresa_id,id) do nothing;
  end if;
 elsif v_tipo = 'invoice.payment_failed' then
  accion := 'stripe_payment_failed';   -- el vencimiento lo decide el servidor con proximo_cobro + gracia
 elsif v_tipo in ('customer.subscription.updated','customer.subscription.deleted') then
  if v_sub is null or v_sub is distinct from s.stripe_suscripcion then
   update routero_private.stripe_eventos set resultado = jsonb_build_object('accion','otra_suscripcion') where id = v_id;
   return jsonb_build_object('accion','otra_suscripcion');
  end if;
  if v_tipo = 'customer.subscription.deleted' then n.estado := 'cancelada'; accion := 'stripe_subscription_ended';
  else n.plan_id := coalesce(v_plan, n.plan_id); n.ciclo := coalesce(v_ciclo, n.ciclo); accion := 'stripe_subscription_updated'; end if;
 else
  update routero_private.stripe_eventos set resultado = jsonb_build_object('accion','ignorado') where id = v_id;
  return jsonb_build_object('accion','ignorado');
 end if;
 if (n.plan_id, n.estado, n.ciclo, n.proximo_cobro, n.stripe_cliente, n.stripe_suscripcion)
    is distinct from (s.plan_id, s.estado, s.ciclo, s.proximo_cobro, s.stripe_cliente, s.stripe_suscripcion) then
  update routero_private.suscripciones set plan_id = n.plan_id, estado = n.estado, ciclo = n.ciclo, proximo_cobro = n.proximo_cobro,
   stripe_cliente = n.stripe_cliente, stripe_suscripcion = n.stripe_suscripcion, version = version + 1, actualizada_en = now()
  where empresa_id = e returning * into n;
 end if;
 insert into routero_private.suscripcion_historial(empresa_id,actor,accion,antes,despues,motivo,op_id,solicitud)
 values (e, null, accion, to_jsonb(s), to_jsonb(n), 'Stripe ' || v_tipo || ' ' || v_id, v_op, p)
 on conflict (empresa_id,op_id) do nothing;
 update routero_private.stripe_eventos set resultado = jsonb_build_object('accion',accion) where id = v_id;
 return jsonb_build_object('accion',accion,'empresa_id',e);
end $_$;
CREATE FUNCTION routero_private.canjear_oferta(p_oferta text, p_empresa uuid, p_usuario uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare u uuid;
begin
 if not exists (select 1 from routero_private.ofertas where id = p_oferta) then return; end if;
 foreach u in array array[(select creador_id from public.empresas where id = p_empresa), p_usuario] loop
  if u is not null then
   insert into routero_private.ofertas_canjeadas(oferta_id, empresa_id, usuario_huella, correo_huella)
   values (p_oferta, p_empresa, routero_private.huella('usuario', u::text),
    routero_private.huella('correo', routero_private.correo_normalizado((select a.email from auth.users a where a.id = u))))
   on conflict do nothing;
  end if;
 end loop;
 update routero_private.ofertas_canjeadas set origen = 'canje' where oferta_id = p_oferta and empresa_id = p_empresa and origen = 'pago_previo';
end $$;
CREATE FUNCTION routero_private.comprobar_suscripcion(e uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.es_operador() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select exists(select 1 from routero_private.operadores where usuario_id=auth.uid() and activo)
$$;
CREATE FUNCTION routero_private.estado_suscripcion(e uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select jsonb_build_object('empresa_id',s.empresa_id,'plan_id',p.id,'plan',p.nombre,'estado',x.estado,
 'inicio',s.inicio,'fin_prueba',s.fin_prueba,'proximo_cobro',s.proximo_cobro,'version',s.version,
 'gracia_hasta',x.limite+make_interval(days=>p.gracia_dias),
 'solo_lectura',x.estado in ('suspendida','cancelada') or (x.estado='vencida' and (x.limite is null or now()>=x.limite+make_interval(days=>p.gracia_dias))),
 'dias_prueba',case when s.fin_prueba is not null then greatest(0,ceil(extract(epoch from (s.fin_prueba-now()))/86400)) end,
 'usuarios',p.usuarios,'dispositivos',p.dispositivos,'modulos',p.modulos,'contacto',p.contacto,
 'alta_centavos',p.alta_centavos,'mensual_centavos',p.mensual_centavos,'moneda',p.moneda,
 'prueba_negada',case when x.estado='vencida' then s.prueba_negada end,
 'usuarios_usados',(select count(*) from public.membresias m where m.empresa_id=e and m.activa),
 'dispositivos_usados',(select count(*) from routero_private.suscripcion_dispositivos d where d.empresa_id=e and d.activo))
 from routero_private.suscripciones s join routero_private.planes p on p.id=s.plan_id
 cross join lateral (select case when s.estado='prueba' and s.fin_prueba<=now() then 'vencida'
 when s.estado='activa' and s.proximo_cobro<=now() then 'vencida' else s.estado end estado,
 case when s.estado='prueba' then s.fin_prueba else s.proximo_cobro end limite) x where s.empresa_id=e
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;
CREATE FUNCTION routero_private.exigir_alguno_sin_plan(p_empresa uuid, p_permisos text[]) RETURNS public.perfiles LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_perfil public.perfiles%rowtype;
begin
  if p_empresa is null then raise exception 'operacion invalida' using errcode = '22023'; end if;
  select p.* into v_perfil from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = auth.uid() and m.activa for share of m;
  if not found or not (v_perfil.permisos && p_permisos) then raise exception 'sin permiso' using errcode = '42501'; end if;
  return v_perfil;
end $$;
CREATE FUNCTION routero_private.exigir_operador() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin if not routero_private.es_operador() then raise exception 'Operator access required' using errcode='42501'; end if; end $$;
CREATE FUNCTION routero_private.exigir_permiso_sin_plan(p_empresa uuid, p_permiso text) RETURNS public.perfiles LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_perfil public.perfiles%rowtype;
begin
  if p_empresa is null then raise exception 'operacion invalida' using errcode = '22023'; end if;
  select p.* into v_perfil from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
    where m.empresa_id = p_empresa and m.usuario_id = auth.uid() and m.activa for share of m;
  if not found or not (p_permiso = any (v_perfil.permisos)) then raise exception 'sin permiso' using errcode = '42501'; end if;
  return v_perfil;
end $$;
CREATE FUNCTION routero_private.foto_acceso_sin_plan(p_ruta text, p_escribir boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists (select 1 from public.membresias m
    where m.empresa_id = routero_private.foto_empresa(p_ruta)
      and m.usuario_id = auth.uid() and m.activa)
    and (not p_escribir or routero_private.puede(routero_private.foto_empresa(p_ruta), 'catalogo:editar'))
$$;
CREATE FUNCTION routero_private.guardar_limites_plan() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.iniciar_suscripcion() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin insert into routero_private.suscripciones(empresa_id) values(new.id); return new; end $$;
CREATE FUNCTION routero_private.oferta_elegible(p_empresa uuid, p_oferta text) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare o routero_private.ofertas%rowtype; s routero_private.suscripciones%rowtype; v_creador uuid; v_yo uuid := auth.uid();
 us text[] := '{}'; cs text[] := '{}'; u uuid; h text; c text;
begin
 select * into o from routero_private.ofertas where id = p_oferta;
 if not found or not o.activa or o.stripe_precio is null then return 'inactiva'; end if;
 select * into s from routero_private.suscripciones where empresa_id = p_empresa;
 if not found then return 'sin_empresa'; end if;
 if s.stripe_suscripcion is not null or exists (select 1 from routero_private.suscripcion_pagos x where x.empresa_id = p_empresa) then return 'ya_suscrita'; end if;
 if s.plan_id like '%-fundador' then return 'plan_fundador'; end if;
 select creador_id into v_creador from public.empresas where id = p_empresa;
 -- The calling user and the business creator: account and normalized e-mail hashes.
 foreach u in array array[v_yo, v_creador] loop
  if u is not null then
   h := routero_private.huella('usuario', u::text);
   c := routero_private.huella('correo', routero_private.correo_normalizado((select a.email from auth.users a where a.id = u)));
   if h is not null then us := us || h; end if;
   if c is not null then cs := cs || c; end if;
  end if;
 end loop;
 if exists (select 1 from routero_private.ofertas_canjeadas k where k.oferta_id = o.id and (k.usuario_huella = any(us) or k.correo_huella = any(cs))) then return 'ya_usada'; end if;
 -- Another business created by the same person that already paid.
 if exists (select 1 from public.empresas e2 join routero_private.suscripciones s2 on s2.empresa_id = e2.id
   where e2.id <> p_empresa and e2.creador_id in (v_yo, v_creador) and e2.creador_id is not null
   and (s2.stripe_suscripcion is not null or exists (select 1 from routero_private.suscripcion_pagos x where x.empresa_id = e2.id))) then return 'historial'; end if;
 return null;
end $$;
CREATE FUNCTION routero_private.pagos_habilitados() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select coalesce((select habilitado from routero_private.pagos where id), false)
$$;
CREATE FUNCTION routero_private.plan_comprable(e uuid, p routero_private.planes) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select p.activo and p.mensual_centavos is not null and p.alta_centavos is not null and p.id <> 'prueba'
  and (p.visible_en_web or p.id = (select s.plan_id from routero_private.suscripciones s where s.empresa_id = e))
$$;
CREATE FUNCTION routero_private.registrar_pago_previo(p_empresa uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
 insert into routero_private.ofertas_canjeadas(oferta_id, empresa_id, usuario_huella, correo_huella, origen)
 select o.id, p_empresa, h.u, h.c, 'pago_previo'
 from routero_private.ofertas o
 cross join lateral (
  select routero_private.huella('usuario', e.creador_id::text) u,
   routero_private.huella('correo', routero_private.correo_normalizado(a.email)) c
  from public.empresas e left join auth.users a on a.id = e.creador_id
  where e.id = p_empresa and e.creador_id is not null) h
 where o.solo_clientes_nuevos and (h.u is not null or h.c is not null)
  and not exists (select 1 from routero_private.ofertas_canjeadas k
   where k.oferta_id = o.id and k.usuario_huella is not distinct from h.u and k.correo_huella is not distinct from h.c)
 on conflict do nothing
$$;
CREATE FUNCTION routero_private.trg_pago_previo() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
 if new.monto_centavos >= 1 then perform routero_private.registrar_pago_previo(new.empresa_id); end if;
 return null;
end $$;

-- ---- Security hardening
CREATE FUNCTION routero_private.aceptar_invitacion_sin_revision(p_codigo text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.contadores_iniciar_sin_plan(p_empresa uuid, p_proximo_ticket bigint, p_proximo_recibo bigint) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.correo_normalizado(p text) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $_$
declare l text := lower(btrim(coalesce(p, ''))); loc text; dom text; sin text;
begin
  if l = '' then return null; end if;
  if position('@' in l) = 0 then return l; end if;
  loc := regexp_replace(l, '@[^@]*$', '');
  dom := substring(l from '@([^@]*)$');
  sin := split_part(loc, '+', 1);
  if sin <> '' then loc := sin; end if;                      -- "+n@dominio" sin parte local: se deja tal cual
  if dom in ('gmail.com', 'googlemail.com') then
    loc := replace(loc, '.', '');
    dom := 'gmail.com';
  end if;
  return loc || '@' || dom;
end $_$;
CREATE FUNCTION routero_private.es_dueno(p_empresa uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$ select routero_private.es_dueno_de(p_empresa, (select auth.uid())) $$;
CREATE FUNCTION routero_private.es_dueno_de(p_empresa uuid, p_usuario uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select p_usuario is not null and (
         exists (select 1 from public.empresas e where e.id = p_empresa and e.creador_id = p_usuario)
      or exists (select 1 from public.membresias m join public.perfiles p on p.empresa_id = m.empresa_id and p.id = m.perfil_id
                 where m.empresa_id = p_empresa and m.usuario_id = p_usuario and m.activa and p.plantilla = 'dueno'))
$$;
CREATE FUNCTION routero_private.invitar_perfil_sin_autor(p_empresa uuid, p_correo text, p_perfil uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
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
end $_$;
CREATE FUNCTION routero_private.ip_normalizada(p text) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $_$
declare v text := btrim(split_part(coalesce(p, ''), ',', 1)); ip inet;
begin
  v := regexp_replace(v, '^(\d{1,3}(\.\d{1,3}){3}):\d+$', '\1');
  v := regexp_replace(v, '^\[(.*)\](:\d+)?$', '\1');
  if v = '' or length(v) > 45 then return null; end if;
  begin ip := v::inet; exception when others then return null; end;
  if masklen(ip) <> (case family(ip) when 4 then 32 else 128 end) then return null; end if;
  if ip <<= any (array['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.168.0.0/16',
                       '::/128','::1/128','fc00::/7','fe80::/10']::inet[]) then return null; end if;
  return case family(ip) when 4 then host(ip) else network(set_masklen(ip, 64))::text end;
end $_$;
CREATE FUNCTION routero_private.perfil_eliminar_sin_tope(p_empresa uuid, p_perfil uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.perfil_guardar_sin_tope(p_empresa uuid, p_perfil jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $_$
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
end $_$;

-- ---- Free trial control
CREATE FUNCTION routero_private.consumir_prueba(p_usuario uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare v_u text := routero_private.huella('usuario', p_usuario::text); v_ip text := null; v_ipraw text := routero_private.ip_cliente();
        v_c text := null; v_correo text := routero_private.correo_normalizado((select u.email from auth.users u where u.id = p_usuario));
begin
 if v_ipraw is not null then v_ip := routero_private.huella('ip', v_ipraw); end if;  -- sin sal_ip: null, sin control por IP
 if v_correo is not null then v_c := routero_private.huella('correo', v_correo); end if;
 -- Serializa a la misma cuenta, al mismo correo y a la misma red: dos altas simultáneas no se saltan el límite.
 perform pg_advisory_xact_lock(hashtextextended('prueba:u:' || v_u, 0));
 if v_c is not null then perform pg_advisory_xact_lock(hashtextextended('prueba:c:' || v_c, 0)); end if;
 if v_ip is not null then perform pg_advisory_xact_lock(hashtextextended('prueba:ip:' || v_ip, 0)); end if;
 update routero_private.pruebas_usadas set ip_huella = null where ip_huella is not null and creada_en < now() - interval '180 days';
 if exists (select 1 from routero_private.pruebas_usadas where usuario_huella = v_u or (v_c is not null and correo_huella = v_c)) then return 'cuenta'; end if;
 if v_ip is not null and (select count(*) from routero_private.pruebas_usadas where ip_huella = v_ip and creada_en >= now() - interval '180 days') >= 2 then
   return 'ip';
 end if;
 insert into routero_private.pruebas_usadas(usuario_huella, ip_huella, correo_huella) values (v_u, v_ip, v_c);
 return null;
end $$;
CREATE FUNCTION routero_private.crear_empresa_sin_prueba(p_nombre text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
CREATE FUNCTION routero_private.huella(p_clave text, p_valor text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select encode(sha256(convert_to(s.valor || ':' || left(p_clave, 1) || ':' || p_valor, 'utf8')), 'hex')
 from routero_private.secretos s where s.clave = case p_clave when 'usuario' then 'sal_usuarios' when 'correo' then 'sal_usuarios' else 'sal_ip' end
$$;
CREATE FUNCTION routero_private.ip_cliente() RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
declare h jsonb; v text; r text; partes text[]; i integer;
begin
 begin h := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then return null; end;
 if h is null or jsonb_typeof(h) <> 'object' then return null; end if;
 select kv.value into v from jsonb_each_text(h) kv where lower(kv.key) = 'cf-connecting-ip' limit 1;
 if btrim(coalesce(v, '')) <> '' then return coalesce(routero_private.ip_normalizada(v), 'desconocida'); end if;
 select kv.value into v from jsonb_each_text(h) kv where lower(kv.key) = 'x-forwarded-for' limit 1;
 partes := string_to_array(coalesce(v, ''), ',');
 for i in reverse coalesce(array_length(partes, 1), 0) .. 1 loop
   r := routero_private.ip_normalizada(partes[i]);
   if r is not null then return r; end if;
 end loop;
 select kv.value into v from jsonb_each_text(h) kv where lower(kv.key) = 'x-real-ip' limit 1;
 return coalesce(routero_private.ip_normalizada(v), 'desconocida');
end $$;
CREATE FUNCTION routero_private.limpiar_prueba_negada() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
begin
 if new.prueba_negada is not distinct from old.prueba_negada
    and (new.estado is distinct from old.estado or new.plan_id is distinct from old.plan_id or new.fin_prueba is distinct from old.fin_prueba) then
   new.prueba_negada := null;
 end if;
 return new;
end $$;

-- ===== 6. Triggers =====
CREATE TRIGGER routero_legal_alta AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION routero_private.legal_alta_auth();
CREATE TRIGGER lp_link_sheet_order AFTER UPDATE OF data ON lp_private.snapshot FOR EACH ROW EXECUTE FUNCTION lp_private.link_sheet_order();
CREATE TRIGGER lp_queue_google AFTER UPDATE OF data ON lp_private.snapshot FOR EACH ROW EXECUTE FUNCTION lp_private.enqueue_google();
CREATE TRIGGER lp_record_receipt_payments AFTER UPDATE OF data ON lp_private.snapshot FOR EACH ROW EXECUTE FUNCTION lp_private.record_receipt_payments();
CREATE TRIGGER avisa_cambio AFTER INSERT OR DELETE OR UPDATE ON public.membresias FOR EACH ROW EXECUTE FUNCTION routero_private.membresia_avisa();
CREATE TRIGGER baja_chofer AFTER DELETE ON public.paradas FOR EACH ROW EXECUTE FUNCTION routero_private.parada_borrada();
CREATE TRIGGER baja_chofer AFTER UPDATE OF chofer_id ON public.rutas FOR EACH ROW EXECUTE FUNCTION routero_private.ruta_cambio_chofer();
CREATE TRIGGER customers_validate_custom_fields_insert BEFORE INSERT ON public.clientes FOR EACH ROW EXECUTE FUNCTION routero_private.validate_custom_field_record_values();
CREATE TRIGGER customers_validate_custom_fields_update BEFORE UPDATE OF datos, empresa_id, id ON public.clientes FOR EACH ROW EXECUTE FUNCTION routero_private.validate_custom_field_record_values();
CREATE TRIGGER iniciar_suscripcion AFTER INSERT ON public.empresas FOR EACH ROW EXECUTE FUNCTION routero_private.iniciar_suscripcion();
CREATE TRIGGER legal_documento_inmutable BEFORE INSERT OR DELETE OR UPDATE ON public.legal_documentos FOR EACH ROW EXECUTE FUNCTION routero_private.legal_documento_validar();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.bases FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.camiones FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.clientes FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.config FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.lineas_venta FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.movimientos FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.pagos FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.paradas FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.perfiles FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.productos FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.rutas FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.variantes FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER marcar_revision BEFORE INSERT OR UPDATE ON public.ventas FOR EACH ROW EXECUTE FUNCTION routero_private.marcar_revision();
CREATE TRIGGER membresia_no_borrando BEFORE INSERT OR UPDATE ON public.membresias FOR EACH ROW EXECUTE FUNCTION routero_private.membresia_no_borrando();
CREATE TRIGGER perfil_por_defecto BEFORE INSERT ON public.membresias FOR EACH ROW EXECUTE FUNCTION routero_private.membresia_perfil_por_defecto();
CREATE TRIGGER perfiles_de_ejemplo AFTER INSERT ON public.empresas FOR EACH ROW EXECUTE FUNCTION routero_private.empresa_nueva();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.bases FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.camiones FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.clientes FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.config FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE UPDATE ON public.empresas FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.lineas_venta FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.membresias FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.movimientos FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.pagos FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.paradas FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.perfiles FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.productos FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.rutas FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.variantes FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON public.ventas FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER products_validate_custom_fields_insert BEFORE INSERT ON public.productos FOR EACH ROW EXECUTE FUNCTION routero_private.validate_custom_field_record_values();
CREATE TRIGGER products_validate_custom_fields_update BEFORE UPDATE OF datos, empresa_id, id ON public.productos FOR EACH ROW EXECUTE FUNCTION routero_private.validate_custom_field_record_values();
CREATE TRIGGER proteger_gestion AFTER DELETE OR UPDATE ON public.membresias FOR EACH ROW EXECUTE FUNCTION routero_private.proteger_gestion_membresia();
CREATE TRIGGER proteger_gestion AFTER DELETE OR UPDATE ON public.perfiles FOR EACH ROW EXECUTE FUNCTION routero_private.proteger_gestion_perfil();
CREATE TRIGGER validar_foto BEFORE INSERT OR UPDATE OF datos ON public.productos FOR EACH ROW EXECUTE FUNCTION routero_private.validar_foto_fila();
CREATE TRIGGER validar_foto BEFORE INSERT OR UPDATE OF datos ON public.variantes FOR EACH ROW EXECUTE FUNCTION routero_private.validar_foto_fila();
CREATE TRIGGER legal_activar BEFORE INSERT OR UPDATE ON routero_private.legal_vigencia FOR EACH ROW EXECUTE FUNCTION routero_private.legal_activar();
CREATE TRIGGER limpiar_prueba_negada BEFORE UPDATE ON routero_private.suscripciones FOR EACH ROW EXECUTE FUNCTION routero_private.limpiar_prueba_negada();
CREATE TRIGGER pago_previo AFTER INSERT ON routero_private.suscripcion_pagos FOR EACH ROW EXECUTE FUNCTION routero_private.trg_pago_previo();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON routero_private.costos FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();
CREATE TRIGGER plan_guard BEFORE INSERT OR DELETE OR UPDATE ON routero_private.invitaciones FOR EACH ROW EXECUTE FUNCTION routero_private.guardar_limites_plan();

-- ===== 7. Row level security and policies =====
alter table public.bases enable row level security;
alter table public.camiones enable row level security;
alter table public.clientes enable row level security;
alter table public.config enable row level security;
alter table public.empresas enable row level security;
alter table public.legal_aceptaciones enable row level security;
alter table public.legal_documentos enable row level security;
alter table public.lineas_venta enable row level security;
alter table public.lp_sync_signal enable row level security;
alter table public.membresias enable row level security;
alter table public.movimientos enable row level security;
alter table public.pagos enable row level security;
alter table public.paradas enable row level security;
alter table public.perfiles enable row level security;
alter table public.productos enable row level security;
alter table public.routero_senal enable row level security;
alter table public.rutas enable row level security;
alter table public.variantes enable row level security;
alter table public.ventas enable row level security;
alter table routero_private.ofertas enable row level security;
alter table routero_private.ofertas_canjeadas enable row level security;
alter table routero_private.operadores enable row level security;
alter table routero_private.pagos enable row level security;
alter table routero_private.plan_historial enable row level security;
alter table routero_private.planes enable row level security;
alter table routero_private.pruebas_usadas enable row level security;
alter table routero_private.secretos enable row level security;
alter table routero_private.stripe_eventos enable row level security;
alter table routero_private.suscripcion_dispositivos enable row level security;
alter table routero_private.suscripcion_historial enable row level security;
alter table routero_private.suscripcion_pagos enable row level security;
alter table routero_private.suscripciones enable row level security;
CREATE POLICY documentos_publicos ON public.legal_documentos FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY empresa_propia ON public.empresas FOR SELECT TO authenticated USING (routero_private.es_miembro(id));
CREATE POLICY evidencia_propia ON public.legal_aceptaciones FOR SELECT TO authenticated USING ((usuario_id = auth.uid()));
CREATE POLICY lectura ON public.bases FOR SELECT TO authenticated USING (routero_private.puede_alguno(empresa_id, ARRAY['ver:entregas'::text, 'ruta:editar'::text, 'ruta:ver_propias'::text, 'camiones:editar'::text, 'config:empresa'::text]));
CREATE POLICY lectura ON public.camiones FOR SELECT TO authenticated USING (routero_private.puede_alguno(empresa_id, ARRAY['ruta:editar'::text, 'camiones:editar'::text, 'config:camiones'::text, 'venta:crear'::text, 'ver:inventario'::text]));
CREATE POLICY lectura ON public.clientes FOR SELECT TO authenticated USING ((routero_private.puede_alguno(empresa_id, ARRAY['ver:clientes'::text, 'clientes:editar'::text, 'venta:crear'::text, 'ver:ventas'::text]) OR (routero_private.puede(empresa_id, 'ruta:ver_propias'::text) AND routero_private.chofer_ve_cliente(empresa_id, id))));
CREATE POLICY lectura ON public.config FOR SELECT TO authenticated USING (routero_private.puede(empresa_id, 'ver:config'::text));
CREATE POLICY lectura ON public.lineas_venta FOR SELECT TO authenticated USING (routero_private.alcanza_venta(empresa_id, venta_id));
CREATE POLICY lectura ON public.movimientos FOR SELECT TO authenticated USING (routero_private.puede_alguno(empresa_id, ARRAY['ver:inventario'::text, 'inventario:registrar'::text, 'venta:crear'::text]));
CREATE POLICY lectura ON public.pagos FOR SELECT TO authenticated USING (routero_private.alcanza_venta(empresa_id, venta_id));
CREATE POLICY lectura ON public.paradas FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1 FROM public.rutas r WHERE ((r.empresa_id = paradas.empresa_id) AND (r.id = paradas.ruta_id) AND routero_private.ve_ruta(r.empresa_id, r.chofer_id)))));
CREATE POLICY lectura ON public.perfiles FOR SELECT TO authenticated USING ((routero_private.puede_alguno(empresa_id, ARRAY['equipo:gestionar'::text, 'perfiles:editar'::text]) OR (EXISTS ( SELECT 1 FROM public.membresias m WHERE ((m.empresa_id = perfiles.empresa_id) AND (m.perfil_id = perfiles.id) AND (m.usuario_id = ( SELECT auth.uid() AS uid)) AND m.activa)))));
CREATE POLICY lectura ON public.productos FOR SELECT TO authenticated USING (routero_private.puede_alguno(empresa_id, ARRAY['ver:catalogo'::text, 'catalogo:editar'::text, 'venta:crear'::text, 'ver:inventario'::text, 'inventario:registrar'::text]));
CREATE POLICY lectura ON public.rutas FOR SELECT TO authenticated USING (routero_private.ve_ruta(empresa_id, chofer_id));
CREATE POLICY lectura ON public.variantes FOR SELECT TO authenticated USING (routero_private.puede_alguno(empresa_id, ARRAY['ver:catalogo'::text, 'catalogo:editar'::text, 'venta:crear'::text, 'ver:inventario'::text, 'inventario:registrar'::text]));
CREATE POLICY lectura ON public.ventas FOR SELECT TO authenticated USING ((routero_private.ve_venta(empresa_id, creada_por, creada_en) OR (routero_private.puede(empresa_id, 'ruta:ver_propias'::text) AND routero_private.chofer_ve_venta(empresa_id, id))));
CREATE POLICY lp_signal_read ON public.lp_sync_signal FOR SELECT TO authenticated USING (( SELECT public.lp_device_enabled() AS lp_device_enabled));
CREATE POLICY miembros_visibles ON public.membresias FOR SELECT TO authenticated USING ((routero_private.puede_alguno(empresa_id, ARRAY['equipo:gestionar'::text, 'perfiles:editar'::text]) OR ((usuario_id = ( SELECT auth.uid() AS uid)) AND activa)));
CREATE POLICY senal_propia ON public.routero_senal FOR SELECT TO authenticated USING (routero_private.es_miembro(empresa_id));
CREATE POLICY routero_fotos_aislar ON storage.objects AS RESTRICTIVE TO authenticated USING (((bucket_id <> 'routero-fotos'::text) OR routero_private.foto_acceso_sin_plan(name, false))) WITH CHECK (((bucket_id <> 'routero-fotos'::text) OR routero_private.foto_acceso_sin_plan(name, true)));
CREATE POLICY routero_fotos_leer ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'routero-fotos'::text) AND routero_private.foto_acceso_sin_plan(name, false)));
CREATE POLICY routero_fotos_no_borrar ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated USING ((bucket_id <> 'routero-fotos'::text));
CREATE POLICY routero_fotos_no_sobrescribir ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated USING ((bucket_id <> 'routero-fotos'::text)) WITH CHECK ((bucket_id <> 'routero-fotos'::text));
CREATE POLICY routero_fotos_plan ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (((bucket_id <> 'routero-fotos'::text) OR routero_private.foto_acceso(name, true)));
CREATE POLICY routero_fotos_sin_anon ON storage.objects AS RESTRICTIVE TO anon USING ((bucket_id <> 'routero-fotos'::text)) WITH CHECK ((bucket_id <> 'routero-fotos'::text));
CREATE POLICY routero_fotos_subir ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'routero-fotos'::text) AND routero_private.foto_acceso_sin_plan(name, true)));

-- ===== 8. Privileges =====
-- Close everything the platform would open by default, then grant exactly what the app uses.
revoke all on function
  public.routero_aceptar_invitacion_sin_legal(text),
  public.routero_borrado_completar(uuid,uuid),
  public.routero_borrado_datos(uuid,uuid),
  public.routero_borrado_objeto_listo(uuid,uuid,text),
  public.routero_borrado_tomar(uuid),
  public.routero_crear_empresa_sin_legal(text),
  public.routero_stripe_evento(jsonb),
  routero_private.aceptar_invitacion_sin_revision(text),
  routero_private.cambios_desde_sin_bases(uuid,bigint,integer),
  routero_private.canjear_oferta(text,uuid,uuid),
  routero_private.comprobar_suscripcion(uuid),
  routero_private.consumir_prueba(uuid),
  routero_private.correo_normalizado(text),
  routero_private.crear_empresa(text),
  routero_private.crear_empresa_sin_prueba(text),
  routero_private.empresa_en_borrado(uuid),
  routero_private.es_dueno(uuid),
  routero_private.es_dueno_de(uuid,uuid),
  routero_private.es_operador(),
  routero_private.estado_suscripcion(uuid),
  routero_private.exigir_operador(),
  routero_private.guardar_limites_plan(),
  routero_private.guardar_personalizacion_sin_catalogo(uuid,jsonb),
  routero_private.huella(text,text),
  routero_private.iniciar_suscripcion(),
  routero_private.invitar_perfil_sin_autor(uuid,text,uuid),
  routero_private.ip_cliente(),
  routero_private.ip_normalizada(text),
  routero_private.legal_activar(),
  routero_private.legal_alta_auth(),
  routero_private.legal_documento_validar(),
  routero_private.legal_exigir(),
  routero_private.legal_guardar(uuid,uuid,uuid,text,jsonb,boolean,boolean,timestamp with time zone,text,boolean),
  routero_private.limpiar_prueba_negada(),
  routero_private.membresia_no_borrando(),
  routero_private.oferta_elegible(uuid,text),
  routero_private.pagos_habilitados(),
  routero_private.panel(uuid,text),
  routero_private.perfil_eliminar_sin_tope(uuid,uuid),
  routero_private.perfil_guardar_sin_tope(uuid,jsonb),
  routero_private.plan_comprable(uuid,routero_private.planes),
  routero_private.precio_especial(uuid,uuid,uuid),
  routero_private.registrar_pago_previo(uuid),
  routero_private.trg_pago_previo(),
  routero_private.v_datos_variante(jsonb),
  routero_private.validar_cambios(uuid,text,jsonb),
  routero_private.validar_cambios_sin_campos(uuid,text,jsonb),
  routero_private.validar_cambios_sin_especiales(uuid,text,jsonb),
  routero_private.validar_cambios_sin_piloto(uuid,text,jsonb),
  routero_private.validar_foto_fila(),
  routero_private.validar_personalizacion(jsonb),
  routero_private.validar_personalizacion_sin_campos(jsonb),
  routero_private.validate_custom_field_record_values()
  from public, anon, authenticated;
revoke all on function
  routero_private.contadores_iniciar_sin_plan(uuid,bigint,bigint)
  from public, anon, authenticated, service_role;
revoke all on function
  public.lp_commit(uuid,integer,jsonb),
  public.lp_device_enabled(),
  public.lp_reservar(text,integer),
  public.lp_sheet_orders(),
  public.lp_snapshot(),
  public.routero_abono_registrar(uuid,uuid,jsonb),
  public.routero_acceso_plan(uuid),
  public.routero_aceptar_invitacion(text),
  public.routero_aplicar(uuid,uuid,text,uuid,integer,jsonb),
  public.routero_asignar_perfil(uuid,uuid,uuid,boolean),
  public.routero_base_guardar(uuid,uuid,integer,jsonb),
  public.routero_cambiar_miembro(uuid,uuid,text,boolean),
  public.routero_cambios_desde(uuid,bigint,integer),
  public.routero_camion_guardar(uuid,uuid,integer,jsonb),
  public.routero_catalogo_planes(uuid),
  public.routero_checkout_datos(uuid,text,text,boolean,jsonb,text),
  public.routero_choferes(uuid),
  public.routero_contadores_iniciar(uuid,bigint,bigint),
  public.routero_crear_empresa(text),
  public.routero_equipo(uuid),
  public.routero_estado_borrado(uuid),
  public.routero_guardar_marca(uuid,jsonb),
  public.routero_guardar_personalizacion(uuid,jsonb),
  public.routero_inventario_registrar(uuid,uuid,jsonb),
  public.routero_invitar(uuid,text,text),
  public.routero_invitar_perfil(uuid,text,uuid),
  public.routero_legal_aceptar(uuid,uuid,text,jsonb,boolean,boolean,timestamp with time zone,uuid),
  public.routero_legal_estado(),
  public.routero_legal_evidencias(uuid,uuid,timestamp with time zone),
  public.routero_mi_plan(uuid),
  public.routero_mis_membresias(),
  public.routero_oferta_disponible(uuid),
  public.routero_operador_cambiar(uuid,integer,uuid,jsonb,text),
  public.routero_operador_dispositivos(uuid,uuid),
  public.routero_operador_empresas(text,integer),
  public.routero_operador_guardar_plan(jsonb,integer),
  public.routero_operador_historial(uuid),
  public.routero_operador_oferta(text,text,boolean),
  public.routero_operador_pago(uuid,uuid,bigint,text,timestamp with time zone,text),
  public.routero_operador_pagos(boolean),
  public.routero_operador_planes(),
  public.routero_panel(uuid,text),
  public.routero_perfil_eliminar(uuid,uuid),
  public.routero_perfil_guardar(uuid,jsonb),
  public.routero_perfiles(uuid),
  public.routero_personalizacion(uuid),
  public.routero_portal_datos(uuid),
  public.routero_ruta_guardar(uuid,uuid,integer,jsonb),
  public.routero_solicitar_borrado(text,text,uuid),
  public.routero_soy_operador(),
  public.routero_variante_guardar(uuid,uuid,integer,jsonb),
  public.routero_venta_anular(uuid,uuid,uuid,text),
  public.routero_venta_confirmar(uuid,uuid,jsonb),
  routero_private.abono_registrar(uuid,uuid,jsonb),
  routero_private.aceptar_invitacion(text),
  routero_private.alcanza_venta(uuid,uuid),
  routero_private.aplicar(uuid,uuid,text,uuid,integer,jsonb),
  routero_private.asignar_perfil(uuid,uuid,uuid,boolean),
  routero_private.baja_chofer_ventas(uuid,uuid,uuid[]),
  routero_private.base_guardar(uuid,uuid,integer,jsonb),
  routero_private.bloquear_senal(uuid),
  routero_private.cambiar_miembro(uuid,uuid,text,boolean),
  routero_private.cambios_desde(uuid,bigint,integer),
  routero_private.camion_guardar(uuid,uuid,integer,jsonb),
  routero_private.chofer_ve_cliente(uuid,uuid),
  routero_private.chofer_ve_venta(uuid,uuid),
  routero_private.choferes(uuid),
  routero_private.contadores_iniciar(uuid,bigint,bigint),
  routero_private.crear_plantillas(uuid),
  routero_private.empresa_nueva(),
  routero_private.equipo(uuid),
  routero_private.es_chofer(uuid,uuid),
  routero_private.es_miembro(uuid),
  routero_private.exigir_alguno(uuid,text[]),
  routero_private.exigir_alguno_sin_plan(uuid,text[]),
  routero_private.exigir_no_escalar(uuid,public.perfiles),
  routero_private.exigir_permiso(uuid,text),
  routero_private.exigir_permiso_sin_plan(uuid,text),
  routero_private.foto_acceso(text,boolean),
  routero_private.foto_acceso_sin_plan(text,boolean),
  routero_private.foto_empresa(text),
  routero_private.guardar_marca(uuid,jsonb),
  routero_private.guardar_personalizacion(uuid,jsonb),
  routero_private.guardar_respuesta(uuid,uuid,jsonb),
  routero_private.hoy_empresa(uuid),
  routero_private.inventario_registrar(uuid,uuid,jsonb),
  routero_private.invitar(uuid,text,text),
  routero_private.invitar_perfil(uuid,text,uuid),
  routero_private.marcar_revision(),
  routero_private.membresia_avisa(),
  routero_private.membresia_perfil_por_defecto(),
  routero_private.parada_borrada(),
  routero_private.perfil_eliminar(uuid,uuid),
  routero_private.perfil_guardar(uuid,jsonb),
  routero_private.perfiles_listar(uuid),
  routero_private.permisos_de(uuid),
  routero_private.plantilla(text),
  routero_private.proteger_gestion_membresia(),
  routero_private.proteger_gestion_perfil(),
  routero_private.puede(uuid,text),
  routero_private.puede_alguno(uuid,text[]),
  routero_private.reclamar_op(uuid,uuid,jsonb),
  routero_private.rol(uuid),
  routero_private.ruta_cambio_chofer(),
  routero_private.ruta_guardar(uuid,uuid,integer,jsonb),
  routero_private.siguiente_numero(uuid,text),
  routero_private.siguiente_revision(uuid),
  routero_private.tiene_gestion(uuid,text,uuid),
  routero_private.v_datos(jsonb,text),
  routero_private.v_datos_variante_sin_fotos(jsonb),
  routero_private.v_entero(jsonb,text,bigint,bigint,boolean),
  routero_private.v_texto(jsonb,text,integer),
  routero_private.v_uuid(jsonb,text,boolean),
  routero_private.validar_cambios_sin_fotos(uuid,text,jsonb),
  routero_private.validar_personalizacion_sin_plantilla(jsonb),
  routero_private.variante_guardar(uuid,uuid,integer,jsonb),
  routero_private.ve_ruta(uuid,uuid),
  routero_private.ve_venta(uuid,uuid,timestamp with time zone),
  routero_private.ve_venta_id(uuid,uuid),
  routero_private.venta_anular(uuid,uuid,uuid,text),
  routero_private.venta_confirmar(uuid,uuid,jsonb),
  routero_private.zona_empresa(uuid)
  from public, anon;
revoke all on function
  public.routero_politica_borrado()
  from public;
revoke all on table
  public.bases,
  public.camiones,
  public.clientes,
  public.config,
  public.empresas,
  public.legal_aceptaciones,
  public.legal_documentos,
  public.lineas_venta,
  public.lp_sync_signal,
  public.membresias,
  public.movimientos,
  public.pagos,
  public.paradas,
  public.perfiles,
  public.productos,
  public.routero_senal,
  public.rutas,
  public.variantes,
  public.ventas,
  routero_private.auditoria,
  routero_private.bajas,
  routero_private.contadores,
  routero_private.costos,
  routero_private.invitaciones,
  routero_private.legal_vigencia,
  routero_private.operaciones_aplicadas,
  routero_private.operadores,
  routero_private.pagos,
  routero_private.permisos_catalogo,
  routero_private.plan_historial,
  routero_private.planes,
  routero_private.stripe_eventos,
  routero_private.suscripcion_dispositivos,
  routero_private.suscripcion_historial,
  routero_private.suscripcion_pagos,
  routero_private.suscripciones
  from anon, authenticated;
revoke all on table
  routero_private.borrados,
  routero_private.evidencia_retenida,
  routero_private.ofertas,
  routero_private.ofertas_canjeadas,
  routero_private.politica_borrado,
  routero_private.pruebas_usadas,
  routero_private.secretos
  from anon, authenticated, service_role;
grant execute on function
  public.routero_politica_borrado()
  to anon, authenticated;
grant execute on function
  public.lp_commit(uuid,integer,jsonb),
  public.lp_device_enabled(),
  public.lp_reservar(text,integer),
  public.lp_sheet_orders(),
  public.lp_snapshot(),
  public.routero_abono_registrar(uuid,uuid,jsonb),
  public.routero_acceso_plan(uuid),
  public.routero_aceptar_invitacion(text),
  public.routero_aplicar(uuid,uuid,text,uuid,integer,jsonb),
  public.routero_asignar_perfil(uuid,uuid,uuid,boolean),
  public.routero_base_guardar(uuid,uuid,integer,jsonb),
  public.routero_cambiar_miembro(uuid,uuid,text,boolean),
  public.routero_cambios_desde(uuid,bigint,integer),
  public.routero_camion_guardar(uuid,uuid,integer,jsonb),
  public.routero_catalogo_planes(uuid),
  public.routero_checkout_datos(uuid,text,text,boolean,jsonb,text),
  public.routero_choferes(uuid),
  public.routero_crear_empresa(text),
  public.routero_equipo(uuid),
  public.routero_estado_borrado(uuid),
  public.routero_guardar_marca(uuid,jsonb),
  public.routero_guardar_personalizacion(uuid,jsonb),
  public.routero_inventario_registrar(uuid,uuid,jsonb),
  public.routero_invitar(uuid,text,text),
  public.routero_invitar_perfil(uuid,text,uuid),
  public.routero_legal_aceptar(uuid,uuid,text,jsonb,boolean,boolean,timestamp with time zone,uuid),
  public.routero_legal_estado(),
  public.routero_legal_evidencias(uuid,uuid,timestamp with time zone),
  public.routero_mi_plan(uuid),
  public.routero_mis_membresias(),
  public.routero_oferta_disponible(uuid),
  public.routero_operador_cambiar(uuid,integer,uuid,jsonb,text),
  public.routero_operador_dispositivos(uuid,uuid),
  public.routero_operador_empresas(text,integer),
  public.routero_operador_guardar_plan(jsonb,integer),
  public.routero_operador_historial(uuid),
  public.routero_operador_oferta(text,text,boolean),
  public.routero_operador_pago(uuid,uuid,bigint,text,timestamp with time zone,text),
  public.routero_operador_pagos(boolean),
  public.routero_operador_planes(),
  public.routero_panel(uuid,text),
  public.routero_perfil_eliminar(uuid,uuid),
  public.routero_perfil_guardar(uuid,jsonb),
  public.routero_perfiles(uuid),
  public.routero_personalizacion(uuid),
  public.routero_portal_datos(uuid),
  public.routero_ruta_guardar(uuid,uuid,integer,jsonb),
  public.routero_solicitar_borrado(text,text,uuid),
  public.routero_soy_operador(),
  public.routero_variante_guardar(uuid,uuid,integer,jsonb),
  public.routero_venta_anular(uuid,uuid,uuid,text),
  public.routero_venta_confirmar(uuid,uuid,jsonb),
  routero_private.abono_registrar(uuid,uuid,jsonb),
  routero_private.aceptar_invitacion(text),
  routero_private.alcanza_venta(uuid,uuid),
  routero_private.aplicar(uuid,uuid,text,uuid,integer,jsonb),
  routero_private.asignar_perfil(uuid,uuid,uuid,boolean),
  routero_private.base_guardar(uuid,uuid,integer,jsonb),
  routero_private.cambiar_miembro(uuid,uuid,text,boolean),
  routero_private.cambios_desde(uuid,bigint,integer),
  routero_private.camion_guardar(uuid,uuid,integer,jsonb),
  routero_private.chofer_ve_cliente(uuid,uuid),
  routero_private.chofer_ve_venta(uuid,uuid),
  routero_private.choferes(uuid),
  routero_private.equipo(uuid),
  routero_private.es_chofer(uuid,uuid),
  routero_private.es_miembro(uuid),
  routero_private.exigir_alguno(uuid,text[]),
  routero_private.exigir_permiso(uuid,text),
  routero_private.foto_acceso(text,boolean),
  routero_private.foto_acceso_sin_plan(text,boolean),
  routero_private.guardar_marca(uuid,jsonb),
  routero_private.guardar_personalizacion(uuid,jsonb),
  routero_private.hoy_empresa(uuid),
  routero_private.inventario_registrar(uuid,uuid,jsonb),
  routero_private.invitar(uuid,text,text),
  routero_private.invitar_perfil(uuid,text,uuid),
  routero_private.perfil_eliminar(uuid,uuid),
  routero_private.perfil_guardar(uuid,jsonb),
  routero_private.perfiles_listar(uuid),
  routero_private.permisos_de(uuid),
  routero_private.puede(uuid,text),
  routero_private.puede_alguno(uuid,text[]),
  routero_private.rol(uuid),
  routero_private.ruta_guardar(uuid,uuid,integer,jsonb),
  routero_private.variante_guardar(uuid,uuid,integer,jsonb),
  routero_private.ve_ruta(uuid,uuid),
  routero_private.ve_venta(uuid,uuid,timestamp with time zone),
  routero_private.ve_venta_id(uuid,uuid),
  routero_private.venta_anular(uuid,uuid,uuid,text),
  routero_private.venta_confirmar(uuid,uuid,jsonb),
  routero_private.zona_empresa(uuid)
  to authenticated;
grant execute on function
  public.routero_contadores_iniciar(uuid,bigint,bigint),
  routero_private.contadores_iniciar(uuid,bigint,bigint)
  to authenticated, service_role;
grant execute on function
  public.routero_borrado_completar(uuid,uuid),
  public.routero_borrado_datos(uuid,uuid),
  public.routero_borrado_objeto_listo(uuid,uuid,text),
  public.routero_borrado_tomar(uuid),
  public.routero_stripe_evento(jsonb)
  to service_role;
grant select on table
  public.legal_documentos
  to anon, authenticated;
grant select on table
  public.bases,
  public.camiones,
  public.clientes,
  public.config,
  public.empresas,
  public.legal_aceptaciones,
  public.lineas_venta,
  public.lp_sync_signal,
  public.membresias,
  public.movimientos,
  public.pagos,
  public.paradas,
  public.perfiles,
  public.productos,
  public.routero_senal,
  public.rutas,
  public.variantes,
  public.ventas
  to authenticated;

-- ===== 9. Realtime publication (created by Supabase) =====
alter publication supabase_realtime add table public.lp_sync_signal, public.routero_senal;

commit;
