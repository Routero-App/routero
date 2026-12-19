# Base de datos de Routero

Sacado de `supabase/migrations/` (fuente de verdad), no de lo que el frontend asume. Supabase (PostgreSQL + Auth + Storage +
Realtime + Edge Functions). Dos proyectos: `routero-pruebas` (ref `fixeyuiplrixbinauwlg`), que hoy usan `test` y `prod`, y
`routero-produccion` (ref `nmecjumlqrandgsraisx`, creado el 19 dic 2026 con las 27 migraciones de este repositorio), al que `prod`
pasará en el corte (`SECURITY.md` §6). El repositorio es la fuente de verdad: `routero-pruebas` tiene diferencias hechas a mano
(permisos de `service_role`, nombres de migraciones que no están aquí); el de producción se cargó solo desde `supabase/migrations/`.

## 1. Cómo está organizado

- **Esquema consolidado:** `20261125000500_routero_esquema.sql` (estado final de 40 migraciones anteriores; su equivalencia la
  prueba `supabase/pruebas/verificar_esquema.sh`). Encima, 26 migraciones nuevas hasta `20261217000100_routero_borrado_token_vault.sql`.
- **Cambiar el esquema = un archivo nuevo** con número posterior. Nunca editar una migración aplicada (`docs/CONTRIBUIR.md`, §4.5).
- **Dos esquemas:**
  - `public`: tablas de negocio. Los clientes autenticados solo pueden **leer** (con RLS); no tienen `insert/update/delete`.
  - `routero_private`: lo interno del servidor (cobro, invitaciones, auditoría, borrados, contadores). Cerrado a `anon` y
    `authenticated`; algunas tablas cerradas incluso a `service_role`.
- **Escrituras:** solo por funciones `public.routero_*` (`security definer`, `search_path ''`) que vuelven a comprobar membresía,
  permiso, plan y validez. La principal es `routero_aplicar(empresa, op, entidad, id, version, cambios)`, idempotente por `op_id`
  (`routero_private.operaciones_aplicadas`).
- **Lectura incremental:** cada fila lleva `revision`; el cliente pide `routero_cambios_desde(cursor)` y la primera vez
  `routero_sync_compacto` (`app/public/js/SYNC_COMPACTO.md`). `public.routero_senal` (una fila por empresa, solo la revisión) va por
  Realtime para avisar que hay cambios: los datos nunca viajan por Realtime.

## 2. Tablas de negocio (`public`)

Todas llevan `empresa_id`, `id uuid`, `version` (> 0, control de concurrencia), `revision` y `datos jsonb` (objeto) con los campos
flexibles. Las llaves foráneas son compuestas `(empresa_id, x_id)`: una fila nunca puede apuntar a otra empresa.

| Tabla                                   | Qué guarda                                                | Columnas propias (además de `datos`)                                                                                                                                                       |
| --------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `empresas`                              | La distribuidora                                          | `nombre`, `marca`, `personalizacion` (≤ 20 000 caracteres), `creador_id`                                                                                                                   |
| `membresias`                            | Persona ↔ empresa                                         | `usuario_id`, `perfil_id`, `activa`, `rol` (heredado; manda el perfil)                                                                                                                     |
| `perfiles`                              | Perfil de permisos                                        | `nombre`, `color`, `permisos text[]`, `alcance_ventas` (`propias_dia`/`propias`/`todas`), `pantalla_inicial`, `plantilla`                                                                  |
| `config`                                | Configuración de la empresa (una fila, `id = empresa_id`) | —                                                                                                                                                                                          |
| `clientes`                              | Clientes de la distribuidora                              | —                                                                                                                                                                                          |
| `productos`                             | Producto                                                  | —                                                                                                                                                                                          |
| `variantes`                             | Presentación vendible de un producto                      | `producto_id`, `precio_centavos` (≥ 0 o nulo), `activo`                                                                                                                                    |
| `ventas`                                | Venta o cotización                                        | `cliente_id`, `ticket` (único por empresa), `estado` (`activa`/`anulada`), subtotal/descuento/cargos/total/pagado en centavos (≥ 0, pagado ≤ total), `creada_por`, anulación, `bajo_lista` |
| `lineas_venta`                          | Renglones de una venta                                    | `venta_id`, `variante_id`, `cantidad` (> 0), `precio_centavos`, `precio_lista_centavos`, `bajo_lista`                                                                                      |
| `pagos`                                 | Cobros a una venta                                        | `venta_id`, `monto_centavos` (> 0), `recibo` (único), `estado` (`vigente`/`anulado`), `usuario_id`                                                                                         |
| `movimientos`                           | Inventario                                                | `variante_id`, `unidades` (≠ 0), `tipo` (venta, anulación, entrada, ajuste, devolución), `revierte_id`                                                                                     |
| `camiones`, `rutas`, `paradas`, `bases` | Reparto                                                   | `rutas`: `camion_id`, `chofer_id`, `fecha`; `paradas`: `ruta_id`, `venta_id`, `orden` (único por ruta), `estado` (`pendiente`/`entregada`/`incidencia`)                                    |
| `routero_senal`                         | Revisión por empresa (Realtime)                           | `revision`                                                                                                                                                                                 |
| `legal_documentos`                      | Textos legales publicados con su SHA-256                  | `tipo`, `version`, `contenido`, `sha256`, `borrador`                                                                                                                                       |
| `legal_aceptaciones`                    | Evidencia de aceptación                                   | `usuario_id`, documentos aceptados, las dos casillas, `fecha_servidor`, `correo_confirmado`, `origen`                                                                                      |

Relaciones principales: `empresas` 1—n todo lo demás; `ventas` 1—n `lineas_venta`, `pagos`, `paradas`, `movimientos`; `productos`
1—n `variantes`; `rutas` n—1 `camiones` y 1—n `paradas`; `membresias` n—1 `perfiles` y `auth.users`.

## 3. Tablas internas (`routero_private`)

- **Cobro de Routero:** `planes`, `ofertas`, `ofertas_canjeadas`, `suscripciones` (plan, estado, fin de prueba, ids de cliente y
  suscripción de Stripe), `suscripcion_historial`, `suscripcion_pagos`, `pagos_retenidos`, `suscripcion_dispositivos`,
  `plan_historial`, `stripe_eventos` (idempotencia del webhook), `pagos` (interruptor `habilitado`), `pruebas_usadas` (huellas).
- **Equipo y acceso:** `invitaciones` (correo, `token_hash`, vencimiento), `operadores` (quién entra al panel interno),
  `permisos_catalogo` (el mismo catálogo que `app/public/js/06-permisos.js`; `prueba_perfiles.js` vigila que coincidan),
  `bajas`.
- **Integridad:** `contadores` (tickets y recibos), `operaciones_aplicadas`, `auditoria` (acción, entidad, motivo), `costos`
  (costo por variante, separado para que no lo lea quien no tiene `costos:ver`).
- **Legal y borrado:** `legal_vigencia`, `politica_borrado` (730 días de evidencia), `borrados` (cola de eliminaciones),
  `evidencia_retenida`, `preferencias` (ajustes por persona, ≤ 64 KB), `zonas_horarias`, `secretos` (sales aleatorias generadas al
  migrar; nunca en el repo).

## 4. Storage

Bucket `routero-fotos`: privado, 60 KB por archivo, solo `image/webp|jpeg|png` (`20261125000500…`, línea ~783). Ruta
`<empresa uuid>/…` (logo en `<empresa>/logo/<uuid>.<ext>`, `20261205000700_routero_logo_storage.sql`). Políticas restrictivas:
sin `anon`, sin borrar ni sobrescribir desde el cliente, subir y leer solo con acceso a esa empresa y plan vigente
(`routero_private.foto_acceso*`).

## 5. Datos sensibles

| Dato                                                 | Dónde                                      | Protección                                                         |
| ---------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------ |
| Contacto de los clientes de cada distribuidora       | `clientes.datos`                           | RLS por empresa + permiso                                          |
| Costos                                               | `routero_private.costos`                   | Solo por función, con `costos:ver`                                 |
| Correos de invitados y token de invitación           | `routero_private.invitaciones` (solo hash) | Cerrada al cliente                                                 |
| Evidencia legal                                      | `legal_aceptaciones`                       | Cada persona lee solo la suya                                      |
| Huellas de cuenta, correo e IP para la prueba gratis | `routero_private.pruebas_usadas`           | Cerrada incluso a `service_role`; la de IP se borra a los 180 días |
| Ids de Stripe                                        | `routero_private.suscripciones`            | Cerrada al cliente                                                 |
| Fotos y firmas                                       | Storage `routero-fotos`                    | Bucket privado, sin URL pública                                    |
| Cuentas (correo, contraseña)                         | `auth.users` (Supabase Auth)               | Fuera de nuestro esquema                                           |

## 6. Reglas de acceso (resumen)

- Toda tabla de `public` tiene RLS y **solo políticas `SELECT`** (`20261125000500…`, sección 7).
- Leer exige ser miembro activo (`routero_private.es_miembro`) y además el permiso que corresponda (`puede`, `puede_alguno`).
- Ventas y lo que cuelga de ellas respetan el **alcance de ventas** del perfil (`ve_venta`, `alcanza_venta`): un vendedor con
  `propias_dia` ve solo lo suyo de hoy; el chofer ve las ventas de sus rutas (`ve_ruta`).
- El plan manda sobre lo que se puede escribir: `routero_private.exigir_permiso` comprueba el permiso y que el módulo esté en el
  plan (`estado_suscripcion`); con el plan vencido la empresa queda en solo lectura (`app/public/js/SUSCRIPCIONES.md`).
- `anon` solo lee `legal_documentos`.

Detalle del modelo de permisos: [`SECURITY.md`](SECURITY.md).

## 7. Cliente ↔ servidor: dónde no coinciden

Hallazgos, no errores en sí, pero hay que saberlos:

- **Forma de los datos.** El cliente guarda 7 colecciones en memoria (`config, clientes, productos, ventas, pagos, movimientos,
meta`, `01-almacen.js`) con las variantes **dentro** del producto y las líneas **dentro** de la venta. El servidor las tiene en
  tablas aparte (`variantes`, `lineas_venta`). La traducción vive en `04-sync-entidad.js` (documentada en
  `docs/SYNC_CAMPOS_2026-12-03.md`). Rutas, paradas, camiones y bases no son colecciones de `LP.datos`.
- **`rol` en `membresias`** sigue existiendo con su lista fija, pero lo que decide es el perfil. Resto a retirar según la regla 10.
- **Permiso `config:borrar`** sigue en el catálogo del servidor aunque "Borrar todo" no funciona con una empresa de Routero. Se
  retira (decidido el 18 dic 2026, [`PRD.md`](PRD.md) §5), con una migración nueva. `config:respaldo` (exportar) y `config:demo`
  se quedan.
- **`public.lp_sync_signal` y el esquema `lp_private`** se crean en el esquema consolidado y se borran en
  `20261203000300_routero_sin_piloto.sql`. Una base nueva los crea y los borra; no queda nada, pero el archivo consolidado todavía
  nombra al piloto (`docs/CONTRIBUIR.md`, §7).
- El comentario de `20261127000100_routero_sondeo_ligero.sql` describe un sondeo cada 20 s; hoy el cliente sincroniza por señal de
  Realtime y por acción de la persona (regla 10), y el 20 000 de `04-sync-entidad.js` es la espera base entre reintentos.

## 8. Cómo probarla

`PGTZ=UTC PGURL=postgres://postgres:CLAVE@localhost:5432 bash supabase/pruebas/sql.sh` en un PostgreSQL **desechable**: aplica todas
las migraciones en orden y corre los 43 `pruebas_*.sql` más cuatro pruebas de Node contra PostgreSQL. Nunca contra un Supabase
alojado. Ver [`PRUEBAS.md`](PRUEBAS.md) §5 y `supabase/pruebas/LEEME.md`.
