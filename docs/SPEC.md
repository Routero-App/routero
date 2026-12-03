# SPEC — "La Popular · Ventas" (app funcional, maqueta usable hoy)

> Nota, 1 dic 2026: **documento histórico.** Esta es la especificación original del piloto y se conserva como se escribió. Describe una app "sin dependencias ni paso de compilación" y usa rutas de antes de reorganizar el repositorio (`index.html`, `js/`, `pruebas/`, `build.js`, `herramientas/`, `datos/`, `ref/` y `LEEME.md` en la raíz). El mapa de hoy:
>
> - `app/`: la app. El esqueleto de la página lo renderiza Next.js (`app/src/`) y el runtime es JavaScript clásico servido tal cual (`app/public/js/`, `css/`, `iconos/`, `sw.js`). El build es `app/build.js` y las pruebas están en `app/pruebas/`; los comandos `node build.js` y `node pruebas/…` se corren desde `app/`.
> - `venta/`: la web de venta.
> - `supabase/`: el esquema, las Edge Functions y las pruebas SQL.
> - `privado/la-popular/`: la semilla real y los datos de La Popular. La semilla del código (`app/public/js/00-datos-semilla.js`) es neutra y `ref/` ya no existe.
> - `docs/`: los documentos de todo el proyecto.
>
> Las reglas duras de la sección 0 siguen valiendo para el **runtime** (scripts clásicos, sin módulos ES, sin CDN, un solo global `LP`). El proyecto, en cambio, sí usa Next.js y npm para el esqueleto, el build y las pruebas. La arquitectura actual está en [`ARQUITECTURA.md`](ARQUITECTURA.md).

Cliente: **Distribuidora La Popular** (mayorista de bebidas, snacks, dulces, medicinas, grocery, limpieza y desechables; Philadelphia, PA). Hoy toman pedidos e imprimen tickets en la app de iPad **Ring It Up** (abandonada desde 2017, ya falla). Esta app la reemplaza. La va a probar **el jefe (el dueño): señor mayor, poco técnico** → todo grande, claro, en español, con el mínimo de toques. Quien la mantiene es Matías (tecnólogo en software): el código tiene que ser fácil de leer y editar.

## 0. Reglas duras

- **Web app sin dependencias ni paso de compilación obligatorio**: HTML + CSS + JavaScript puro (ES2019, scripts clásicos `<script src>`, NO módulos ES, NO frameworks, NO CDN, NO fuentes remotas). Debe abrir con doble clic (`file://`) y en Safari de iPad.
- Estructura:
  ```
  /home/claude/lapopular-app/
    index.html            (shell; carga css/ y js/)
    css/app.css
    js/00-datos-semilla.js   (catálogo real + clientes semilla + config por defecto)
    js/01-almacen.js         (capa de datos)
    js/02-util.js
    js/recibo.js             (formato de recibos + impresión)  ← LO ESCRIBE OTRO AGENTE EN PARALELO (ver §6)
    js/10-app.js … (pantallas; dividir como convenga: clientes, productos, venta, pagos, entregas, inventario, config)
    sw.js, manifest.webmanifest, icono(s) (PWA: instalable en pantalla de inicio y usable sin internet)
    build.js              (node build.js → dist/index.html: UN solo archivo con todo en línea, sin SW)
    pruebas/              (pruebas automáticas)
    LEEME.md              (cómo está armado, cómo editar, cómo publicar)
  ```
- Comentarios y nombres en **español**, claros. Interfaz 100 % en español (nombres de productos en inglés tal cual).
- Objeto global único `LP` (p. ej. `LP.datos`, `LP.util`, `LP.recibo`, `LP.ui`).
- Nada de `alert/confirm/prompt` nativos: modales propios. Toda acción destructiva pide confirmación.
- Moneda USD `$1,234.56`; fechas formato EE.UU. `MM/DD/YYYY` y hora 12 h; cifras con `font-variant-numeric: tabular-nums`. Dinero calculado en centavos enteros (sin errores de coma flotante).
- Objetivo táctil ≥ 44×44 px. Pantalla principal: iPad horizontal **1194×834** y 1024×768; debe ser usable también en iPad vertical (834×1194) y teléfono (390×844: la barra lateral pasa a barra inferior / menú).
- Sin errores en consola. Sin `innerHTML` con datos sin escapar (usar función `esc()`).

## 1. Diseño (seguir el boceto de Figma — capturas en `ref/pos.png`, `ref/clientes.png`, `ref/recibo.png`; MIRARLAS)

Tokens: sidebar `#12263F` (240 px, ítem activo naranja), acento `#F0761E`, fondo `#F7F9FB`, superficie `#FFFFFF`, éxito `#16A34A`, aviso `#D97706`, peligro `#DC2626`, info `#2563EB`, borde `#E5E9EF`, texto `#111417` / `#5B6570` / `#9AA4B0`. Fuente del sistema (`-apple-system, "SF Pro Text", Inter, Segoe UI, Roboto, sans-serif`), escala 11/12/13/15/17/20/24/32/38. Radios 6/10/14/999. Espaciado múltiplos de 4. Tarjetas blancas con borde fino, sin degradados ni decoración. El **total y el saldo** son lo primero que se ve. Estado nunca solo con color (texto/ícono también). Contraste AA. Íconos: SVG en línea simples o texto; no emojis como íconos principales.
Barra lateral: `LA POPULAR / DISTRIBUIDOR MAYORISTA`, navegación: **Inicio · Punto de Venta · Ventas · Clientes · Catálogo · Inventario · Entregas · Pagos y Cobros · Configuración**; abajo el vendedor actual (tocar para cambiar). Encabezado de cada pantalla: título + subtítulo + chip de estado "Datos guardados en este dispositivo" / "Sin conexión".

## 2. Datos del negocio (reales)

- Empresa: `La Popular Distribuidora` · Tel `215 555 0142` · `ventas@example.com`. Sin dirección física en recibos.
- Vendedores: Danny, Matias, Carlos R., Equipo Norte (editable).
- Zonas: Norte, Noreste, West, Upper Darby, Sur, New Jersey (editable).
- Camiones: Camión 1 (capacidad 450 cajas), Camión 2 (650 cajas) (editable).
- Días de reparto por zona (editable, tabla de casillas): Lunes todo menos NJ · Martes Norte, Noreste, New Jersey · Miércoles West, Sur, Upper Darby, Norte · Jueves Noreste, West, Norte · Viernes todo menos NJ. No se reparte sábado ni domingo. Pedidos se toman el día hábil anterior a la entrega → la fecha de entrega por defecto de una venta es **el próximo día hábil** (vie/sáb/dom → lunes); si la zona del cliente no sale ese día, mostrar aviso (no bloquear).
- Pedido mínimo: 30 cajas (aviso suave, no bloquea; configurable).
- Regla de precio: precio de venta sugerido = costo del proveedor (Sun Wholesale) + **$1.89 por caja** (configurable). En la ficha de variante: campo costo y botón "Usar precio sugerido".
- Formas de pago: Efectivo · Cheque · Zelle · Tarjeta. "Crédito" = se deja saldo pendiente. Cliente con forma de pago `Solo efectivo` → aviso rojo al cobrar/vender a crédito.
- Impuestos: `IVA (8%)` existe pero **apagado por defecto ($0.00)**. `Soda Tax (1.5¢/oz)` de Philadelphia: **apagado por defecto** (La Popular no lo cobra: el recibo dice que el cliente lo paga a la ciudad); la línea aparece en $0.00. Si se enciende en Configuración: por línea = onzas × unidades por caja × cajas × 1.5¢, solo productos marcados "aplica Soda Tax".
- Numeración: ticket de 5 dígitos correlativo, **próximo = 25370** (editable en Configuración; nunca repetir ni saltar; el número se asigna al GUARDAR la venta). Invoice `INV-<año>-<ticket>`. Recibo de pago `REC-<5 dígitos>` desde 01001. Clientes `CL-1000`…
- Catálogo real: `datos/productos_fuente.txt` (hoy `privado/la-popular/datos/productos_fuente.txt`; ≈428 filas, precio por caja). Convertirlo a semilla (con un script en `herramientas/` que genere `js/00-datos-semilla.js`; hoy `privado/la-popular/herramientas/generar-semilla.js` genera `privado/la-popular/00-datos-semilla.js`): agrupar por **producto base** con **variantes** (ver modelo). Reglas: (a) dentro de una categoría, filas con el mismo nombre de producto en distintos tamaños/unidades son variantes del mismo producto (ej. Coca-Cola: Latas 12 oz, Botellas 16 oz, 20 oz, 1 L, 2 L, Vidrio); (b) `Fanta <sabor>` en latas 12 oz → producto `Fanta` con sabores (Berry (Azul), Crimson Strawberry, Grape, Orange, Peach, Pineapple, Strawberry); (c) **excluir las filas de latas 12 oz de 35 y 36 unidades** (La Popular no las maneja: las sodas vienen de 24); (d) si el nombre trae el tamaño ("Arizona 20 oz", "Takis 9 oz", "Oreo 30 ct") sepáralo como variante cuando haya varias del mismo producto base; si dudas, déjalo como producto propio con una variante; (e) `oz` numérico deducido del tamaño cuando se pueda (12, 16, 20, 32, 64…; 1 L=33.8, 2 L=67.6, 1.5 L=50.7); (f) "aplica Soda Tax" = true para Sodas, Jugos y tés, Energéticas y deportivas, Maltas, Lácteos y café listos para tomar; false para Aguas y lo demás; (g) nota "Desde" = precio "desde" (mostrar "Desde $X"); (h) existencias iniciales 0, mínimo 0. Ningún precio inventado.
- Clientes semilla (reales, de los tickets): Pizzaria Sol Naciente — 100 Calle Ejemplo (Norte) · Pizzaria Oeste — 200 Avenida Oeste (Norte) · Arabe — 300 Calle Sur (Sur) · Restaurante Norte — 400 Calle Norte (Norte) · Mercado Ejemplo — 500 Calle Oeste (West) · Pedro — 600 Calle Larga (West) · Pizzaria Camino — 700 Camino Viejo (Noreste) · Chicho — 800 Avenida Norte (Noreste). Ciudad Philadelphia, PA. Teléfonos vacíos (no inventar). Además cliente especial **"Público en general"** (id `CL-0000`, no se puede borrar).
- **Sin ventas/pagos de ejemplo en los datos reales.** En Configuración hay un botón "Cargar datos de demostración" (crea ~6 ventas, 3 pagos, existencias y entregas de ejemplo marcadas DEMO) y "Borrar datos de demostración".

## 3. Modelo de datos (JSON; ids con `LP.util.id()`)

```js
config = {
  empresa:{nombre, telefono, email, avisoLegal:"La Popular Distribuidora is an Unregistered Wholesale/ Distributor of The Soda Tax. All Customers are Solely Responsible For The Remittance Of Any And All Taxes Directly To The City Of Phila",
           lineaSoda:".5cents per Once", pie1:"Pay Your Taxes At www.phillybevtax.com", pie2:"¡Gracias por su compra!"},
  impresion:{metodo:"passprnt"|"navegador", papel:"3"|"4", copias:1, corte:"partial",
             puntos:{"3":576,"4":832}, columnas:{"3":42,"4":60}, mostrarFirma:true},
  numeracion:{proximoTicket:25370, proximoRecibo:1001, proximoCliente:1000},
  impuestos:{ivaPct:8, ivaActivo:false, sodaCentavosOz:1.5, sodaActivo:false},
  vendedores:[...], vendedorActual:"Matias", zonas:[...], camiones:[{id,nombre,capacidad}],
  diasPorZona:{ "Norte":[1,2,3,4,5], ... }   // 1=lunes … 5=viernes
  margenPorCaja:1.89, pedidoMinimoCajas:30, tiposCliente:[...], categorias:[...]
}
cliente = { id:"CL-1000", nombre, contacto, cargoContacto, telefono, telefono2, email,
  direccion, ciudad:"Philadelphia", estado:"PA", cp, zona, tipo, estadoCliente:"Activo"|"Nuevo"|"En Pausa"|"Inactivo",
  vendedor, diasFijos:[1..5], frecuencia:"Semanal"|"Dos veces por semana"|"Cada dos semanas"|"Cada tres semanas",
  horaLlamar, formaContacto:"Llamada"|"WhatsApp"|"Mensaje", formaPago:"Cheque o efectivo"|"Solo efectivo"|"Crédito",
  horaRecibir, avisoChofer, notas, preciosEspeciales:{ [varianteId]: centavos }, creado, actualizado }
producto = { id, nombre, categoria, aplicaSodaTax, notas, activo:true,
  variantes:[{ id, sabor:"", tamano:"Latas 12 oz", unidades:24|null, oz:12|null, sku:"", precio:centavos, desde:false,
               costo:centavos|null, existencias:0, minimo:0, activo:true }] }
venta = { id, tipo:"venta"|"cotizacion", ticket:25370|null, invoice:"INV-2026-25370"|null, fecha:ISO,
  clienteId, cliente:{nombre,direccion,ciudad,cp,zona,telefono},   // copia al momento de la venta
  vendedor, lineas:[{ productoId, varianteId, descripcion, cajas:int, precio:centavos, unidades, oz, aplicaSodaTax }],
  otrosCargos:0, descuento:0, subtotal, iva, sodaTax, total,          // centavos, calculados por LP.datos.calcularVenta()
  estado:"abierta"|"anulada", notas, firma:dataURL|null, firmaNombre,
  entrega:{ fecha:"YYYY-MM-DD", camionId, orden:int, estado:"pendiente"|"en_camino"|"entregado"|"no_entregado",
            entregadoEn:ISO|null, recibidoPor, nota } }
pago = { id, recibo:"REC-01001", fecha:ISO, clienteId, cliente:{nombre,direccion}, monto, metodo, referencia, nota, vendedor,
         aplicaciones:[{ ventaId, ticket, monto }], anulado:false }
movimiento = { id, fecha, productoId, varianteId, tipo:"entrada"|"venta"|"ajuste"|"devolucion"|"anulacion", cajas:±int, nota, ref }
```

Derivados (no guardar): pagado de una venta = suma de aplicaciones de pagos no anulados; saldo = total − pagado; estado de pago `Pagado / Parcial / Pendiente`; saldo del cliente = suma de saldos de sus ventas abiertas tipo venta; días de antigüedad del saldo.
**Capa de datos (`LP.datos`)**: carga todo en memoria al iniciar y guarda al cambiar. Motor: **IndexedDB** (una base `lapopular`, almacén clave→valor por colección) con respaldo automático a `localStorage` y, si ambos fallan, memoria + aviso visible. Todo acceso envuelto en try/catch. API síncrona de lectura sobre la caché (`LP.datos.clientes()`, `.cliente(id)`, `.guardarCliente(c)`…) y escritura asíncrona en segundo plano con indicador "Guardando… / Guardado". Versión de esquema + migraciones. `navigator.storage.persist()` si existe.
**Respaldo**: Exportar todo a un archivo `.json` (descarga) e Importar (reemplazar o combinar, con confirmación). Exportar a CSV: clientes, productos (una fila por variante), ventas, pagos. **Importar clientes desde CSV** (el de la hoja "Clientes La Popular": columnas Nombre, Dirección, Teléfono, CP, Zona, Último pedido, Días sin pedir, Día fijo, Estado, Frecuencia, Hora para llamar, Forma de contacto) con pantalla de mapeo de columnas, vista previa, detección de duplicados por nombre+dirección. Importar productos desde CSV (Categoría, Producto, Tamaño, Unidades, Precio, Notas).

## 4. Pantallas y funciones (TODAS deben funcionar de verdad)

1. **Inicio**: tarjetas — Ventas de hoy ($ y # tickets), Cajas vendidas hoy, Por cobrar (cartera total), Entregas de mañana/hoy (pendientes/entregadas, cajas por camión vs capacidad), Productos con stock bajo, Clientes que deben > 7 días. Lista "Últimos tickets". Botón grande **+ Nueva venta**. Aviso si no se ha hecho respaldo en 7 días.
2. **Punto de Venta** (como `ref/pos.png`): selector de cliente (buscador por nombre/dirección/teléfono; "+ Cliente nuevo" sin salir), alternador **Venta | Cotización**; buscador de productos + filtro por categoría; al tocar un producto con varias variantes se abre un selector **tamaño → sabor** con precio y existencias de cada una; teclado numérico grande para cajas (− / campo / +); líneas con cant., precio unitario **editable** (respeta precio especial del cliente y lo marca), subtotal en azul, quitar línea. Panel derecho: Subtotal, Otros cargos, Descuento ($ o %), IVA (8%), Soda Tax (1.5¢/oz), **TOTAL** gigante naranja, saldo, total de cajas (aviso si < mínimo). Fecha de entrega + camión (sugerido). Notas. Método de pago (Efectivo/Cheque/Zelle/Tarjeta/Crédito) + monto recibido (por defecto el total; con efectivo muestra cambio; parcial deja saldo). Botón **COBRAR / GUARDAR**: asigna ticket, descuenta inventario (avisa si queda negativo, no bloquea), crea el pago si lo hay, y pasa a **Vista previa del recibo** con botones Imprimir · Firma · Nueva venta. El borrador en curso sobrevive a recargar la página. Cotización: no numera ticket (usa `COT-…`), no toca inventario ni saldo; se puede "Convertir en venta".
3. **Ventas**: lista de tickets (más nuevos arriba) con búsqueda y filtros (fecha, cliente, zona, vendedor, estado de pago, tipo). Fila: ticket, cliente (dirección), zona, fecha/hora, total en negrita y saldo en rojo o "Pagado" en verde. Detalle: líneas, totales, pagos aplicados, entrega, firma; acciones Reimprimir, Registrar pago, Firma, Editar (si no tiene pagos ni está entregada), **Anular** (confirmación; devuelve inventario; el número no se reutiliza), Duplicar como venta nueva.
4. **Clientes** (como `ref/clientes.png`): lista con búsqueda, filtros (estado, zona, vendedor, con saldo), contador. **+ Nuevo cliente**: formulario por secciones (Identificación · Contacto · Ubicación · Comercial · Entrega · Notas) con TODOS los campos del modelo; obligatorios: nombre y (dirección o teléfono); teléfono se formatea `215-555-0142`; CP 5 dígitos; aviso de posible duplicado. Ficha: datos, botones Llamar (`tel:`), WhatsApp (`https://wa.me/1…`), Mapa (Google Maps con la dirección), **Nueva venta**; saldo y botón Registrar pago; historial de tickets y pagos; **precios especiales** (elegir variante → precio); editar; pasar a Inactivo (no borrar si tiene ventas).
5. **Catálogo**: cuadrícula/lista por categoría con búsqueda. **+ Nuevo producto**: nombre, categoría (lista + "nueva categoría"), aplica Soda Tax, notas, y **variantes**: generador "Tamaños" (chips: escribir y Enter) × "Sabores" (chips) que crea la tabla de combinaciones; por variante: tamaño, sabor, unidades por caja, oz, SKU, precio, costo (+ sugerido), existencias iniciales, mínimo, activo. Editar/duplicar/desactivar producto; agregar o quitar variantes después. Etiqueta "Soda Tax", "Stock bajo", "Agotado".
6. **Inventario (gestión de recursos)**: tabla por variante con existencias, mínimo, valor (costo×cajas), estado. Acciones: **Recibir mercancía** (entrada de varias líneas con nota "Sun Wholesale, carrito #…"), **Ajuste** (conteo físico → fija existencia, guarda diferencia), **Devolución**. Historial de movimientos con filtros. Lista de **faltantes para comprar** (bajo mínimo o negativo) exportable/imprimible. Resumen de recursos: camiones (capacidad vs cajas asignadas por día) y vendedores (ventas del día/semana).
7. **Entregas**: selector de día (por defecto el próximo día de reparto). Por camión: lista ordenada de paradas (ticket, cliente, dirección, zona, cajas, a cobrar = saldo, avisos del chofer/hora para recibir), total de cajas vs capacidad (barra; rojo si se pasa). Acciones: mover de camión, subir/bajar orden, cambiar fecha, estado **Pendiente → En camino → Entregado / No entregado (reponer otro día)**; al marcar Entregado: quién recibió + firma opcional + "Cobrar ahora" (abre registrar pago). Botón Mapa por parada. **Imprimir hoja de ruta** del camión (en la térmica o en hoja carta) y **lista de carga** (suma de cajas por producto/variante del día por camión). Filtro por zona. Ventas sin camión aparecen en "Sin asignar".
8. **Pagos y Cobros**: cartera total arriba; clientes con saldo ordenados por antigüedad con semáforo (verde < 7 días, ámbar 7–30, rojo > 30) + texto. **Registrar pago**: cliente, monto (botones "Saldo completo", "$100", "$500"), método, referencia (nº de cheque / Zelle), nota; se aplica a los tickets más viejos primero (se puede cambiar a mano la distribución); no puede exceder el saldo salvo que se confirme "a favor". Genera **recibo de pago** `REC-…` con vista previa e Imprimir. Historial de pagos con filtros; anular pago (confirmación).
9. **Configuración**: Empresa y textos del recibo · **Impresora** (método, papel 3″/4″, copias, corte, columnas/puntos avanzados, **Imprimir prueba**, guía paso a paso para Star PassPRNT) · Numeración (próximo ticket/recibo, con validación de que no sea menor al último usado) · Impuestos · Vendedores · Zonas y días de reparto · Camiones · Precio (margen por caja) y pedido mínimo · Respaldo (exportar/importar JSON y CSV, fecha del último respaldo) · Datos de demostración · Borrar todo (doble confirmación escribiendo BORRAR) · Acerca de (versión).
10. **Firma**: lienzo táctil a pantalla grande (pointer events), nombre de quien firma, Borrar / Confirmar; se guarda en la venta como PNG pequeño y sale en el recibo.
    General: navegación por hash (`#/ventas/…`) con botón atrás funcional; toasts de confirmación con "Deshacer" donde sea barato (quitar línea); estados vacíos con texto útil; búsqueda tolerante a acentos y mayúsculas.

## 5. Recibo térmico (formato del recibo real — ver `ref/recibo.png`; ser literal)

Monoespaciado, blanco y negro. Ancho en columnas según papel: **3″ = 42 columnas**, **4″ = 60 columnas** (configurable). Orden:

1. Aviso legal (config.empresa.avisoLegal) ajustado a todo el ancho; 2. centrado `config.empresa.lineaSoda`; 3. centrado teléfono; 4. en blanco;
2. Pares etiqueta/valor (valor alineado a la derecha): `Invoice #:` · `Ticket #:` · `Fecha:` (`nov 12, 2026  5:35 p.m.`) · `Vendedor:` · `Zona:`; para entrega: `Entrega:` fecha + camión;
3. `Cliente:` / zona / `Nombre (Dirección)` (+ teléfono si hay);
4. Encabezado de tabla en **video inverso** de ancho completo: `SKU   Cant.  Precio Unit.   Total`;
5. Cada producto en **dos renglones**: renglón 1 = cantidad, precio unitario, total alineados a sus columnas; renglón 2 = descripción completa (`Coca-Cola Latas 12 oz 24 ct`, con sabor si lo hay), partida en varios renglones si no cabe (nunca truncar); línea en blanco entre productos;
6. Regla de guiones; 10. Totales con etiqueta alineada a la derecha y monto en columna derecha: `Subtotal:`, (`Otros cargos:` y `Descuento:` solo si ≠ 0), `IVA (8%):`, `Soda Tax (1.5c/oz):`, **`Total:`** en negrita y doble alto;
7. `Pagos:` (suma), `Saldo:`, `Total de articulos:` (suma de cajas);
8. `Pagos:` desglose (fecha, método, referencia, monto) si hay; con efectivo de más: `Recibido:` y `Cambio:`;
9. Si saldo = 0 → sello `PAGADO` centrado en video inverso. Cotización → encabezado `COTIZACION - NO ES UNA FACTURA`, sin bloque de pagos. Anulada → `*** ANULADO ***`;
10. Firma: imagen de la firma si existe (o espacio), regla, centrado `Firma del cliente`; 15. centrado pie1; 16. centrado pie2; 17. tres renglones en blanco.
    **Recibo de pago**: aviso corto + teléfono; `RECIBO DE PAGO` (doble ancho, centrado); `Recibo #:`, `Fecha:`, `Vendedor:`; cliente; `Monto recibido:` (negrita doble alto), `Metodo:`, `Referencia:`; tabla "Aplicado a" (ticket, monto); `Saldo anterior:`, `Saldo actual:`; línea de firma `Recibido por`; pie2.
    **Hoja de ruta** y **lista de carga**: mismo sistema de líneas.
    Ningún renglón puede pasar del ancho (probar con nombres largos, montos de 6 cifras, 42 y 60 columnas). Sin acentos problemáticos no hace falta: se imprime como imagen, UTF-8 completo permitido.

## 6. Módulo `js/recibo.js` — interfaz FIJA (lo escribe el agente de recibos; el agente de la app solo lo usa)

```js
// Linea = { tipo:"texto", texto, alin:"izq"|"cen"|"der", negrita, dobleAlto, dobleAncho, inverso }
//       | { tipo:"regla", caracter:"-" } | { tipo:"espacio", n } | { tipo:"imagen", src:dataURL, altoPx }
LP.recibo.columnas(config)                      // → nº de columnas del papel activo
LP.recibo.lineasVenta(venta, ctx)               // ctx = { config, pagos:[{fecha,metodo,referencia,monto,recibido?}], pagado, saldo, cols? } → Linea[]
LP.recibo.lineasPago(pago, ctx)                 // ctx = { config, saldoAnterior, saldoActual, cols? } → Linea[]
LP.recibo.lineasRuta(datos, ctx)                // datos = { fecha, camion:{nombre,capacidad}, paradas:[{orden,ticket,cliente,direccion,zona,telefono,cajas,cobrar,aviso}] }
LP.recibo.lineasCarga(datos, ctx)               // datos = { fecha, camion, items:[{descripcion,cajas}], totalCajas }
LP.recibo.lineasPrueba(ctx)                     // página de prueba (regla de columnas 1234567890…, estilos, ancho)
LP.recibo.aTexto(lineas, cols)                  // → string[] de texto plano ya ajustado (para pruebas: ningún renglón > cols)
LP.recibo.html(lineas, opciones)                // opciones = { puntos, cols, paraImprimir:true|false } → documento HTML completo y autónomo (CSS en línea, <meta format-detection telephone=no>, ancho EXACTO = puntos px, fuente monoespaciada con tamaño calculado para que quepan `cols` caracteres)
LP.recibo.vistaPrevia(elemento, lineas, opciones) // pinta la vista previa "papel térmico" dentro de un elemento de la app
LP.recibo.urlPassPRNT(html, { puntos, back, corte }) // → "starpassprnt://v1/print/nopreview?html=…&size=576&cut=partial&popup=enable&back=…" (todo con encodeURIComponent)
LP.recibo.imprimir(lineas, config, { back })    // según config.impresion.metodo: "passprnt" → location.href = url (una vez por copia: ver nota); "navegador" → iframe oculto + print() con @page { size: 80mm|112mm auto; margin:0 }
LP.recibo.resultadoPassPRNT(urlActual)          // lee passprnt_code / passprnt_message del regreso → { ok, codigo, mensaje (en español) } | null
```

Hechos verificados de Star PassPRNT (manual iOS v1.9.0, star-m.jp): esquema `starpassprnt://v1/print/nopreview`; consultas `html` (HTML5, URL-encoded RFC3986; se renderiza a imagen; largo máx ≈ 8000 px → dividir o avisar si el recibo es más largo), `size` en **puntos 120–832, por defecto 576** (3″ = 576, 4″ = 832), `back` **obligatorio** (URL de regreso, codificada), `cut` = partial|full|tearbar|nocut, `popup` = enable|disable, `port`/`settings` opcionales. Al volver agrega `passprnt_code` y `passprnt_message` (0 SUCCESS; 4 conexión; 5/7 impresora fuera de línea: tapa abierta, sin papel; 6 tiempo agotado; 8 puerto; 9 sin datos; 12 memoria; 3 datos demasiado largos…). PassPRNT funciona con impresoras Star por Bluetooth/LAN/USB (SM-T300i 3″, SM-T400i 4″, SM-L200/L300, mC-Print3, TSP100/650/700/800, mPOP). La app PassPRNT es gratis en App Store / Google Play. `back` = URL de la propia app (location sin hash de resultados) + marca para saber qué documento se imprimió; al regresar la app muestra "Impreso ✓" o el error traducido con botón Reintentar. Para N copias: repetir el contenido N veces en el mismo HTML separado por espacio de corte (una sola ida a PassPRNT), cuidando el máximo de 8000 px.
Si la app corre dentro de un iframe (p. ej. vista previa) y la navegación al esquema falla, capturar y ofrecer el método "navegador".

## 7. Pruebas (obligatorias antes de decir "listo")

- `pruebas/` con Node puro (sin instalar nada) para lógica: cálculo de venta en centavos, aplicación de pagos, numeración, inventario, formato de recibo (ningún renglón > cols en 42 y 60; casos largos), URL de PassPRNT, resultado PassPRNT.
- Prueba de extremo a extremo con **Playwright (TypeScript, paquete `playwright` de npm) + /usr/bin/google-chrome** (`chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] })`) sobre `index.html` **y** `dist/index.html`, viewport 1194×834: crear cliente nuevo con dirección y teléfono → crear producto nuevo con 2 tamaños × 3 sabores → recibir mercancía → venta de 3 líneas con pago parcial en efectivo → ver recibo (3″ y 4″) → registrar pago del saldo y ver recibo de pago → asignar a camión, marcar entregado → anular otra venta y comprobar inventario → exportar/importar respaldo → recargar la página y comprobar que TODO persiste → 0 errores de consola. Guardar capturas en `pruebas/capturas/` de cada pantalla (también 390×844 y 834×1194) y MIRARLAS para corregir desbordes, textos cortados y solapes.
- `node build.js` genera `dist/index.html` autónomo (< 1.5 MB) que funciona igual.

## 8. LEEME.md (en español, para Matías)

Qué es, lenguaje (HTML/CSS/JavaScript puro), mapa de archivos, dónde cambiar cada cosa (textos del recibo, colores, campos del cliente, numeración), cómo probar (`node pruebas/…`, script e2e), cómo generar `dist/`, cómo publicarla gratis (GitHub Pages / Cloudflare Pages) y ponerla en la pantalla de inicio del iPad, cómo configurar Star PassPRNT paso a paso, dónde viven los datos (en cada dispositivo; respaldo JSON) y qué falta para sincronizar entre dispositivos (siguiente fase: Supabase/Firebase).
