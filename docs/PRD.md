# PRD — Qué es Routero

Documento de producto. Describe el Routero que existe hoy en `test`, sacado del código. Las preguntas que el código no respondía
se decidieron el 18 dic 2026 (sección 9). Para cómo está armado: [`ARQUITECTURA.md`](ARQUITECTURA.md); para el uso paso a paso:
[`USER_MANUAL.md`](USER_MANUAL.md).

## 1. En una frase

Routero es una app de ventas, cobros y reparto para **distribuidoras mayoristas pequeñas**: el vendedor toma el pedido e imprime el
recibo, el despacho arma las rutas de los camiones y el chofer entrega, cobra y hace firmar; el dueño ve todo y cobra a fin de mes.
Se vende por suscripción mensual o anual en `routerodispatch.com`.

## 2. Para quién

| Quién                        | Qué hace en Routero                                               | Evidencia                                                  |
| ---------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------- |
| Dueño de la distribuidora    | Configura la empresa, invita al equipo, ve reportes, paga el plan | plantilla de perfil `dueno` (`perfiles_plantilla_check`)   |
| Despacho                     | Arma rutas y camiones, inventario, cobros de cualquier venta      | plantilla `despacho`, `app/public/js/26-entregas.js`       |
| Vendedor                     | Punto de venta, clientes, cotizaciones; ve sus propias ventas     | plantilla `vendedor`, alcance `propias_dia` / `propias`    |
| Chofer                       | Ve solo sus rutas, entrega, cobra y hace firmar                   | permiso `ruta:ver_propias`, `app/public/js/RUTA_CHOFER.md` |
| Operador de Routero (Matías) | Panel interno: empresas, planes, pagos manuales, conceder pruebas | `routero_private.operadores`, `LP.pantallas.operador`      |

Mercado de partida: distribuidoras de bebidas, abarrotes, desechables y panadería en EE. UU. (plantillas en
`app/datos/plantillas/*.json`; moneda USD en `routero_private.planes`). El piloto fue una distribuidora de Philadelphia.
**Decidido:** primero EE. UU.; inglés es el idioma por defecto (como ya arranca la app, `e2e_idioma.mts`) y el español es un idioma
completo, no una traducción a medias: todo texto nuevo sale en los dos.

## 3. Qué problema resuelve

Reemplaza el POS genérico de tablet más el papel: pedidos, recibos térmicos, rutas, cobros parciales y saldos de clientes en un solo
sistema compartido por todo el equipo, con permisos por persona. **Decidido:** el problema número uno es **saber quién debe
cuánto y cobrarlo**: pedido → recibo → cobro → saldo. Es lo que tienen todos los planes (Essential no trae entregas); rutas y
reparto son el segundo escalón (Distribution). Ante dos trabajos parecidos, gana el que mejora ese ciclo.

## 4. Flujos principales (de principio a fin)

1. **Alta.** Web de venta → "Start free trial" → `app.routerodispatch.com/?crear=1` → crear cuenta con correo y contraseña
   (`15-login.js`, `15-clave.js`) → confirmar el correo por enlace → aceptar términos y privacidad (dos casillas,
   `09-legal.js`) → crear la empresa → asistente de primera vez: tipo de negocio, marca, módulos, productos (`14-asistente.js`).
   Prueba gratis de 7 días del plan Distribution sin tarjeta (`20261127000200_routero_prueba_7_dias.sql`), una por cuenta y con
   límite por red (`20261205000300_routero_prueba_opcion_c.sql`).
2. **Equipo.** El dueño invita por correo con un perfil; la invitación se acepta con el correo confirmado
   (`20261205000800_routero_invitacion_por_correo.sql`). Perfiles editables con permisos del catálogo (`06-permisos.js`).
3. **Venta.** Punto de venta (`21-pos.js`): cliente → presentaciones → cantidades → precio (lista, especial por cliente o cambiado
   con permiso) → confirmar → número de ticket del servidor → recibo térmico (`recibo.js`, Star PassPRNT o impresora del sistema).
   Cotizaciones, edición y anulación con motivo (`22-ventas.js`).
4. **Reparto.** Despacho arma la ruta del día por camión y chofer, con paradas ordenadas (`26-entregas.js`); el chofer ve su ruta,
   marca entregada o incidencia, toma foto y firma (`11-comunes.js` `firma()`).
5. **Cobro.** Pagos parciales o totales por venta, con recibo propio y anulación (`27-pagos.js`); saldo por cliente
   (`23-clientes.js`).
6. **Control.** Inicio con indicadores (`20-inicio.js`), reportes (`30-reportes.js`), inventario con entradas, ajustes y devoluciones
   (`25-inventario.js`), importar CSV (`29-importar.js`).
7. **Pago del plan.** Configuración → Plan: comparar planes y pagar con Stripe Checkout; portal de facturación de Stripe
   (`18-suscripciones.js`, `19-facturacion.js`, Edge Functions `crear-checkout`, `portal-facturacion`, `stripe-webhook`). Si el
   plan vence, la empresa queda **en solo lectura** tras los días de gracia; nunca se borran datos por falta de pago
   (`app/public/js/SUSCRIPCIONES.md`).
8. **Baja.** Eliminar cuenta o empresa con frase escrita, también desde una página pública (`17-cuenta.js`,
   `app/public/js/ELIMINAR_CUENTA.md`).

## 5. Qué existe hoy

**Funciona (con pruebas en CI):** todo lo del punto 4, multiempresa con Supabase, perfiles y permisos, marca y vocabulario por
empresa (`05-marca.js`, `05-personalizar.js`, `28-personalizar.js`), campos personalizados (`28-campos.js`), bases de despacho
(`27-bases.js`), fotos privadas en Storage (`08-fotos-storage.js`), inglés y español (`03-i18n.js`), ajustes de accesibilidad por
persona (`18-accesibilidad.js`), web de venta bilingüe de 40 páginas sin JavaScript (`venta/`).

**Construido pero apagado:** el cobro con Stripe. La app lo muestra solo como vista previa mientras el servidor responda
`pagos_habilitados=false` (`routero_private.pagos`, `19-facturacion.js` línea 1); la web tiene `pagosHabilitados: false`
(`venta/config.json`).

**A medias:**

- App nativa iOS/Android (Capacitor + Codemagic, `app/app-nativa/`): se arma, no está publicada en tiendas. En la app nativa no se
  muestran precios ni compras.
- Trabajo sin internet: la web es **solo en línea** (todo se guarda en el servidor al momento, `01-almacen.js`). El uso sin conexión
  está pensado para las apps nativas y no existe todavía.
- CAPTCHA (Turnstile): el código está, pero apagado hasta poner la clave y activarlo en Supabase Auth (ver [`SECURITY.md`](SECURITY.md)).

**Resto en el código:** "Borrar todo" (`config:borrar`, `28-config.js`) solo funciona sin inicio de sesión: con una empresa de
Routero `LP.datos.borrarTodo()` se niega y la app muestra un error. **Decidido:** se retira (botón, permiso en cliente y servidor,
textos y pruebas, regla 10); el camino real es "Eliminar empresa". El **respaldo** sí se queda: exportar la empresa a .json y CSV
es una función válida en una app en línea. Pendiente de código, no hecho todavía.

## 6. Planes (fuente: `venta/datos/planes.json`, generado de las migraciones)

| Plan         | Personas | Mensual | Anual   | Módulos extra                                   |
| ------------ | -------- | ------- | ------- | ----------------------------------------------- |
| Essential    | 3        | US$49   | US$490  | —                                               |
| Distribution | 7        | US$99   | US$990  | entregas, zonas, camiones                       |
| Business     | 15       | US$179  | US$1790 | lo mismo que Distribution + soporte prioritario |

Persona extra US$15/mes; instalación asistida US$99 una vez; planes "fundador" ocultos que asigna el operador; oferta de bienvenida
US$69/mes los primeros 2 meses de Distribution (`20261203000800_routero_oferta_69_al_mes.sql`).

## 7. Fuera de alcance

Lo que el código deja fuera a propósito:

- Facturación fiscal o contabilidad: el impuesto es un porcentaje configurable sobre la venta (`config:impuestos`), no hay
  integración contable.
- Tienda en línea o pedidos de los propios clientes de la distribuidora: solo usa el equipo de la empresa.
- Chatbot o IA dentro de la app: no existe.
- Google Sheets / Google Drive: se retiró (`20261205000600_routero_sin_pedidos_hoja.sql`). Los textos legales vigentes (2026-12-03)
  todavía lo nombran; la versión corregida espera la revisión legal y su activación en Supabase.
- Optimización automática de rutas o mapas: el orden de paradas lo pone una persona.
- Compras dentro de las apps nativas.

Nada de esta lista entra a mediano plazo sin que Matías lo pida.

## 7.1 Innegociables (decidido el 18 dic 2026)

1. Una empresa nunca ve ni toca datos de otra.
2. Cada persona ve solo lo que su perfil y su alcance permiten; un chofer, solo sus rutas.
3. El dinero es exacto (centavos enteros) y lo decide el servidor, nunca el navegador.
4. Una venta o un cobro confirmados nunca se pierden ni se aplican dos veces.
5. El recibo dice exactamente lo que quedó guardado.
6. Nunca se borran datos por falta de pago: la empresa queda en solo lectura.
7. Ningún dato real de una empresa en el repositorio público.

Cada uno tiene su fila en [`PRUEBAS.md`](PRUEBAS.md) §10.

## 8. Hoy y lo que viene

- **Hoy:** web en línea para multiempresa. `test` y `prod` todavía apuntan a `routero-pruebas`; el proyecto de producción
  (`routero-produccion`) existe desde el 19 dic 2026 con el esquema cargado y espera el corte (`SECURITY.md` §6).
- **Debería:** proyecto de Supabase separado para producción antes de tener clientes que pagan; cobro encendido cuando existan los
  precios de Stripe y los textos legales definitivos (`venta/COBROS.md`).
- **Orden decidido:** 1) proyecto de Supabase de producción aparte, 2) encender los pagos, 3) apps nativas. Las fechas las pone
  Matías; crear el proyecto y cambiar a dónde apunta `prod` necesitan su OK explícito (regla 6).

## 9. Decisiones del 18 dic 2026

Decidido el 18 dic 2026 (Matías delegó la decisión: "tus decisiones, adelante"). Se registran aquí para no volver a preguntarlas: mercado e idioma (§2), problema número uno (§3), "Borrar todo" y
respaldo (§5), innegociables (§7.1) y orden de lo que viene (§8).
