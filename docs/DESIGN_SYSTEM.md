# Sistema de diseño de Routero

Lo que la interfaz usa de verdad, sacado de los estilos. Hay **dos sistemas separados**: la app (`app/public/css/`) y la web de venta
(`venta/public/css/sitio.css`). Comparten solo las fuentes y los iconos de `app/public/iconos/`. Las micro-interacciones del 17 dic
están en la sección 6.

## 1. Tokens de la app (`app/public/css/app.css`, bloque `:root`)

### Color

| Token                                        | Valor                                   | Uso                                                                                              |
| -------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `--barra` / `--barra-texto`                  | `#12263F` / `#C9D3E0`                   | Barra lateral azul marino; es el color principal de fábrica de la marca                          |
| `--acento` / `--acento-osc`                  | `#C0520A` / `#9E4308`                   | Botón primario y énfasis (naranja oscurecido para contraste AA)                                  |
| `--acento-brillo` / `--acento-suave`         | `#F0761E` / `#FDEBDD`                   | El naranja de la marca tal cual, y su fondo suave                                                |
| `--fondo`, `--sup`, `--sup-2`, `--sup-sutil` | `#F4F6F8`, `#FFF`, `#F8FAFC`, `#EFF2F6` | Fondo de página, tarjetas y superficies secundarias                                              |
| `--texto`, `--texto-2`, `--texto-3`          | `#111827`, `#475467`, `#5D6C82`         | Texto principal, secundario y terciario (WCAG AA ≥ 4.5:1 sobre `#FFFFFF`, `#F4F6F8` y `#EFF2F6`) |
| `--borde`, `--borde-suave`                   | `#D8E0EA`, `#E9EEF5`                    | Bordes                                                                                           |
| `--ok`, `--aviso`, `--peligro`, `--info`     | verde, ámbar, rojo, azul                | Estados; cada uno con `-suave` (fondo) y `-texto` (texto legible sobre ese fondo)                |
| `--foco`                                     | `#0B57D0`                               | Anillo de foco                                                                                   |
| `--acento-en-barra`, `--sombra-barra`        | `#503C36`, `#070F1959`                  | Acento mezclado con la barra (avatar, degradado del perfil) y sombra teñida de la barra          |

La marca de cada empresa **pisa** `--barra` y `--acento` en tiempo de ejecución: `app/public/js/05-marca.js` calcula colores
derivados con contraste AA y no toca ninguna variable si la empresa usa los de fábrica (`DEF = { principal: "#12263F", acento:
"#F0761E" }`). El contraste alto y los demás ajustes de accesibilidad pisan a la marca (`app/public/css/accesibilidad.css`).

### Tipografía

- Texto: pila del sistema (`--fuente`: `-apple-system, "Segoe UI", Roboto…`).
- Títulos: **Bricolage Grotesque** (`--fuente-titulo`), números y códigos: **Routero Mono** (`--fuente-mono`), un recorte de IBM Plex Mono 2.5.0 (paquete oficial `@ibm/plex-mono`) con el **cero con raya** fijo (U+0030 dibuja `zero.alt01`), para que 0 y O no se confundan. Lleva otro nombre porque la licencia OFL reserva "Plex" para la fuente sin cambios. Las dos se sirven
  desde `app/public/fonts/` (licencia OFL); no hay fuentes de internet.
- Tamaños: en `rem`, sin escala con nombre. Los más usados: `0.75`, `0.8125`, `0.875`, `0.9375`, `1.0625`, `1.25rem`.

### Radios, sombras, movimiento, tamaños

| Token                                                             | Valor                                        |
| ----------------------------------------------------------------- | -------------------------------------------- |
| `--r1` `--r2` `--r3` `--r4`                                       | 6 px, 10 px, 13 px, 999 px (píldora)         |
| `--sombra`, `--sombra-card`, `--sombra-campo`, `--sombra-elevada` | De la más plana a la de modales y menús      |
| `--dur-1` `--dur-2` `--dur-3`, `--curva`                          | 120, 180, 260 ms; `cubic-bezier(.2,.8,.2,1)` |
| `--toque`                                                         | 46 px: alto mínimo de un control táctil      |
| `--enc-ctrl-h`                                                    | 44 px: controles del encabezado              |
| `--ancho-barra`                                                   | `min(15.25rem, 32vw)`                        |

**Espaciado:** no hay tokens. Se escribe en `px`/`rem` directo en cada regla.

### Puntos de corte

Los que más se repiten: `744px` (teléfono ↔ tablet) y `1024px` (tablet ↔ escritorio). La app se diseña para iPad horizontal
(1194×834) y teléfono (390×844) (`docs/CONTRIBUIR.md`, sección 6); la web de venta se prueba a 360 px.

## 2. Componentes compartidos de la app

No hay componentes React en el navegador: los "componentes" son **clases CSS** más funciones del runtime.

| Pieza                                | Dónde                                                                            | Cuándo se usa                                                                                                                                                                                                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.btn` + variante                    | `app.css` desde la línea ~1134                                                   | Todo botón. Variantes: `btn-primario` (acción principal, una por vista), `btn-secundario`, `btn-peligro` / `btn-peligro-borde` (destructivo), `btn-ok`, `btn-azul`. Tamaños: `btn-chico`, `btn-grande`, `btn-enorme` (POS), `btn-bloque`. `btn-icono` solo con icono y `aria-label` |
| Estado ocupado                       | `.btn[aria-busy="true"]`                                                         | Acción que espera al servidor: barra indeterminada, sin porcentaje inventado; deshabilitado mientras corre                                                                                                                                                                          |
| `.segmentado`                        | `app.css`, `10-app.js`                                                           | Elegir una opción entre 2–5 (periodo, vista). La píldora se desliza                                                                                                                                                                                                                 |
| `.pestanas`                          | `app.css`, `10-app.js`                                                           | Cambiar de sección dentro de una pantalla; en móvil muestra degradado de scroll (`.hay-izq`/`.hay-der`), `tabular-nums` y foco visible                                                                                                                                              |
| `.tarjeta`, `.tarjeta-cab`           | `app.css`                                                                        | Agrupar un bloque de contenido                                                                                                                                                                                                                                                      |
| `.indicador`                         | `app.css`, `20-inicio.js`                                                        | Cifras del Inicio y reportes                                                                                                                                                                                                                                                        |
| `.chip`, `.chip-estado`, `.insignia` | `app.css`, `LP.ui.insignia`, `insigniaPago`, `insigniaEntrega`                   | Estados de venta, pago y entrega (siempre con texto, nunca solo color)                                                                                                                                                                                                              |
| `.campo`                             | `app.css`, `LP.ui.leerForm`                                                      | Campos de formulario                                                                                                                                                                                                                                                                |
| Modal                                | `LP.ui.modal`, `LP.ui.confirmar`, `LP.ui.avisar` (`10-app.js`)                   | Todo diálogo. Nunca `alert/confirm/prompt` del navegador                                                                                                                                                                                                                            |
| Toast                                | `LP.ui.toast`, `LP.ui.avisoServidor`                                             | Confirmaciones breves y errores del servidor, con "deshacer" cuando aplica                                                                                                                                                                                                          |
| Estado vacío                         | `LP.ui.vacio`, `.vacio`                                                          | Listas sin datos                                                                                                                                                                                                                                                                    |
| Encabezado de pantalla               | `LP.ui.encabezado`                                                               | Título y acciones de cada pantalla                                                                                                                                                                                                                                                  |
| Iconos                               | `LP.ui.IC` (`10-app.js`)                                                         | SVG en línea; no hay librería de iconos                                                                                                                                                                                                                                             |
| Buscadores y selectores              | `LP.comun.elegirCliente`, `elegirVariante`, `selectorVariante` (`11-comunes.js`) | Elegir cliente o presentación en cualquier pantalla                                                                                                                                                                                                                                 |
| Lista de presentaciones              | `LP.lista` (`13-lista.js`)                                                       | POS y Catálogo: búsqueda sin acentos, filtros, páginas                                                                                                                                                                                                                              |
| Firma                                | `LP.comun.firma` (`11-comunes.js`)                                               | Entrega del chofer                                                                                                                                                                                                                                                                  |
| Contraseña nueva (medidor 4 barras)  | `LP.clave` (`15-clave.js`)                                                       | Crear cuenta y nueva contraseña; un solo componente                                                                                                                                                                                                                                 |
| Ayuda contextual "?"                 | `LP.ui.ayuda` (`10-guia.js`)                                                     | Popover que crece desde su botón                                                                                                                                                                                                                                                    |

## 3. Web de venta (`venta/public/css/sitio.css`)

Paleta propia, más de marketing: `--tinta #112b46`, azul `#174cdb` (la variable se llama `--verde`), acento lima `#c9f36b`,
turquesa `#19b8aa`, `--menta #e7f6f4`. Fuente principal Bricolage Grotesque; mono Routero Mono (la misma de la app). Ancho máximo `71rem`. Sin
JavaScript: todo estado visual es CSS.

## 4. Accesibilidad (parte del sistema, no un extra)

- Ajustes por persona: texto 115/130/150 %, contraste alto, movimiento reducido, botones grandes (`18-accesibilidad.js`,
  `accesibilidad.css`, atributos `data-a11y-*` en `:root`).
- `prefers-reduced-motion` respetado en CSS; las animaciones WAAPI deben comprobar `LP.a11y.movimientoReducido` en JS porque el CSS
  global no las detiene.
- Áreas táctiles ≥ 44 px (`--toque`), foco visible (`--foco`), estado nunca solo por color.
- axe-core sin violaciones serias en CI (`app/pruebas/e2e_accesibilidad.mts`, `venta/pruebas/e2e_sitio_venta.mts`).

## 5. Reglas para lo nuevo

- Usa los tokens; si un color o radio no existe como token, pregunta antes de inventar uno nuevo.
- Usa `.btn` + variante y `LP.ui.modal` / `LP.ui.toast`; no estilos de botón propios por pantalla.
- Ningún texto visible fuera de los diccionarios `app/public/js/i18n/en.js` y `es.js` (lo vigila `prueba_i18n.js`).
- Sin fuentes, iconos ni CSS de otros servidores (la CSP lo bloquea).

- Alturas de pantalla completa en `svh`, nunca `vh` ni `dvh`: la barra del navegador del teléfono no mueve el contenido.
- Sombra sobre un fondo de color: teñida de ese color (`--sombra-barra` en la barra lateral), no negra. Las sombras negras
  suaves quedan solo sobre fondos claros o el velo de un diálogo.
- Halo de foco de los campos: `0 0 0 3px var(--acento-suave)`, además del anillo global `--foco` de `accesibilidad.css`.
- Nombres de clase únicos: `.pos` es el diseño del punto de venta, así que un modificador no puede llamarse `.pos` (el
  indicador del panel usa `.dash-delta-sube` / `.dash-delta-baja`). `e2e_accesibilidad` verifica que nada se sale de su tarjeta.
- Códigos y números en `--fuente-mono` (Routero Mono, cero con raya). Mismos caracteres que el recorte anterior (229).

Permanent CSS rules (Dec 21 2026; in English from this date). What the code already follows is noted; new work always follows them:

- **Inner radius = outer − padding.** Written as a calculation, not a number: `.segmentado button` uses
  `calc(var(--r2) - 3px)`. A loose number drifts as soon as a token changes.
- **Borders with alpha, not solid hex.** `--borde` and `--borde-suave` are `rgb(… / a)` (equal to the old ones on white), so they
  look the same on tinted surfaces. A new border uses those tokens; never a hand-written grey hex.
- **New colors in OKLCH; gradients between different hues with `in oklch`** (no grey band in the middle). Current tokens stay in
  hex because `05-marca.js` derives each company's tokens from hex; converting them is separate work. A same-hue gradient (the
  sign-in background) doesn't need it.
- **Icon stroke matches the weight of the text next to it:** next to 600–700 text the stroke is 2; next to 400, 1.5. A new icon
  doesn't bring its own stroke. Today `LP.ui.IC` uses 2 (menu and buttons in 600); the photo placeholder (1.6) and the brand one
  (1.9) are debt (§7).
- **A row that scrolls sideways fades its edge with a mask** on the side that still has content (`.pestanas`, with a
  scroll-linked animation; with nothing to scroll there is no mask). Tests that wait for animations skip scroll-linked ones,
  which never finish (`e2e_accesibilidad`).
- **When one icon replaces another, the outgoing one blurs** (`filter: blur()` + opacity, `--dur-1`). No icon swaps today
  (Show/Hide password is text): the rule is for the first one that appears.
- **Depth in dark theme comes from lighter surfaces**, not shadows: `--fondo` < `--sup` < `--sup-2` (already so).
- **Screen heights in `svh`** (rule above), not `dvh` or `vh`: `dvh` resizes when the browser bar shows and hides, and content
  jumps. Chosen Dec 20 and kept.
- **Product photos on white use `mix-blend-mode: multiply`** (`.foto-mini img`, light theme only): the photo's white background
  melts into the tile.
- **Focus is as visible as hover**: global `--foco` ring (`accesibilidad.css`), never removed by a rule.

## 6. Movimiento

Píldora que se desliza en `.segmentado`, botones ocupados, popover de ayuda con origen en su botón, medidor de contraseña de 4 barras (nivel + consejo corto). Lo que se
descartó a propósito (switch "squash", mantener para confirmar, botón magnético, etc.) y por qué está en la memoria del proyecto;
no se vuelve a proponer sin un dato nuevo. Pruebas: `app/pruebas/e2e_movimiento.mts`, `e2e_clave.mts`.

Dec 21 2026 review (23 micro-interactions, one by one) in `ESTADO.md`, "Second batch". A rule that doesn't change: no animation
delays an action or shows progress that doesn't exist, and with reduced motion nothing moves that doesn't need to.

## 7. Deuda de diseño (hoy, sin arreglar)

- **Grises casi iguales fuera de los tokens.** Además de `--fondo`, `--sup-2` y `--sup-sutil`, `app.css` todavía escribe a mano
  `#F1F4F7`, `#F3F5F7`, `#F3F7FC`, `#FAFBFC`, `#FBFCFD`, `#E9ECEF` (`#EEF1F5` ya migrado a `var(--sup-sutil)`). Unos 237 colores
  hexadecimales escritos a mano en las 5 hojas (78 en `app.css`, 112 en `accesibilidad.css`, 38 en `ajustes.css`).
- **Radios fuera de escala:** `8px` (6 veces), `7px`, `16px`, `3px`, `2px` y `999px` escrito a mano en vez de `var(--r4)`.
- **44 tamaños de letra distintos** y ningún token de espaciado.
- **Botones sin componente:** cada pantalla escribe `class="btn btn-…"` dentro de HTML en texto (más de 200 apariciones); un error
  de clase no lo detecta nada. Va de la mano con la deuda de HTML en texto (regla 9, `app/herramientas/html-pendiente.json`).
- **Dos paletas a propósito** (decidido el 18 dic 2026): la web de venta es más llamativa (azul + lima) y la app más sobria (azul
  marino + naranja, y la marca de cada empresa la pisa). Se comparten las fuentes; no se hacen converger. Lo que sí es deuda:
- En la web la variable `--verde` guarda un azul.
