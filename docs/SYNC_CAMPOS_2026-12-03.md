# Sync contract: every attribute of clientes, productos and config travels to Supabase (Dec 3, 2026)

Why: since the online-only rewrite the browser keeps nothing, so an attribute the server does not accept is lost on reload
(see `docs/WALKTHROUGH_2026-12-03.md`, difficulty 0). Inventory: `app/pruebas/capturas/recorrido/INVENTARIO_CAMPOS.md`.

Rules of the contract

- Transport stays the same: `routero_aplicar(p_empresa, p_op, p_entidad, p_id, p_version, p_cambios)`; the server merges
  `datos || p_cambios` (shallow, top-level keys). A nested group (`recibo`, `impuestos`, `empresa` …) is therefore always sent
  **whole** when any of its fields changes.
- Keys are `snake_case` on the wire; the client maps to/from its camelCase names in `04-sync-entidad.js` (`camposCliente`,
  `camposProducto`, `opConfig`, `FILAS.*`).
- The server validates type and size and rejects anything not listed (`campos no permitidos`, SQLSTATE 22023). Strings are
  trimmed by the client; the server checks `length <= max` and no control characters (`routero_private.v_texto`).
- Enumerations are stored as the client's own values (Spanish labels are data, as today: `Llamada`, `Crédito` …).
- `clientes.activo` remains the server-side truth for "exists for other devices"; it is still derived by the client as
  `estado_cliente <> 'Inactivo'` and both are sent.

## clientes (`routero_aplicar`, entidad `clientes`, permission `clientes:editar`)

| Wire key           | JS field          | Type / allowed                                                  | Max  |
| ------------------ | ----------------- | --------------------------------------------------------------- | ---- |
| nombre             | nombre            | string (required on create)                                     | 200  |
| direccion          | direccion         | string                                                          | 300  |
| telefono           | telefono          | string                                                          | 40   |
| telefono_2         | telefono2         | string                                                          | 40   |
| email              | email             | string                                                          | 254  |
| contacto           | contacto          | string                                                          | 120  |
| cargo_contacto     | cargoContacto     | string                                                          | 120  |
| forma_contacto     | formaContacto     | string                                                          | 30   |
| hora_llamar        | horaLlamar        | string                                                          | 80   |
| ciudad             | ciudad            | string                                                          | 120  |
| estado             | estado            | string (US state, uppercased by the client)                     | 40   |
| cp                 | cp                | string                                                          | 20   |
| zona               | zona              | string                                                          | 120  |
| tipo               | tipo              | string                                                          | 120  |
| estado_cliente     | estadoCliente     | string, one of `Activo`, `Nuevo`, `En Pausa`, `Inactivo`        |      |
| vendedor           | vendedor          | string                                                          | 120  |
| dias_fijos         | diasFijos         | array of integers 1–7, ≤ 7 items                                |      |
| frecuencia         | frecuencia        | string                                                          | 40   |
| forma_pago         | formaPago         | string                                                          | 40   |
| hora_recibir       | horaRecibir       | string                                                          | 80   |
| aviso_chofer       | avisoChofer       | string                                                          | 300  |
| notas              | notas             | string                                                          | 2000 |
| activo             | (derived)         | boolean                                                         |      |
| chofer_preferido   | choferPreferido   | uuid of a driver of the company, or null (unchanged)            |      |
| precios_especiales | preciosEspeciales | object variante_id → cents (unchanged, needs `catalogo:editar`) |      |
| campos             | campos            | object of custom fields (unchanged)                             |      |

## productos (`routero_aplicar`, entidad `productos`, permission `catalogo:editar`)

| Wire key        | JS field      | Type / allowed                                  | Max  |
| --------------- | ------------- | ----------------------------------------------- | ---- |
| nombre          | nombre        | string                                          | 200  |
| activo          | activo        | boolean                                         |      |
| foto_url        | fotoUrl       | string                                          | 2000 |
| foto            | foto          | string (`storage:` ref; now type-checked ≤ 300) | 300  |
| categoria       | categoria     | string                                          | 120  |
| notas           | notas         | string                                          | 500  |
| aplica_soda_tax | aplicaSodaTax | boolean                                         |      |
| campos          | campos        | object (unchanged)                              |      |

Variants are unchanged (`routero_variante_guardar`).

## config (`routero_aplicar`, entidad `config`, `p_id = p_empresa`, permission `config:empresa`)

Existing: `zona_horaria`, `moneda`, `asignacion_chofer`, `cargos_max_pct` (unchanged). New top-level keys:

| Wire key                 | JS field(s)                                                                                   | Type / allowed                                                                                                                                                                                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| empresa                  | empresa.{avisoLegal, lineaSoda, pie1, pie2, telefono, email}                                  | object: aviso_legal ≤1000, linea_soda ≤120, pie_1 ≤300, pie_2 ≤300, telefono ≤40, email ≤254 (strings)                                                                                                                                                                     |
| recibo                   | impresion.{copias, corte, mostrarFirma, columnas, puntos} (company receipt-printing defaults) | object: copias int 1–5; corte string ≤20; mostrar_firma bool; columnas object {"3": int 20–80, "4": int 20–100}; puntos object {"3","4": int 120–832}. The printing **method and paper are each person's preference** (`routero_guardar_preferencia`), never the company's |
| impuestos                | impuestos.{ivaPct, ivaActivo, sodaCentavosOz, sodaActivo, sodaNombre}                         | object: iva_pct number 0–30; iva_activo bool; soda_centavos_oz number 0–10; soda_activo bool; soda_nombre string ≤60                                                                                                                                                       |
| controlar_inventario     | controlarInventario                                                                           | boolean                                                                                                                                                                                                                                                                    |
| vendedores               | vendedores                                                                                    | array of strings ≤120, ≤200 items                                                                                                                                                                                                                                          |
| zonas                    | zonas                                                                                         | array of strings ≤120, ≤200 items                                                                                                                                                                                                                                          |
| dias_por_zona            | diasPorZona                                                                                   | object zona → array of integers 1–7 (≤200 zones)                                                                                                                                                                                                                           |
| dias_reparto             | diasReparto                                                                                   | array of integers 1–7, ≤7 items                                                                                                                                                                                                                                            |
| margen_por_caja_centavos | margenPorCaja                                                                                 | integer 0–100000000                                                                                                                                                                                                                                                        |
| pedido_minimo_cajas      | pedidoMinimoCajas                                                                             | integer 0–100000                                                                                                                                                                                                                                                           |
| tipos_cliente            | tiposCliente                                                                                  | array of strings ≤120, ≤200 items                                                                                                                                                                                                                                          |
| categorias               | categorias                                                                                    | array of strings ≤120, ≤500 items                                                                                                                                                                                                                                          |

Not sent, by design: `modoToquePos` (device), `vendedorActual` (the signed-in person), `personalizacionMeta`, `esquema`,
`marca`/`personalizacion`/`camiones`/`bases` (their own RPCs), per-person printer method/paper/accessibility/language/lists
(`routero_guardar_preferencia`). **Numbering** (`numeracion.proximoTicket`, `proximoRecibo`) is owned by the server counters:
Settings → Numbering calls `routero_contadores_iniciar(p_empresa, p_proximo_ticket, p_proximo_recibo)` when signed in
(permission `config:numeracion`); the local counters are only for local mode.

Whole config document ≤ 64 KB.

## Server

Every company has its `config` row from creation (`crear_empresa_sin_prueba` inserts it; the migration backfills older
companies), so the client always knows the row's version after the first read and never guesses "insert if missing".

Migration `20261203000900_routero_datos_completos.sql`: ONE function `routero_private.validar_cambios(p_empresa, p_entidad,
p_cambios)` replaces the chain `validar_cambios → _sin_campos → _sin_piloto → _sin_especiales → _sin_fotos` (the four
helpers are dropped; rule 10). SQL tests: `supabase/pruebas/pruebas_datos_completos.sql` (+ updates where old tests named the
dropped helpers).

## Client

A company's settings travel only after the first read of the company (`leidas`) and only when the person has
`config:empresa`; the sign-in path's local brand save therefore never overwrites the server with defaults.

`04-sync-entidad.js`: `camposCliente` / `CAMPOS_CLIENTE` / `FILAS.clientes`, `camposProducto` / `FILAS.productos`,
`opConfig` / `FILAS.config`; `28-config.js` numbering → `routero_contadores_iniciar`. Node tests in `prueba_sync_entidad.js`
(+ `_pg` twin) assert the exact key sets and the round trip; the fake Supabase of the browser tests stores the new keys.
