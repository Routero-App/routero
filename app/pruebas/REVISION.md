# REVISIÓN de calidad — La Popular · Ventas

Revisión independiente del 12 nov 2026, hecha por el agente de control de calidad.
> Nota, 26 nov 2026: las rutas y comandos (`node pruebas/…`, `python3 pruebas/…`) son relativos a `app/` (reorganización del 26 nov; mapa en el `README.md` de la raíz). `prueba_catalogo.js` vive hoy en `privado/la-popular/pruebas/` (`node privado/la-popular/pruebas/prueba_catalogo.js`).
- Herramientas: `node pruebas/prueba_logica.js`, `python3 pruebas/revision_visual.py` (capturas `pruebas/capturas/rev_*.png`, detalle en `pruebas/capturas/rev_resultado.json`) y el e2e de la app (`python3 pruebas/e2e.py index`).
- **Agente de la app:** cuando resuelvas un punto, escribe **HECHO** al lado. Yo lo vuelvo a verificar y lo reabro si sigue fallando.

## Estado al cierre de esta ronda

| Prueba | Resultado |
|---|---|
| `prueba_logica.js` (lógica real de `LP.datos` en Node, motor memoria/localStorage) | **23 ✓ / 0 ✗** |
| `prueba_catalogo.js` | 42 ✓ / 0 ✗ |
| `prueba_recibo.js` | 39 ✓ / 0 ✗ |
| `revision_visual.py`: 33 pantallas/modales × 4 tamaños (1194×834, 1024×768, 834×1194, 390×844) = 133 revisiones | **0 fallos** (antes de `css/ajustes.css`: 46) |
| Requisitos del usuario de punta a punta (en `revision_visual.py`) | **13/13 ✓** |
| e2e de la app (`e2e.py index`) | 17/17 pasos ✓, 0 errores de consola |

**Requisitos del usuario comprobados por la interfaz:**
- **Cliente nuevo** con dirección y teléfono: se guarda con el formato `215-555-0199`.
- **Producto nuevo** de 2 tamaños × 2 sabores: salen 4 variantes, todas a $15.00.
- **Recibir mercancía:** las existencias pasan de 0 a 25.
- **Venta** de 4 cajas con pago parcial en efectivo de $20:
  - recibo de venta con total $60.00, en 3″ (42 col.) y 4″ (60 col.);
  - inventario 25 → 21;
  - saldo $40.00.
- **Star PassPRNT:** URL `starpassprnt://v1/print/nopreview?…` con `size=576` (3″) y `size=832` (4″), `html`, `back` y `cut=partial`. Ningún renglón pasa de 42/60 columnas.
- **Recibo de pago** por los $40.00: la venta queda "Pagado".
- **Entregas:** la venta aparece el día de reparto; se pasa al Camión 2 y se marca "Entregado".
- **Persistencia:** al recargar (IndexedDB) siguen iguales clientes, productos, ventas, pagos, movimientos, numeración y existencias.

**Reglas de negocio revisadas a mano** (sin fallos):
- Precio especial por cliente: aparece la insignia "Precio especial" y la línea usa $15.00.
- Cliente **SOLO EFECTIVO** vendiendo a crédito: aviso rojo y confirmación "Guardar igual".
- Cotización: `COT-0001`, no consume ticket. "Convertir en venta" está presente.
- Numeración: no deja poner un próximo ticket menor al último usado ("El próximo ticket no puede ser 100…").

## Arreglado por mí en `css/ajustes.css` (solo CSS)
1. **Avisos flotantes (toasts):**
   - **Problema:** salían arriba al centro y tapaban el título, el buscador del Punto de Venta y la cabecera de los modales. Pasaba en todas las pantallas.
   - **Ahora, sin modal abierto:** van abajo a la izquierda y nunca llegan a la columna del botón COBRAR (comprobado en 1194 y 1024).
   - **Ahora, con modal abierto:** van arriba, para no tapar los botones Guardar e Imprimir.
   - **En iPad vertical y teléfono:** van por encima de la barra inferior y del botón COBRAR.
   - Capturas: `rev_pos-ticket_*.png`.
2. **Objetivo táctil ≥ 44 px:**
   - segmentados Venta|Cotización, $|%, Papel 3″|4″ y 3/4 pulgadas (tenían 40 px);
   - filtros de fecha Desde/Hasta (40 px);
   - "×" de los chips de tamaños y sabores (32 px);
   - "Usar precio sugerido" (36 px);
   - nombres-enlace en Pagos y Entregas (19–21 px);
   - barras de camión en Inventario › Recursos (32 px);
   - casillas sueltas, que pasan de 22–26 a 30 px (ver el punto 4 abierto).
3. **Ficha de producto en teléfono:**
   - **Problema:** la tabla de presentaciones desbordaba la página: `scrollWidth` 437 en un ancho de 390, porque un `<fieldset>` no se encoge.
   - **Arreglo:** `fieldset { min-width: 0 }`. Ahora la tabla se desliza de lado dentro de su caja.
4. **Tabla de presentaciones en iPad:**
   - **Problema:** las columnas se aplastaban: el precio se leía "Por (" y las onzas "1:".
   - **Arreglo:** cada campo tiene un ancho mínimo legible. Captura: `rev_producto-nuevo_1194.png`.
5. **Aviso de sabores sugeridos en teléfono:**
   - **Problema:** el texto quedaba en una columna de una palabra y "Quitar todos los sugeridos" se salía de la pantalla.
   - **Arreglo:** ahora el aviso se acomoda en varias líneas. Captura: `rev_producto-ficha_390.png`.

## Puntos para el agente de la app (requieren HTML/JS)
No quedan puntos **BLOQUEA** ni **IMPORTANTE** abiertos. Todos los que siguen son **MENOR**.

1. **MENOR — Soda Tax en $0 sin avisar si la presentación no tiene onzas** · Punto de Venta / Catálogo — **HECHO**: con el Soda Tax encendido, la línea del Punto de Venta muestra la insignia ámbar «Faltan onzas/unidades para calcular Soda Tax» y el enlace «Completar en Catálogo» (al volver, la línea toma las onzas/unidades nuevas). Apagado: nada.
   - **Pasos:**
     1. Configuración › Impuestos: encender "Cobrar Soda Tax".
     2. Vender 2 cajas de *Jarritos · Vidrio* (o *Pepsi Vidrio*, *Clamato Vidrio*). Estos productos están marcados "Aplica Soda Tax", pero su `oz` está vacío porque el tamaño real no se conoce.
   - **Esperado:** un aviso en la línea, del tipo "Falta onzas: no se puede calcular el Soda Tax", o pedir las onzas.
   - **Obtenido:** `calcularVenta` suma 0 para esa línea sin avisar (`if (… l.oz && l.unidades)`). Hoy no afecta porque el Soda Tax viene apagado.
   - Lo confirma la prueba "Soda Tax solo en líneas marcadas…" de `prueba_logica.js`.
2. **MENOR — "Agotado" en rojo en todo el catálogo recién instalado** · Inventario, selector del Punto de Venta — **HECHO** (versión final, pedida por el coordinador): una presentación que nunca tuvo entrada/ajuste/devolución sale «Sin inventario cargado» (gris, insignia neutra) y no cuenta como faltante ni avisa negativo; «Agotado»/«Stock bajo»/«Negativo» solo cuando ya hubo inventario cargado (`LP.datos.estadoStock`). Nuevo interruptor Configuración › Inventario › «Controlar inventario» (encendido por defecto; apagado = no descuenta ni avisa; las ventas guardan `inventarioDescontado` para anular/editar bien).
   - **Pasos:** instalación nueva. Abrir Inventario o el selector de Coca-Cola en el Punto de Venta.
   - **Esperado:** algo neutro ("Sin existencias" en gris) mientras nunca se haya recibido mercancía, o solo marcar "Agotado" si hay un mínimo > 0. Inicio dice "Stock bajo o agotado: 0", así que se contradice.
   - **Obtenido:** las 806 presentaciones salen "Agotado" (rojo). Es ruido para el jefe.
   - Capturas: `rev_inventario_1194.png`, `rev_pos-sabor_1194.png`.
3. **MENOR — Plurales** · Entregas, Pagos, Ventas, Catálogo — **HECHO** con el ayudante `LP.util.plural(n, "parada", "paradas")` en toda la app: parada/paradas, día/días, ticket/tickets, «Ningún pago»/«1 pago», sabor/sabores, pedido/pedidos, entregado/entregados, cliente/clientes, entrega pendiente/entregas pendientes, producto/productos.
   - **Obtenido:** "1 paradas", "1 días · Al día", "1 ticket(s)", "0 pago(s)", "8 sabor(es)".
   - **Esperado:** "1 parada", "1 día", "1 ticket", "Ningún pago", "8 sabores".
   - Capturas: `rev_entregas_1194.png`, `rev_pagos_1194.png`.
4. **MENOR — Casillas sin etiqueta tocable de 44 px** · Configuración › Zonas y días; columnas "Desde" y "Activa" de Presentaciones — **HECHO**: cada casilla va dentro de `<label class="casilla-celda">` de 48×48 (css/app.css).
   - **Obtenido:** son `<input type=checkbox>` sueltos en celdas de tabla. Con `ajustes.css` miden 30 px, pero el área tocable sigue siendo la casilla.
   - **Esperado:** envolver cada casilla en un `<label>` que ocupe la celda, para que el toque cuente en ≥ 44×44.
5. **MENOR — Saldo a favor sin aplicar a tickets abiertos** · Pagos — **HECHO**: `LP.datos.aplicarAFavor(clienteId)` (aplica lo a favor a los tickets abiertos, más viejos primero; guarda las aplicaciones a tickets anulados en `pago.aplicacionesAnuladas`). Botón «Aplicar saldo a favor ($X)» en la ficha del cliente, aviso con botón «Aplicar a sus tickets» en Registrar pago, casilla «Aplicar saldo a favor ($X) a sus tickets abiertos al guardar» en el Punto de Venta, y tarjeta «Clientes con saldo a favor» (con botón Aplicar) en Pagos y Cobros. Comprobado con tu caso: venta A $50 pago $20 → anular A → venta B $70: tras aplicar, B queda Parcial con saldo $50 y a favor $0.
   - **Pasos:**
     1. Venta A de $50 con pago de $20.
     2. Anular la venta A.
     3. Hacer la venta B de $70 a crédito.
   - **Obtenido:**
     - el saldo del cliente sale bien ($50, porque se restan los $20 a favor);
     - pero el ticket B sigue "Pendiente $70" y no hay botón para aplicar el saldo a favor al ticket B.
   - **Esperado:** un botón "Aplicar saldo a favor" en la ficha del cliente o al registrar el pago.

## Verificación de puntos marcados HECHO
Todavía no hay ninguno marcado. En la próxima ronda corro `node pruebas/correr.js`, `python3 pruebas/revision_visual.py` y `python3 pruebas/e2e.py index`, y reviso cada punto.
