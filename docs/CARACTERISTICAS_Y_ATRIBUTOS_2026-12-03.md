# Routero — features and attributes

Read-only review of the walkthrough logs (`RECORRIDO_LOCAL.md`, `RECORRIDO_ROUTERO_1–3.md`), `app/public/js`, and the schema in `supabase/migrations`. Nothing was run.

## Notation

- **Field in code**: `datos.<key>` means a key inside the entity's `datos` jsonb in Supabase. Local-only fields are written `local: <name>`. Extracted columns are written as `col <name>`.
- **Where it lives**: `table.column` for extracted columns, `table.datos.<key>` for the jsonb, or `not sent` when the value stays in device memory only.
- **Saved through**: the RPC the sync layer calls (`04-sync-entidad.js`, table `ACCIONES`), or `none` when nothing is sent.
- **Required / validation**: the rule from `en.js` (text key), the UI code, or the server check (`SQL fn <name>`). Migration `20261125000500_routero_esquema.sql` unless named.
- Every entity row carries `empresa_id`, `id`, `version` and `revision`; `datos` is the jsonb. The `rutas`, `paradas`, `camiones`, `bases` and `clientes` tables have no extracted business columns except where noted.

---

## 1. Home

**Features**

- Dashboard of sales, tickets, cases and payments for Today, This week and This month (LOCAL 7; R1 3).
- Buttons: New sale, Record payment, Reports.
- Sync chip: "Local mode · nothing is saved" or "Online · saved in Routero / Synced" (LOCAL 7; R2 2).
- Shows the signed-in person as the sales rep (R2 2; R3 3).
- Empty-company hint with a link to load test data (R2 4).

**Attributes**: none stored. Figures are computed from `ventas`, `pagos` and `movimientos` already in memory (LOCAL 42).

---

## 2. Point of sale (creates a sale)

**Features**

- Customer picker; default "General public" CL-0000 (LOCAL 24).
- Product list with search, category filter and sorts: category, name, price, best sellers (30 days), stock, recent (LOCAL 22–23).
- Tap a product: pack chooser with case keypad (1–9, 0, +10, Clear) (LOCAL 25).
- View ticket: lines, totals, delivery date and zone warning (LOCAL 28).
- Payment: method, amount received, change, reference, note, discount ($ or %), other charges, sales tax, soda tax, notes, sales rep (pos labels `pos.r`–`pos.u`, `pos.10`–`pos.12`).
- Save on credit, Save quote, Collect; confirm for cash-only customers (LOCAL 26, 29, 30; `pos.2i`).
- Apply customer credit to open tickets when saving (`pos.10`, `pos.11`).
- Clear ticket with confirm (`pos.29`, `pos.2a`).
- Edit an unpaid, undelivered sale; a sale in Routero cannot be edited once sent (`pos.a`, `alm.r`).

**Sale (`ventas`) attributes**

| Attribute (as shown) | Field in code                                  | Required / validation                                                                                   | Where it lives in Supabase                                                               | Saved through (RPC)                                                                                  |
| -------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Ticket #             | `ticket` (assigned at save)                    | Assigned by server, >0, unique per company (`ventas_ticket_unico`); shown as "Next ticket: #" (`pos.g`) | `ventas.ticket`                                                                          | `routero_venta_confirmar` (number returned and applied, `04` RESPUESTAS)                             |
| Invoice #            | derived `INV-<year>-<ticket>`                  | none; not stored (LOCAL 48)                                                                             | derived only                                                                             | n/a                                                                                                  |
| Date                 | `fecha`                                        | ISO date; bad date refused "fecha invalida"                                                             | `ventas.datos.fecha`                                                                     | `routero_venta_confirmar`                                                                            |
| Customer             | `clienteId` → `cliente_id`                     | Required; defaults to CL-0000 (`alm.c`)                                                                 | `ventas.cliente_id` (FK to `clientes`)                                                   | `routero_venta_confirmar`                                                                            |
| Customer snapshot    | `cliente` (copy at sale time)                  | copied, not validated                                                                                   | `ventas.datos.cliente`                                                                   | `routero_venta_confirmar`                                                                            |
| Sales rep            | `vendedor` (from `config.vendedorActual`)      | free text from the sales-rep list                                                                       | `ventas.datos.vendedor`                                                                  | `routero_venta_confirmar`                                                                            |
| Created by           | `creadaPor`                                    | auth user                                                                                               | `ventas.creada_por`                                                                      | `routero_venta_confirmar` (server sets)                                                              |
| Created at           | (server)                                       | default now                                                                                             | `ventas.creada_en`                                                                       | server                                                                                               |
| Discount             | `descuentoModo`, `descuentoValor`, `descuento` | ≥0, not more than subtotal ("descuento excede el subtotal"); needs price-change permission              | `ventas.descuento_centavos`, `ventas.datos.descuentoModo`, `ventas.datos.descuentoValor` | `routero_venta_confirmar`                                                                            |
| Other charges        | `otrosCargos`                                  | ≥0                                                                                                      | `ventas.cargos_centavos` (sum) and `ventas.datos.otrosCargos`                            | `routero_venta_confirmar`                                                                            |
| Sales tax (IVA)      | `iva`                                          | sum into `cargos_centavos`; capped by `cargos_max_pct` ("cargos exceden el maximo permitido")           | `ventas.cargos_centavos`, `ventas.datos.iva`                                             | `routero_venta_confirmar`                                                                            |
| Soda tax             | `sodaTax`                                      | per line flag `aplicaSodaTax`                                                                           | `ventas.datos.sodaTax`                                                                   | `routero_venta_confirmar`                                                                            |
| Subtotal             | `subtotal` (computed)                          | computed by server                                                                                      | `ventas.subtotal_centavos`                                                               | `routero_venta_confirmar`                                                                            |
| Total                | `total` (computed)                             | ≥0 ("total negativo")                                                                                   | `ventas.total_centavos`                                                                  | `routero_venta_confirmar`                                                                            |
| Amount paid          | `pagado` (computed)                            | 0 to total (`ventas_pagado_valido`)                                                                     | `ventas.pagado_centavos`                                                                 | `routero_venta_confirmar`, `routero_abono_registrar`                                                 |
| Status               | `estado` ("abierta" in memory)                 | `activa` or `anulada`                                                                                   | `ventas.estado`                                                                          | `routero_venta_confirmar`, `routero_venta_anular`                                                    |
| Below list price     | `bajo_lista` (computed)                        | derived from lines                                                                                      | `ventas.bajo_lista`                                                                      | server                                                                                               |
| Notes                | `notas`                                        | ≤2000                                                                                                   | `ventas.datos.notas`                                                                     | `routero_venta_confirmar`                                                                            |
| Delivery date        | `entrega.fecha`                                | warning if zone does not serve the day (`pos.13`)                                                       | `rutas.fecha` and `paradas` (created by the sale's `asignar`)                            | `routero_venta_confirmar` (only when a truck and driver of Routero are chosen; otherwise `not sent`) |
| Delivery truck       | `entrega.camionId`                             | truck must exist ("camion invalido")                                                                    | `rutas.camion_id`                                                                        | `routero_venta_confirmar`                                                                            |
| Delivery driver      | `camion.choferId`                              | must be a driver ("chofer invalido")                                                                    | `rutas.chofer_id`                                                                        | `routero_venta_confirmar`                                                                            |
| Quote                | `tipo: "cotizacion"`                           | quotes are local only (`soloLocal("cotizacion")`)                                                       | `not sent`                                                                               | none                                                                                                 |

**Sale line (`lineas_venta`) attributes**

| Attribute (as shown) | Field in code                | Required / validation                                                        | Where it lives in Supabase                                                   | Saved through (RPC)       |
| -------------------- | ---------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------- |
| Product              | `productoId`                 | Required                                                                     | `lineas_venta.datos.productoId`                                              | `routero_venta_confirmar` |
| Pack                 | `varianteId` → `variante_id` | Required; variant must be active ("variante inactiva")                       | `lineas_venta.variante_id` (FK)                                              | `routero_venta_confirmar` |
| Cases                | `cajas` → `cantidad`         | integer >0 ("lineas invalidas")                                              | `lineas_venta.cantidad`                                                      | `routero_venta_confirmar` |
| Price per case       | `precio` → `precio_centavos` | ≥0; list price snapshot in `precio_lista_centavos`                           | `lineas_venta.precio_centavos`, `lineas_venta.precio_lista_centavos`         | `routero_venta_confirmar` |
| Below list           | (computed)                   | flagged when price below list                                                | `lineas_venta.bajo_lista`                                                    | server                    |
| Description          | `descripcion`                | ≤300                                                                         | `lineas_venta.datos.descripcion`                                             | `routero_venta_confirmar` |
| Units per case       | `unidades`                   | optional                                                                     | `lineas_venta.datos.unidades`                                                | `routero_venta_confirmar` |
| Ounces               | `oz`                         | optional                                                                     | `lineas_venta.datos.oz`                                                      | `routero_venta_confirmar` |
| SKU                  | `sku`                        | ≤60                                                                          | `lineas_venta.datos.sku`                                                     | `routero_venta_confirmar` |
| Soda tax applies     | `aplicaSodaTax`              | boolean                                                                      | `lineas_venta.datos.aplicaSodaTax`                                           | `routero_venta_confirmar` |
| Special price        | `especial`                   | boolean; origin `origen_precio` (`especial`, `lista`, `manual`, `sin_lista`) | `lineas_venta.datos.especial`, `.origen_precio`, `.precio_especial_centavos` | `routero_venta_confirmar` |

**Initial payment (`pagos`)** created with the sale when money is taken at save

| Attribute (as shown) | Field in code        | Required / validation                                     | Where it lives in Supabase                   | Saved through (RPC)       |
| -------------------- | -------------------- | --------------------------------------------------------- | -------------------------------------------- | ------------------------- |
| Amount received      | `pago.monto`         | >0; not more than total ("abono excede el saldo")         | `pagos.monto_centavos`                       | `routero_venta_confirmar` |
| Method               | `pago.metodo`        | Efectivo, Cheque, Zelle, Tarjeta, Crédito (`pos` METODOS) | `pagos.datos.metodo`                         | `routero_venta_confirmar` |
| Received / change    | `recibido`, `cambio` | numeric; change shown as "Change:" (`pos.1z`)             | `pagos.datos.recibido`, `pagos.datos.cambio` | `routero_venta_confirmar` |
| Reference            | `referencia`         | ≤200                                                      | `pagos.datos.referencia`                     | `routero_venta_confirmar` |
| Receipt #            | `recibo` (server)    | >0, unique per company (`pagos_recibo_unico`)             | `pagos.recibo`                               | `routero_venta_confirmar` |

---

## 3. Sales (list and detail)

**Features**

- List with From/To, zone, sales rep, payment status (Pending, Partial, Paid, Voided), type (sales or quotes), price (sales below list price) and clear filters (LOCAL 32; `ven.5`–`ven.c`).
- Count and sum of the filtered rows: "2 results · Sum: $44.00" (LOCAL 32).
- Detail: Reprint, Record payment, Signature, Edit (when allowed), Duplicate as new sale, Void, View customer profile (LOCAL 33).
- Void with a reason; voided sales stay visible (LOCAL 37).
- Convert a quote to a sale (`ven.14`).

**Attributes**: the sale and line attributes listed under Point of Sale apply. Additional fields:

| Attribute (as shown) | Field in code                    | Required / validation                                                   | Where it lives in Supabase | Saved through (RPC)    |
| -------------------- | -------------------------------- | ----------------------------------------------------------------------- | -------------------------- | ---------------------- |
| Voided on            | (set on void)                    | set by server                                                           | `ventas.anulada_en`        | `routero_venta_anular` |
| Voided by            | (set on void)                    | auth user                                                               | `ventas.anulada_por`       | `routero_venta_anular` |
| Void reason          | `motivo` / `motivoAnulacion`     | 5 to 500 characters ("motivo invalido"); required in Routero (`ven.26`) | `ventas.motivo_anulacion`  | `routero_venta_anular` |
| Payment status       | derived from `pagado` vs `total` | Pending when paid 0; Partial; Paid (`pos.1t`)                           | derived                    | n/a                    |

---

## 4. Customers

**Features**

- List with search, status (all, Active, New, On hold, Inactive), type, sales rep and "owes" filters (`cli.1f`–`cli.1u`).
- Customer detail: balance, current tickets, payment method, buttons Call, WhatsApp, Map, Edit, New sale (LOCAL 21).
- New or edit form: Identification, Contact, Location, Business, Delivery (sections `cli.9`, `cli.e`, `cli.o`, `cli.u`, `pos.p`).
- Duplicate lookup in the data layer (`posiblesDuplicados`, `01-almacen.js`); where the form calls it was not traced.
- Custom fields (`campos`) per customer.
- Special prices per customer (needs catalog-edit permission; `precios_especiales`).

**Attributes**

| Attribute (as shown)                                   | Field in code                                           | Required / validation                                              | Where it lives in Supabase             | Saved through (RPC)                   |
| ------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------- | ------------------------------------- |
| Business name (`cli.a`)                                | `nombre`                                                | Required ("Enter the business name.", `cli.12`); ≤200              | `clientes.datos.nombre`                | `routero_aplicar` (entity `clientes`) |
| Phone (`pers.1k`)                                      | `telefono`                                              | 10 digits ("cli.14"); phone or address required ("cli.13"); ≤40    | `clientes.datos.telefono`              | `routero_aplicar`                     |
| Address (`cli.p`)                                      | `direccion`                                             | Phone or address required; ≤300                                    | `clientes.datos.direccion`             | `routero_aplicar`                     |
| Active                                                 | `estadoCliente !== "Inactivo"` → `activo`               | boolean                                                            | `clientes.datos.activo`                | `routero_aplicar`                     |
| Preferred driver (label not traced)                    | `choferPreferido` → `chofer_preferido`                  | must be a driver ("chofer invalido")                               | `clientes.datos.chofer_preferido`      | `routero_aplicar`                     |
| Special prices (label not traced)                      | `preciosEspeciales` → `precios_especiales`              | Variant UUIDs; 1 to 10,000,000,000 cents; needs `catalogo:editar`  | `clientes.datos.precios_especiales`    | `routero_aplicar`                     |
| Custom fields (`campos`)                               | `campos`                                                | Ids `f` + 3–15 letters/digits; ≤60 fields; text ≤200               | `clientes.datos.campos`                | `routero_aplicar`                     |
| Customer id                                            | `id` (local `CL-1000`, Routero UUID)                    | UUID in Routero; local id mapped in memory                         | `clientes.id` (UUID)                   | `routero_aplicar` (create)            |
| Status (`asis.f`, label "State" in the form, see gaps) | `estadoCliente`: Activo, Nuevo, En Pausa, Inactivo      | Only Inactivo is stored; others read back as Activo                | `clientes.datos.activo` (boolean only) | `routero_aplicar`                     |
| Business type (`asis.s`)                               | `tipo` (from `config.tiposCliente`)                     | choice from list                                                   | `not sent`                             | none                                  |
| Contact person (`cli.f`)                               | `contacto`                                              | free text                                                          | `not sent`                             | none                                  |
| Title (`cli.h`)                                        | `cargoContacto`                                         | free text                                                          | `not sent`                             | none                                  |
| Phone 2 (`cli.k`)                                      | `telefono2`                                             | 10 digits ("cli.15")                                               | `not sent`                             | none                                  |
| Email (`login.s`)                                      | `email`                                                 | email format                                                       | `not sent`                             | none                                  |
| Contact method (`cli.l`)                               | `formaContacto` (Llamada, WhatsApp, Mensaje)            | choice                                                             | `not sent`                             | none                                  |
| Best time to call (`cli.m`)                            | `horaLlamar`                                            | free text                                                          | `not sent`                             | none                                  |
| City (`asis.e`)                                        | `ciudad`                                                | free text                                                          | `not sent`                             | none                                  |
| State (`asis.f`)                                       | `estado`                                                | upper-cased                                                        | `not sent`                             | none                                  |
| ZIP code (`cli.r`)                                     | `cp`                                                    | 5 digits ("cli.16")                                                | `not sent`                             | none                                  |
| Delivery zone (`cli.s`)                                | `zona` (from `config.zonas`)                            | choice                                                             | `not sent`                             | none                                  |
| Payment method (`cli.v`)                               | `formaPago` (Cheque o efectivo, Solo efectivo, Crédito) | choice; "Solo efectivo" triggers cash-only confirm                 | `not sent`                             | none                                  |
| Order frequency (`cli.w`)                              | `frecuencia`                                            | Semanal, Dos veces por semana, Cada dos semanas, Cada tres semanas | `not sent`                             | none                                  |
| Fixed order days (`cli.x`)                             | `diasFijos`                                             | day numbers                                                        | `not sent`                             | none                                  |
| Delivery window (`cli.y`)                              | `horaRecibir`                                           | free text                                                          | `not sent`                             | none                                  |
| Note for the driver (`cli.10`)                         | `avisoChofer`                                           | free text                                                          | `not sent`                             | none                                  |
| Sales rep (`pers.a`)                                   | `vendedor`                                              | choice from sales-rep list                                         | `not sent`                             | none                                  |
| Notes (`pos.u`)                                        | `notas`                                                 | free text                                                          | `not sent`                             | none                                  |

Note: the balance, the ticket count and the payment method on the detail screen are derived from `ventas` and `pagos`, not stored on the customer.

---

## 5. Catalog

**Features**

- Product list with search, category filter, sort (category, name, price, best sellers, stock) (LOCAL 8, 15).
- Copy the list for WhatsApp, with or without prices (`cat.3`, `cat.7`).
- New or edit product: name, category (or new category), notes, photo (HTTPS link or stored photo), soda tax checkbox, custom fields (`cat.` and `pf-` fields in `24-catalogo.js`).
- Packs: sizes and flavors as chips, "Create combinations" for sizes × flavors, "Add a pack" for one-by-one (`cat.p`, `cat.s`, `cat.t`).
- Each pack: size, flavor, units per case, ounces, SKU, price per case, cost per case, price from, suggested price, initial stock, minimum, active, own photo (`cat.z`–`cat.1e`).
- Deactivate a product; deactivate or remove a pack (`cat.a`, `cat.1o`, `cat.1n`).
- Accept or remove suggested flavors and sizes (`cat.13`, `cat.1v`–`cat.1x`).

**Product (`productos`) attributes**

| Attribute (as shown)       | Field in code          | Required / validation                                      | Where it lives in Supabase                       | Saved through (RPC)                    |
| -------------------------- | ---------------------- | ---------------------------------------------------------- | ------------------------------------------------ | -------------------------------------- |
| Name (`cli.g`)             | `nombre`               | Required ("Enter the product name.", `cat.21`); ≤200       | `productos.datos.nombre`                         | `routero_aplicar` (entity `productos`) |
| Category (`com.l`)         | `categoria`            | Required ("Choose or enter the category.", `cat.22`); ≤120 | `productos.datos.categoria`                      | `routero_aplicar`                      |
| Active                     | `activo`               | boolean                                                    | `productos.datos.activo`                         | `routero_aplicar`                      |
| Photo link (`cat.h`)       | `fotoUrl` → `foto_url` | HTTPS ("Enter a valid HTTPS link.", `cat.20`); ≤2000       | `productos.datos.foto_url`                       | `routero_aplicar`                      |
| Photo (`cat.i`)            | `foto`                 | stored photo reference ("storage:")                        | `productos.datos.foto`                           | `routero_aplicar`                      |
| Notes (`pos.u`)            | `notas`                | free text                                                  | `not sent` (not in `camposProducto`)             | none                                   |
| Soda tax applies (`cat.n`) | `aplicaSodaTax`        | boolean                                                    | `not sent` at product level (sent per sale line) | none                                   |
| Custom fields              | `campos`               | as customers                                               | `productos.datos.campos`                         | `routero_aplicar`                      |

**Pack (`variantes`) attributes**

| Attribute (as shown)         | Field in code                | Required / validation                                   | Where it lives in Supabase                    | Saved through (RPC)            |
| ---------------------------- | ---------------------------- | ------------------------------------------------------- | --------------------------------------------- | ------------------------------ |
| Size (`lista.l`)             | `tamano`                     | ≤120 text                                               | `variantes.datos.tamano`                      | `routero_variante_guardar`     |
| Flavor (`cat.14`)            | `sabor`                      | ≤120                                                    | `variantes.datos.sabor`                       | `routero_variante_guardar`     |
| Units per case (`cat.ucaja`) | `unidades`                   | integer 0 to 1,000,000                                  | `variantes.datos.unidades`                    | `routero_variante_guardar`     |
| Ounces (`cat.15`)            | `oz`                         | number 0 to 1,000,000                                   | `variantes.datos.oz`                          | `routero_variante_guardar`     |
| SKU                          | `sku`                        | ≤120                                                    | `variantes.datos.sku`                         | `routero_variante_guardar`     |
| Price per case (`cat.16`)    | `precio` → `precio` in cents | 0 to 10,000,000,000; blank means "To be set" (`cat.17`) | `variantes.precio_centavos` (null when blank) | `routero_variante_guardar`     |
| Cost per case (`cat.18`)     | `costo` → `costo_centavos`   | Only with cost permission (`costos:ver`)                | `routero_private.costos.costo_centavos`       | `routero_variante_guardar`     |
| Minimum (`ini.p`)            | `minimo`                     | integer 0 to 1,000,000                                  | `variantes.datos.minimo`                      | `routero_variante_guardar`     |
| Active (`cat.act`)           | `activo`                     | boolean                                                 | `variantes.activo`                            | `routero_variante_guardar`     |
| Own photo (`cat.1d`)         | `foto`                       | stored photo reference                                  | `variantes.datos.foto`                        | `routero_variante_guardar`     |
| Product link                 | `producto_id`                | required on create                                      | `variantes.producto_id`                       | `routero_variante_guardar`     |
| Initial stock (`cat.1a`)     | `_inicial`                   | entry movement created when the product is saved        | `movimientos` (tipo `entrada`)                | `routero_inventario_registrar` |

Note: the suggested price needs the supplier cost first ("Enter the supplier cost first.", `cat.1k`). Packs with sales or stock movements cannot be deleted (`cat.1m`).

---

## 6. Inventory

**Features**

- Stock in cases with totals: cases in warehouse, value at cost (packs with cost only), below minimum or negative (LOCAL 38).
- Stock movements list with search and type filter (`im-f` and `inv.`).
- Receive goods: note or supplier, products received, cases per product (LOCAL 39; `inv.9`–`inv.v`).
- Adjustment (count): how many cases counted against what the system says (`inv.13`, `inv.14`).
- Return (`dv-`): cases returned (`dv-cajas`).
- Shortages to buy: list, downloadable (`inv.1s`).
- Trucks and sales reps tab (`inv.3`, `inv.1y`–`inv.1z`).

**Attributes**

| Attribute (as shown)      | Field in code       | Required / validation                                    | Where it lives in Supabase                    | Saved through (RPC)                                                                                                                 |
| ------------------------- | ------------------- | -------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Note / supplier (`inv.r`) | `nota`              | ≤300 ("campo invalido: nota")                            | `movimientos.datos.nota`                      | `routero_inventario_registrar`                                                                                                      |
| Movement type             | `tipo`              | venta, anulacion, entrada, ajuste, devolucion            | `movimientos.tipo`                            | `routero_inventario_registrar` (entrada, ajuste, devolucion); `routero_venta_confirmar` (venta); `routero_venta_anular` (anulacion) |
| Units (cases)             | `unidades` (signed) | not zero ("campo invalido: unidades")                    | `movimientos.unidades`                        | `routero_inventario_registrar`                                                                                                      |
| Pack                      | `varianteId`        | active pack ("variante invalida")                        | `movimientos.variante_id`                     | `routero_inventario_registrar`                                                                                                      |
| Sale link                 | `venta_id`          | optional                                                 | `movimientos.venta_id`                        | server                                                                                                                              |
| Reverses                  | `revierte_id`       | optional                                                 | `movimientos.revierte_id`                     | server                                                                                                                              |
| Counted cases (`inv.14`)  | count input         | integer; "Enter the number of cases counted." (`inv.18`) | stored as the adjusting movement's `unidades` | `routero_inventario_registrar`                                                                                                      |
| Minimum stock (`ini.p`)   | `minimo`            | integer 0 to 1,000,000                                   | `variantes.datos.minimo`                      | `routero_variante_guardar`                                                                                                          |
| Recorded by               | (server)            | auth user                                                | `movimientos.usuario_id`                      | server                                                                                                                              |
| Created at                | (server)            | default now                                              | `movimientos.creado_en`                       | server                                                                                                                              |

---

## 7. Deliveries

**Features**

- Day view with previous day, next day and "Next delivery" (`ent.3`–`ent.5`; LOCAL 40–41).
- Zone filter; zones for the day (`ent.2`).
- Unassigned orders for the day, with truck and driver assignment (`ent.c`).
- Route per truck and day, stops in order, move a stop up or down (`moverParada`).
- Print: route list or load list on letter page (`ent.a`, `ent.b`).
- Driver mode: own routes only; mark each stop delivered or incident; receiver name, time and signature (`ent.ver_firma`).
- Change a stop's delivery date (`ent.1e`–`ent.1h`).
- Collect payments on delivery (driver with `cobro:registrar`).

**Attributes**

| Attribute (as shown)      | Field in code                                          | Required / validation                                                                           | Where it lives in Supabase               | Saved through (RPC)                               |
| ------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------- |
| Delivery date (`ent.fec`) | `fecha`                                                | date ("fecha invalida")                                                                         | `rutas.fecha`                            | `routero_ruta_guardar`, `routero_venta_confirmar` |
| Truck                     | `camion_id`                                            | must exist ("camion invalido")                                                                  | `rutas.camion_id`                        | `routero_ruta_guardar`                            |
| Driver                    | `chofer_id`                                            | must be a driver ("chofer invalido")                                                            | `rutas.chofer_id`                        | `routero_ruta_guardar`                            |
| Stop order                | `orden`                                                | >0, unique per route ("parada repetida")                                                        | `paradas.orden`                          | `routero_ruta_guardar`                            |
| Stop sale                 | `venta_id`                                             | sale can be in one pending route only                                                           | `paradas.venta_id`                       | `routero_ruta_guardar`, `routero_venta_confirmar` |
| Stop status               | `estado` (pendiente, en_camino, entregada, incidencia) | only route editors set pendiente ("estado no permitido"); en_camino counts as open (2026-12-05) | `paradas.estado`                         | `routero_aplicar` (entity `paradas`)              |
| Received by               | `recibido_por`                                         | ≤120; only when entregada ("evidencia requiere entrega")                                        | `paradas.datos.recibido_por`             | `routero_aplicar`                                 |
| Delivered at              | `entregado_en`                                         | ISO UTC timestamp                                                                               | `paradas.datos.entregado_en`             | `routero_aplicar`                                 |
| Signature                 | `firma`                                                | PNG data URL, width 1–400, height 1–1200, ≤200,022 characters                                   | `paradas.datos.firma`                    | `routero_aplicar`                                 |
| Signer name               | `firma_nombre`                                         | ≤120; needs `firma`                                                                             | `paradas.datos.firma_nombre`             | `routero_aplicar`                                 |
| Truck name                | `nombre`                                               | 1 to 80 characters ("campo invalido: nombre")                                                   | `camiones.datos.nombre`                  | `routero_camion_guardar`                          |
| Capacity                  | `capacidad`                                            | integer, cases                                                                                  | `camiones.datos.capacidad`               | `routero_camion_guardar`                          |
| Truck active              | `activo`                                               | boolean                                                                                         | `camiones.datos.activo`                  | `routero_camion_guardar`                          |
| Truck driver              | `chofer_id` (camion)                                   | must be a driver                                                                                | `camiones.datos.chofer_id`               | `routero_camion_guardar`                          |
| Departure base            | `base_salida_id`                                       | must exist ("base invalida")                                                                    | `camiones.datos.base_salida_id`          | `routero_camion_guardar`                          |
| Parking base              | `base_estacionamiento_id`                              | must exist                                                                                      | `camiones.datos.base_estacionamiento_id` | `routero_camion_guardar`                          |

Note: a truck and driver are required for a sale's stop to go to Routero; without them the stop stays local (`04-sync-entidad.js` opVenta).

---

## 8. Payments & collections

**Features**

- Totals: total receivables, overdue (more than 30 days), customer credit (LOCAL 34).
- Customers with a balance, oldest first, colour by age: green under 7 days, amber 7–30, red over 30 (LOCAL 34).
- Record payment: choose customer (with balance shown), amount, Full balance button, method, reference, note, apply to tickets oldest first or split (LOCAL 35–36).
- Payment receipt: view or print (LOCAL 36).
- Show voided payments and void a payment, with confirm (`pag.13`, `pag.1e`–`pag.1l`).
- Unapplied payments and payments from voided tickets (`pag.y`).

**Attributes**

| Attribute (as shown)                                        | Field in code                                        | Required / validation                                                                         | Where it lives in Supabase                 | Saved through (RPC)                          |
| ----------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------- |
| Receipt # (`REC-01002`)                                     | `recibo`                                             | >0, unique per company                                                                        | `pagos.recibo`                             | `routero_abono_registrar` (server numbering) |
| Customer (`cli` label)                                      | via ticket's `cliente_id`                            | required ("Choose a customer.", `alm.x`)                                                      | `ventas.cliente_id`                        | n/a (derived)                                |
| Amount (`pos.s`)                                            | `monto`                                              | >0 ("Enter an amount greater than zero.", `alm.y`); per ticket ≤ balance (`alm.11`, `alm.12`) | `pagos.monto_centavos` (per ticket row)    | `routero_abono_registrar`                    |
| Method (`pag.9`)                                            | `metodo` (Efectivo, Cheque, Zelle, Tarjeta, Crédito) | choice                                                                                        | `pagos.datos.metodo`                       | `routero_abono_registrar`                    |
| Reference (`pos.t`) / check or Zelle confirmation (`pag.a`) | `referencia`                                         | ≤200                                                                                          | `pagos.datos.referencia`                   | `routero_abono_registrar`                    |
| Note (`inv.15`)                                             | `nota`                                               | ≤300                                                                                          | `pagos.datos.nota`                         | `routero_abono_registrar`                    |
| Apply to tickets (`pag.c`)                                  | `aplicaciones`                                       | sum ≤ payment ("alm.10"); each ≤ ticket balance                                               | `pagos.venta_id` (one row per ticket)      | `routero_abono_registrar`                    |
| Payment date                                                | `fecha`                                              | date                                                                                          | `pagos.datos.fecha`                        | `routero_abono_registrar`                    |
| Payment group                                               | `cobro_id`                                           | id of the payment batch                                                                       | `pagos.datos.cobro_id`                     | `routero_abono_registrar`                    |
| Collected by                                                | `vendedor`; `usuario_id`                             | auth user                                                                                     | `pagos.usuario_id`, `pagos.datos.vendedor` | `routero_abono_registrar`                    |
| Payment status                                              | `estado` (vigente, anulado)                          | `vigente` or `anulado`                                                                        | `pagos.estado`                             | server (void path: see gaps)                 |
| Voided at / by                                              | (set on void)                                        |                                                                                               | `pagos.anulado_en`, `pagos.anulado_por`    | server                                       |

Note: in Routero a synced payment cannot be voided directly; the sale is voided instead ("A payment sent to Routero can only be corrected by voiding the sale.", `alm.17`).

---

## 9. Reports

**Features**

- Period presets: Today, This week, This month, Last month, Custom range (LOCAL 42; `30-reportes.js`).
- Views: Sales, Receivables, Below list price, Payments (LOCAL 42; `rep.v.*`).
- Sales grouped by day, by sales rep, or products by cases sold (`ven.r`, `ven.s`, `ven.t`).
- Customers who stopped ordering (`ven.e`–`ven.g`).
- Gated by permissions (`ver:ventas`, `ver:pagos`) and modules (`reportes`, `cobros`).

**Attributes**: none stored. Figures derive from `ventas` (`total_centavos`, `bajo_lista`, `datos.precio_sin_lista`), `pagos` (`monto_centavos`, `estado`), and `lineas_venta`. Server panel (`SQL fn` panel) accepts only `hoy`, `semana` and `mes`, and needs `ver:ventas` with all-sales scope.

---

## 10. Settings

Sections, grouped as the screen groups them (`28-config.js` lines 17–110): Account (Plan, Account, Team), Business (Company, Personalize, Custom fields), Sales and receipts (Printer, Numbering, Taxes, Price), Operations (Inventory, Sales reps, Zones, Trucks, Bases), This device (Language, Accessibility), Data (Backup, Demo), Help (Web, About), Danger zone (Delete).

### 10.1 Company (`empresa`)

**Features**: business name, short name (sidebar), slogan, logo, brand colors, phone, email, website, city, state, logo on receipt (LOCAL 43; `cfg.1`).

| Attribute (as shown)                          | Field in code                                     | Required / validation                                                    | Where it lives in Supabase                             | Saved through (RPC)                              |
| --------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------ |
| Name (company)                                | `marca.nombre` (and `empresa.nombre`)             | Required (`empresas_nombre_check`, "Enter your company name.", `asis.q`) | `empresas.nombre` (create) and `empresas.marca.nombre` | `routero_crear_empresa`, `routero_guardar_marca` |
| Short name (sidebar)                          | `marca.nombreCorto`                               | text; no control characters                                              | `empresas.marca.nombreCorto`                           | `routero_guardar_marca`                          |
| Slogan                                        | `marca.eslogan`                                   | text; no control characters; length limit                                | `empresas.marca.eslogan`                               | `routero_guardar_marca`                          |
| Logo                                          | `marca.logo`                                      | stored reference ("marca invalida: logo")                                | `empresas.marca.logo`                                  | `routero_guardar_marca`                          |
| Brand colors                                  | `marca.colorPrincipal`, `marca.colorAcento`       | #RRGGBB ("Enter the colors as #RRGGBB.", `asis.r`)                       | `empresas.marca.colorPrincipal`, `.colorAcento`        | `routero_guardar_marca`                          |
| Phone                                         | `marca.telefono`                                  | digits and + ( ) - and spaces                                            | `empresas.marca.telefono`                              | `routero_guardar_marca`                          |
| Email                                         | `marca.email`                                     | email format                                                             | `empresas.marca.email`                                 | `routero_guardar_marca`                          |
| Website                                       | `marca.sitioWeb`                                  | must start with http or https                                            | `empresas.marca.sitioWeb`                              | `routero_guardar_marca`                          |
| City, state                                   | `marca.ciudad`, `marca.estado`                    | text; no control characters                                              | `empresas.marca.ciudad`, `.estado`                     | `routero_guardar_marca`                          |
| Logo on receipt                               | `marca.logoEnRecibo`                              | boolean                                                                  | `empresas.marca.logoEnRecibo`                          | `routero_guardar_marca`                          |
| Receipt texts (footer, legal line, soda line) | `empresa.pie1`, `pie2`, `avisoLegal`, `lineaSoda` | free text                                                                | `not sent` (memory only)                               | none                                             |

### 10.2 Personalize (`personalizar`) and Custom fields (`campos`)

**Features**: vocabulary (what the company calls each thing), modules (Inventory, Deliveries, Payments, Taxes, Minimum order, Special prices, Quotes, Printing, Photos, Zones, Trucks, Reports, Import), views (POS columns, Home card order, route view), receipt contents, appearance, custom fields (LOCAL 44–45).

| Attribute (as shown)                            | Field in code                                                                           | Required / validation                                                           | Where it lives in Supabase                        | Saved through (RPC)               |
| ----------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------- |
| Vocabulary, modules, views, receipt, appearance | `config.personalizacion` (`v`, `vocabulario`, `modulos`, `vistas`, `recibo`, `aspecto`) | JSON ≤20,000 characters                                                         | `empresas.personalizacion` (one versioned object) | `routero_guardar_personalizacion` |
| Custom field definitions                        | `personalizacion.campos.clientes`, `.productos`                                         | ids `f` + 3–15 letters/digits; label, type text/number/yes-no, required, active | `empresas.personalizacion.campos`                 | `routero_guardar_personalizacion` |
| Custom field values                             | `campos` per record                                                                     | as customers/products                                                           | `clientes.datos.campos`, `productos.datos.campos` | `routero_aplicar`                 |
| Module on/off (e.g., `bloquearSinExistencias`)  | `modulos.<name>`                                                                        | the plan must include the module                                                | `empresas.personalizacion.modulos`                | `routero_guardar_personalizacion` |

### 10.3 Printer, Numbering, Taxes, Price (sales and receipts)

| Attribute (as shown)                                       | Field in code                                                                        | Required / validation                              | Where it lives in Supabase                                                      | Saved through (RPC)                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Printer, paper, copies, cut, dots, columns, signature line | `impresion.metodo`, `papel`, `copias`, `corte`, `puntos`, `columnas`, `mostrarFirma` | columns 20–100; dots 120–832 (`cfg.1a`, `cfg.1b`)  | `not sent` (memory); printer choice is a per-person preference (`preferencias`) | none; preferences via `routero_guardar_preferencia`            |
| Next ticket (numbering)                                    | `numeracion.proximoTicket`                                                           | integer 1 to 9,999,999; above last used ("cfg.1m") | `routero_private.contadores` (server counter); settings edit not sent           | `routero_venta_confirmar` assigns numbers; settings edit: none |
| Next receipt                                               | `numeracion.proximoRecibo`                                                           | 1 to 99,999; above last used ("cfg.1r")            | `routero_private.contadores` (server counter); settings edit not sent           | server (`routero_abono_registrar`)                             |
| Invoice format                                             | derived `INV-year-ticket`                                                            | none                                               | derived                                                                         | n/a                                                            |
| Sales tax (%)                                              | `impuestos.ivaPct`, `ivaActivo`                                                      | valid number ("cfg.22")                            | `not sent`                                                                      | none                                                           |
| Soda tax (cents per ounce)                                 | `impuestos.sodaCentavosOz`, `sodaActivo`                                             | valid number ("cfg.23")                            | `not sent`                                                                      | none                                                           |
| Margin per case                                            | `margenPorCaja`                                                                      | valid number ("cfg.3r")                            | `not sent`                                                                      | none                                                           |
| Minimum order (cases)                                      | `pedidoMinimoCajas`                                                                  | valid number ("cfg.3s")                            | `not sent`                                                                      | none                                                           |

### 10.4 Inventory, Sales reps, Zones, Trucks, Bases (operations)

| Attribute (as shown)                         | Field in code                                         | Required / validation                                      | Where it lives in Supabase                                          | Saved through (RPC)                 |
| -------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------- |
| Track inventory (on or off)                  | `modulos.inventario`                                  | plan must include `inventario`                             | `empresas.personalizacion.modulos.inventario`                       | `routero_guardar_personalizacion`   |
| Block sales without stock                    | `modulos.bloquearSinExistencias`                      | plan must include it                                       | `empresas.personalizacion.modulos.bloquearSinExistencias`           | `routero_guardar_personalizacion`   |
| Sales rep names                              | `vendedores` (list)                                   | at least one ("cfg.2g"); no repeats ("cfg.2d")             | `not sent`                                                          | none                                |
| Current sales rep                            | `vendedorActual`                                      | from list                                                  | `not sent`                                                          | none                                |
| Delivery zones                               | `zonas` (list)                                        | no repeats ("cfg.zz.repetida")                             | `not sent`                                                          | none                                |
| Zone delivery days                           | `diasPorZona`                                         | day numbers                                                | `not sent`                                                          | none                                |
| Company delivery days                        | `diasReparto`                                         | at least one ("cfg.2s")                                    | `not sent`                                                          | none                                |
| Time zone                                    | `config.zona_horaria`                                 | must be a known IANA zone ("campo invalido: zona_horaria") | `config.datos.zona_horaria`                                         | `routero_aplicar` (entity `config`) |
| Currency                                     | `config.moneda`                                       | ≤8                                                         | `config.datos.moneda`                                               | `routero_aplicar`                   |
| Driver assignment                            | `config.asignacion_chofer`                            | `ruta_diaria` or `fijo_por_cliente`                        | `config.datos.asignacion_chofer`                                    | `routero_aplicar`                   |
| Max charges (%)                              | `config.cargos_max_pct`                               | 0 to 1000                                                  | `config.datos.cargos_max_pct`                                       | `routero_aplicar`                   |
| Truck, name                                  | `nombre`                                              | 1 to 80                                                    | `camiones.datos.nombre`                                             | `routero_camion_guardar`            |
| Truck, capacity                              | `capacidad`                                           | integer, cases                                             | `camiones.datos.capacidad`                                          | `routero_camion_guardar`            |
| Base name                                    | `nombre`                                              | required; text                                             | `bases.datos.nombre`                                                | `routero_base_guardar`              |
| Base address, notes, types                   | `direccion`, `notas`, `tipos`                         | text                                                       | `bases.datos.direccion`, `.notas`, `.tipos`                         | `routero_base_guardar`              |
| Base coordinates                             | `lat`, `lng`                                          | lat −90 to 90; lng −180 to 180 ("bases.errRango")          | `bases.datos.lat`, `.lng`                                           | `routero_base_guardar`              |
| Base active; default for departure / parking | `activo`, `defecto_salida`, `defecto_estacionamiento` | booleans                                                   | `bases.datos.activo`, `.defecto_salida`, `.defecto_estacionamiento` | `routero_base_guardar`              |

### 10.5 Team (`equipo`)

**Features**: invite by email (code shown once, expires in 7 days), roles, pending invitations, deactivate a member, change a member's role, create and edit profiles (R2 10–13; `equipo:gestionar`, `perfiles:editar`).

| Attribute (as shown)    | Field in code                             | Required / validation                                        | Where it lives in Supabase                                                                               | Saved through (RPC)       |
| ----------------------- | ----------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ------------------------- |
| Person's email (invite) | `correo`                                  | valid email ("Enter a valid email.", `login.2o`)             | `routero_private.invitaciones.correo`                                                                    | `routero_invitar_perfil`  |
| Role                    | `rol` (Dueño, Despacho, Vendedor, Chofer) | a profile of that template must exist                        | `routero_private.invitaciones.rol`, `.perfil_id`                                                         | `routero_invitar_perfil`  |
| Invitation code         | (shown once)                              | 7-day expiry                                                 | `routero_private.invitaciones.token_hash` (SHA-256 of the code; the code itself is not stored), `.vence` | `routero_invitar_perfil`  |
| Member active           | `activa`                                  | boolean; last manager cannot be removed (`login.d`)          | `membresias.activa`                                                                                      | `routero_cambiar_miembro` |
| Member profile          | `perfil_id`                               | required ("perfil invalido")                                 | `membresias.perfil_id`, `membresias.rol`                                                                 | `routero_asignar_perfil`  |
| Profile name            | `nombre`                                  | 1 to 40 characters                                           | `perfiles.nombre`                                                                                        | `routero_perfil_guardar`  |
| Profile color           | `color`                                   | #RRGGBB                                                      | `perfiles.color`                                                                                         | `routero_perfil_guardar`  |
| Profile permissions     | `permisos`                                | from the catalog; subset of the editor's own ("sin permiso") | `perfiles.permisos` (text array)                                                                         | `routero_perfil_guardar`  |
| Sales scope             | `alcance_ventas`                          | todas, propias, propias_dia                                  | `perfiles.alcance_ventas`                                                                                | `routero_perfil_guardar`  |
| Start screen            | `pantalla_inicial`                        | 1 to 40 characters                                           | `perfiles.pantalla_inicial`                                                                              | `routero_perfil_guardar`  |
| Template                | `plantilla`                               | dueno, despacho, vendedor, chofer, or none                   | `perfiles.plantilla`                                                                                     | `routero_perfil_guardar`  |
| Profile revision        | (server)                                  | per-company counter                                          | `perfiles.revision`                                                                                      | server                    |

Permissions in the catalog: `ver:*` for each screen, `clientes:editar`, `catalogo:editar`, `costos:ver`, `venta:crear`, `venta:cambiar_precio`, `venta:anular`, `cobro:registrar`, `ruta:editar`, `ruta:ver_propias`, `inventario:registrar`, `camiones:editar`, `config:*` for each settings section, `equipo:gestionar`, `perfiles:editar` (`06-permisos.js` CATALOGO).

### 10.6 Backup, Demo, Language, Accessibility, Web, About

| Feature                         | Attributes and rules                                                                                     | Storage                                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Backup (`respaldo`)             | Download a full backup as a JSON file; restore from a file; export to CSV (LOCAL 57; `cfg.42`, `cfg.44`) | local file the person saves; `not sent`                                                                   |
| Demo data (`demo`)              | Test products, customers and sales, marked `demo: true`, tickets from 90001 (LOCAL 58)                   | memory only; demo lines and products are never sent (`!p.demo` in `01-almacen.js`)                        |
| Language (`idioma`)             | English or Español (LOCAL 60)                                                                            | per person: `routero_guardar_preferencia` when signed in; sessionStorage otherwise (`02-preferencias.js`) |
| Accessibility (`accesibilidad`) | Text size, contrast, and related toggles (LOCAL 46)                                                      | per device; the Routero storage was not traced (`18-accesibilidad.js`)                                    |
| Web (`web`)                     | Links to plans, FAQ, contact, legal documents (LOCAL 61)                                                 | none                                                                                                      |
| About (`acerca`)                | Version (for example 1.4.0-perfiles), where data is stored, record counts (LOCAL 62)                     | none                                                                                                      |

### 10.7 Delete (`borrar`)

| Attribute (as shown)        | Field in code    | Required / validation                                                          | Where it lives in Supabase           | Saved through (RPC)                                 |
| --------------------------- | ---------------- | ------------------------------------------------------------------------------ | ------------------------------------ | --------------------------------------------------- |
| Delete everything (local)   | confirm word     | "DELETE" must be typed ("cfg.4p")                                              | none (memory)                        | none; refused on a linked Routero device ("cfg.4q") |
| Account or company deletion | deletion request | the server's `routero_borrado_*` routines carry it out (not traced end to end) | `routero_private.borrados` (private) | `routero_solicitar_borrado`                         |

---

## 11. Login, Team and Plan

### 11.1 Login and account

**Features**: sign in; create account (company name, display name, email, password, Terms and Privacy checkboxes); join with an invitation code; forgot password; choose company; sign out (R1 1–5; R3 2–3; R2 14).

| Attribute (as shown)       | Field in code         | Required / validation                                    | Where it lives in Supabase                                                                                                       | Saved through (RPC)             |
| -------------------------- | --------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Email                      | `correo`              | valid email (`login.2o`)                                 | `auth.users.email` (Supabase Auth)                                                                                               | Supabase Auth                   |
| Password                   | `clave`               | at least 8 characters (`login.5`)                        | Supabase Auth (not in app tables)                                                                                                | Supabase Auth                   |
| Display name (optional)    | `nombre`              | ≤80                                                      | not traced (membership name from `routero_mis_membresias`)                                                                       | `routero_mis_membresias` (read) |
| Terms and Privacy          | `acepto`, `reconocio` | both checked separately (`leg.d`)                        | `public.legal_aceptaciones` (`acepto_terminos`, `reconocio_privacidad`, `documentos`, `correo_confirmado`, `origen`, `contexto`) | `routero_legal_aceptar`         |
| Company name (new company) | `empresa`             | ≤120; required ("Enter your company name.", `asis.q`)    | `empresas.nombre`                                                                                                                | `routero_crear_empresa`         |
| Invitation code            | `codigo`              | ≤30; required ("Enter the invitation code.", `login.1n`) | `routero_private.invitaciones.token_hash`                                                                                        | `routero_aceptar_invitacion`    |

### 11.2 Plan (`plan`) and read-only state

**Features**: current plan, status, trial days left, trial end, read-only flag (R1 5; `18-suscripciones.js`).

| Attribute (as shown)  | Field in code                                             | Required / validation                                          | Where it lives in Supabase                                                        | Saved through (RPC)                             |
| --------------------- | --------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------- |
| Plan                  | `plan_id` (Essential, Distribution, Business)             | known plan                                                     | `routero_private.suscripciones.plan_id`; plan modules in `routero_private.planes` | `routero_acceso_plan`, `routero_mi_plan` (read) |
| Status                | `estado` (prueba, activa, vencida, suspendida, cancelada) | one of these                                                   | `routero_private.suscripciones.estado`                                            | server                                          |
| Trial start and end   | `inicio`, `fin_prueba`                                    | new companies get 7 days                                       | `routero_private.suscripciones.inicio`, `.fin_prueba`                             | server                                          |
| Trial denied          | `prueba_negada` (cuenta, ip)                              | shown as "This account has already used its free trial…"       | `routero_private.suscripciones.prueba_negada`                                     | server                                          |
| Read-only             | `solo_lectura` (computed)                                 | suspended or cancelled, or expired after the plan's grace days | computed by `routero_private.comprobar_suscripcion`                               | `routero_acceso_plan` (read)                    |
| Payment provider data | `stripe_*`                                                | server only                                                    | `routero_private.suscripciones.stripe_*`                                          | server                                          |
| Plan modules          | `modulos`                                                 | Essential lacks deliveries, zones and trucks                   | `routero_private.planes.modulos` (seed)                                           | server                                          |

### 11.3 Team profiles and roles (read-only summary)

Four templates are seeded for each company: Owner (every permission except `ruta:ver_propias`, all sales), Dispatch (wider than Sales, with routes and settings), Sales (point of sale, customers, payments, own sales today), Driver (own routes and collection, own sales today) (`06-permisos.js` PLANTILLAS; the lists there are the exact permissions). The team table is in section 10.5.

---

## 12. Data flow

**Write path**

1. The person acts on a screen. `LP.datos` (`01-almacen.js`) changes the in-memory copy and calls `cambiar()`.
2. For Routero companies, `cambiar()` calls `LP.syncEntidad.sincronizar()` (`04-sync-entidad.js`).
3. The sync layer creates an operation in the in-memory queue (`cola().ops`): `op_id` (UUID), `empresa_id`, `usuario_id`, `accion`, `entidad`, `id`, `version_base`, `cambios`, `depende_de`, `estado`.
4. `enviar()` sends queued operations in creation order. An operation waits for its dependencies. Each action maps to one RPC through `ACCIONES`: `aplicar` (customers, products, config, stops), `venta.confirmar`, `abono.registrar`, `venta.anular`, `ruta.guardar`, `variante.guardar`, `base.guardar`, `camion.guardar`, `inventario.registrar`.
5. The server answers `aplicada`, `conflicto`, or a rejection. On `aplicada`, the result (ticket, receipt, version) is written back to memory and the operation is removed. On `conflicto`, the operation stays in the queue with an indicator, for review. On a definitive rejection, the sync layer reverts the local change or rereads the row.
6. Retries reuse the same `op_id`.
7. The server writes the row only if `version = p_version` (the version the device last saw). It then increments `version` and sets `revision` from the company's counter. A mismatch returns `conflicto` or `conflicto_o_inaccesible` (`SQL fn` aplicar, `routero_private.siguiente_revision`).

**Read path**

1. On opening a company, the first load calls `routero_sync_compacto` for recent sales (last 90 days), every open balance and one stock total per pack. Older history loads on request (`04-sync-entidad.js` `cargarHistorial`).
2. Then `routero_cambios_desde(p_empresa, p_revision, p_limite)` pages through changes since the stored cursor, 200 rows per page (`PAGINA`).
3. Each returned row is applied to memory by the `FILAS` mapping. If a local operation is still pending on the same entity, the server row is kept aside (`guardarAparte`) so the local edit is not overwritten.
4. A cursor the server rejects (`cursor_invalido`) forces a full reread that keeps the queue.

**Realtime**

- The device subscribes to Postgres changes on `public.routero_senal` filtered by `empresa_id` (channel `routero-<empresa>`). `routero_senal` carries only the company's revision number; the data stays behind the RPC (`SQL fn` header comment; `04-sync-entidad.js` line 2683).
- Any change on that row triggers a read (`routero_cambios_desde`) on every other signed-in device.
- Reads also run on: opening, each write, reconnect, the tab coming back to the front, and the sync indicator (`04-sync-entidad.js` header). No timers poll the server.

**What is not stored on the device**

- No IndexedDB and no localStorage for company data (`01-almacen.js` header; `02-preferencias.js`; R2 14 shows both empty after sign-out).
- sessionStorage holds the Auth session for the tab (`15-login.js` storage `window.sessionStorage`), and a person's preferences only when there is no session (`02-preferencias.js`). Both die with the tab.
- Files exist only when the person downloads a backup or report.

**version and revision**

- `version` is per row. It starts at 1 (create uses `version 0` in the queue), increases by 1 on each accepted update, and is the optimistic-concurrency check. The device sends the version it last saw.
- `revision` is per row and per company. The company's counter lives in `routero_senal.revision`. Each change takes the next value, which is the cursor for `routero_cambios_desde`. The device keeps the cursor per company and per person in memory only.

## Deleting products and packs (2026-12-05)

- `routero_producto_borrar(p_empresa, p_op, p_producto)` and `routero_variante_borrar(p_empresa, p_op, p_variante)` delete the row(s)
  permanently, with their `movimientos` and `routero_private.costos`, and leave one tombstone per row in `routero_private.bajas`
  (entities `productos` / `variantes`), which `routero_cambios_desde` sends as `baja: true`. Permission `catalogo:editar`; idempotent by op id;
  a row already gone answers `aplicada` with `borrado: false`.
- A pack referenced by any `lineas_venta` (ever sold) is refused with `tiene ventas` (22023): the app deactivates it instead.
- The client sends `producto.borrar` from the Catalog's **Delete product** button (confirmation first; a product with sales only offers
  Deactivate) and `variante.borrar` when a saved pack is taken out of a product and saved (a sold pack becomes `variante.guardar {activo:false}`).
- `desde` ("From" price) and `sugerido` (suggested packs) were removed from the variant contract and from stored rows (migration
  `20261205000100_routero_catalogo_borrar`).
