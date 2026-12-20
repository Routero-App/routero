# Pruebas de Routero

Documento base **TESTING** (índice en [`../AGENTS.md`](../AGENTS.md)). Qué suites hay, qué protege cada una, cómo se corren y qué
no puede fallar nunca (secciones 10 y 11). Los tiempos son los medidos el 1 dic 2026 en un contenedor Linux de 4
núcleos (ver [`modernizacion/BASELINE.md`](modernizacion/BASELINE.md)).

## 1. Qué hace falta

- Node 22 y `npm ci` en `app/` (y en `venta/` para sus pruebas). Las pruebas de Node renderizan la página con Next y arman el
  sitio, así que sin `npm ci` no corren.
- Para las de navegador: Google Chrome en `/usr/bin/google-chrome`. Playwright (`playwright` y `@playwright/test` 1.63.0, la versión
  de CI) es una devDependency de `app/` y `venta/`: lo instala `npm ci`, sin `pip` ni Python. Los recorridos son TypeScript (`.mts`)
  que Node 22 ejecuta directo.
- Para las de SQL: un PostgreSQL **desechable**. Nunca la dirección de un proyecto de Supabase.

Ninguna prueba toca un servidor real: Supabase y Stripe siempre están simulados, y los recorridos con Supabase simulado bloquean
cualquier otra petición de red y la cuentan como falla.

## 2. Cómo correrlas

```bash
# desde app/
node pruebas/correr.js                       # todas las pruebas de Node (pruebas/prueba_*.js y prueba_*.test.mjs): 54 archivos, ~1 min
npm run typecheck                            # tipos del esqueleto de Next (next typegen && tsc --noEmit): < 1 s
npm run typecheck:pruebas                    # tipos de las pruebas de navegador (tsconfig.pruebas.json)
npm run typecheck:runtime                    # tipos de los módulos del runtime anotados con JSDoc (tsconfig.runtime.json): < 1 s
npm run format:check                         # formato de todo el repositorio (Prettier)
node pruebas/e2e.mts index dist            # recorrido principal en Chrome, sobre out/ y sobre dist/index.html: ~1 min 40 s
node pruebas/prueba_build.mts              # armado + sitio sin internet
node pruebas/e2e_csp.mts                   # sitio publicado servido con sus cabeceras: 0 violaciones de CSP

# desde venta/
node pruebas/correr.js                       # 2 archivos, ~45 s
node pruebas/e2e_sitio_venta.mts           # ~1 min

# desde la raíz
PGTZ=UTC PGURL=postgres://postgres:CLAVE@localhost:5432 bash supabase/pruebas/sql.sh    # ~4 min
```

Cada archivo es un programa independiente: imprime `✓` o `✗` por comprobación y termina con código distinto de 0 si algo falla.
Los recorridos de navegador aceptan `index` (la exportación de Next sin minificar, `app/out/index.html`) y `dist` (el archivo
único, `app/dist/index.html`); los que prueban el sitio publicado arman `dist/sitio` ellos mismos.

## 3. Pruebas de Node de la app (`app/pruebas/prueba_*.js` y `prueba_*.test.mjs`)

Cargan los archivos **reales** de `app/public/js/` en un contexto aislado (sin navegador), con Supabase simulado cuando hace falta.
La tabla nombra las principales; `node pruebas/correr.js` descubre todas.

| Área                      | Archivos                                                                                                                                                         | Qué protegen                                                                                                                                                                                                                                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lógica de negocio         | `prueba_logica.js`                                                                                                                                               | Cálculo de ventas en centavos, pagos, numeración, inventario                                                                                                                                                                                                                                           |
| Recibos e impresión       | `prueba_recibo.js`, `prueba_impresion_sistema.js`                                                                                                                | Ningún renglón pasa del ancho del papel, PassPRNT, página para la impresora del sistema                                                                                                                                                                                                                |
| Sincronización            | `prueba_sync_entidad.js`, `prueba_sync_compacto.js`, `prueba_bases_sync.js`, `prueba_reintentos.js`                                                              | Cola de operaciones, idempotencia, conflictos, primera sincronización compacta, retroceso ante sobrecarga                                                                                                                                                                                              |
| Permisos y perfiles       | `prueba_permisos.js`, `prueba_perfiles.js`                                                                                                                       | Permisos por perfil, el mismo catálogo que el servidor, alcance de ventas por persona                                                                                                                                                                                                                  |
| Inicio de sesión y cuenta | `prueba_login_reenviar.js`, `prueba_login_regresiones.js`, `prueba_eliminar_cuenta.js`, `prueba_eliminar_cuenta_stripe.js`                                       | Alta, reenvío de confirmación, borrado de cuenta y de su cobro                                                                                                                                                                                                                                         |
| Cobro                     | `prueba_suscripciones.js`, `prueba_facturacion.js`, `prueba_stripe.js`, `prueba_sin_prueba.js`                                                                   | Planes, solo lectura al vencer, totales en centavos, webhook de Stripe, aviso sin prueba gratis                                                                                                                                                                                                        |
| Personalización           | `prueba_marca.js`, `prueba_personalizar.js`, `prueba_plantillas.js`, `prueba_campos.js`, `prueba_busqueda_campos.js`, `prueba_ruta_chofer.js`, `prueba_bases.js` | Marca y contraste, vocabulario y módulos, plantillas de negocio, campos personalizados, ruta del chofer, bases                                                                                                                                                                                         |
| Datos                     | `prueba_importar.js`, `prueba_empresa_vacia.js`, `prueba_precio_especial.js`, `prueba_reportes.js`                                                               | Importar CSV, aislamiento por empresa, precios especiales, reportes                                                                                                                                                                                                                                    |
| Fotos                     | `prueba_fotos.js`, `prueba_fotos_storage.js`                                                                                                                     | Validación de fotos, cola de subida, aislamiento                                                                                                                                                                                                                                                       |
| Idiomas y accesibilidad   | `prueba_i18n.js`, `prueba_accesibilidad.js`                                                                                                                      | Mismas claves en inglés y español, ningún texto visible fuera de los diccionarios, ajustes de accesibilidad                                                                                                                                                                                            |
| Legal                     | `prueba_legal.js`, `prueba_legal_paginas.js`                                                                                                                     | Dos casillas, borradores bloqueados, huellas de los documentos, evidencia sin conexión; las páginas generadas coinciden con su fuente, no llevan scripts y publican la huella del texto                                                                                                                |
| No HTML                   | `prueba_sin_html.js`                                                                                                                                             | No `.html` file in git; HTML written as text in code only where `app/herramientas/html-pendiente.json` lists it, counts only go down (AGENTS.md, rule 9)                                                                                                                                               |
| No secrets                | `prueba_sin_secretos.js`                                                                                                                                         | No credential file (`.env*` except `.env.example`, keys, certificates) and no secret-looking value in any file tracked by git; findings never print the value (AGENTS.md, rule 4)                                                                                                                      |
| "Today" at midnight       | `prueba_medianoche.js`                                                                                                                                           | In Tokyo and Los Angeles, a sale at 23:59 belongs to that calendar day and one at 00:01 to the next, for the phone's day (reports, home, routes) and the company's (`propias_dia`)                                                                                                                     |
| Publicación y seguridad   | `prueba_csp.js`, `prueba_genericos.js`, `prueba_nativo.js`, `prueba_shell.js`                                                                                    | Cabeceras y CSP, el verificador de lo publicado detecta cada problema, nada genérico nombra a una empresa, envoltorio nativo, y el esqueleto: los 54 scripts existen, no se repiten, van en el orden esperado, la página exportada los carga así sin scripts en línea y el service worker los precarga |
| Contra PostgreSQL         | `prueba_sync_entidad_pg.js`, `prueba_bases_pg.js`, `prueba_sync_compacto_pg.js`, `prueba_plantillas_sql.js`                                                      | El cliente real contra el esquema real. Sin `PGURL` no hacen nada; los corre `supabase/pruebas/sql.sh`                                                                                                                                                                                                 |

Ayudas: `ayuda_pagina.js` (regenera y lee `out/index.html`), `ayuda_i18n.js`, `ayuda_sync_entidad.js`.

## 4. Recorridos de navegador de la app (`app/pruebas/*.mts`)

| Archivo                                                                                          | Qué protege                                                                                                         | Tiempo                      |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `e2e.mts`                                                                                        | El recorrido completo: cliente, producto, venta, recibo, pago, entrega, anulación, impresión, respaldo y recarga    | 50 s por modo               |
| `prueba_build.mts`                                                                               | `dist/index.html` abre por `file://` sin pedir nada más; `dist/sitio` instala el service worker y abre sin internet | unos 9 s                    |
| `e2e_csp.mts`                                                                                    | El sitio publicado con sus cabeceras: 0 violaciones, y la política bloquea de verdad un script inyectado            | 11 s                        |
| `e2e_login.mts`, `e2e_login_crear.mts`, `e2e_perfiles.mts`                                       | Inicio de sesión, empresas, invitaciones, enlace de alta desde la web de venta, botones por permiso                 | 39 s, 6 s, 8 s              |
| `e2e_legal.mts`, `e2e_eliminar_cuenta.mts`                                                       | Aceptación legal y eliminación de cuenta                                                                            | 8 s, 5 s                    |
| `e2e_pos.mts`, `e2e_extra.mts`, `e2e_precio_sin_lista.mts`                                       | Punto de venta, cotizaciones, edición de ventas, alerta de precio sin lista                                         | 49 s, 27 s, 19 s            |
| `e2e_idioma.mts`                                                                                 | Inglés por defecto, cambio a español, formatos, recibo                                                              | 144 s por modo              |
| `e2e_accesibilidad.mts`                                                                          | axe-core sin violaciones serias, texto al 150 %, movimiento reducido, botones grandes, foco en diálogos             | 124 s                       |
| `e2e_marca.mts`, `e2e_personalizar.mts`, `e2e_plantillas.mts`, `e2e_campos.mts`, `e2e_bases.mts` | Personalización por empresa                                                                                         | 16 s, 18 s, 17 s, 14 s, 9 s |
| `e2e_reportes.mts`                                                                               | Reportes                                                                                                            | 9 s (los dos modos)         |
| `e2e_sync_compacto.mts`, `e2e_empresa_vacia.mts`, `e2e_importar.mts`                             | Primera sincronización, empresa nueva, importar CSV                                                                 | 8 s, 8 s, 11 s              |
| `e2e_suscripciones.mts`, `e2e_facturacion.mts`                                                   | Planes y cobro                                                                                                      | 4 s, 24 s                   |
| `e2e_fotos.mts`, `e2e_fotos_storage.mts`                                                         | Fotos de referencia y fotos privadas                                                                                | 12 s, 2 s                   |
| `e2e_impresion_sistema.mts`, `e2e_splash.mts`, `e2e_iframe.mts`                                  | Impresora del sistema, pantalla de arranque, la app dentro de un `<iframe>`                                         | 12 s, 27 s, 2 s             |

Ayudas: `ayuda_pagina.mts`, `pos_ayuda.mts`, `idioma_es.mts`, `semilla_la_popular.mts` (inyecta el catálogo de la empresa
inventada de la sección 7; el nombre del archivo es histórico), `ayuda_servidor.mts` (un solo servidor local para las pruebas), `servidor_pages.mts` (sirve una carpeta con
las cabeceras de su `_headers`).

Las pruebas usan ganchos que el runtime reconoce: `window.LP_SIN_SW`, `LP_SIN_SPLASH`, `LP_SIN_ASISTENTE`, `LP_SIN_LOGIN`,
`LP_SIN_LEGAL`, `LP_IDIOMA_INICIAL` y `LP_SEMILLA_EJEMPLO`.

## 5. Base de datos (`supabase/pruebas/`)

`sql.sh` crea y borra dos bases, cada una con todas las migraciones en orden: los 43 archivos `pruebas_*.sql` de Routero uno tras otro (aislamiento entre empresas, permisos, ventas, pagos,
legal, perfiles, personalización, cobro, eliminación de cuenta y tres rondas de seguridad) y una prueba de concurrencia real con
sesiones en paralelo. Al final corre las cuatro pruebas de Node contra PostgreSQL. Detalle:
[`../supabase/pruebas/LEEME.md`](../supabase/pruebas/LEEME.md).

Al final también corre `app/pruebas/prueba_resumen_pruebas_pg.js`: el resumen semanal de pruebas gratis
(`herramientas/resumen-pruebas.sql`) contra el esquema real, con totales exactos, solo lectura y fallas claras.

Estas pruebas son las que protegen las reglas de acceso de Supabase. No se quitan.

## 6. Web de venta (`venta/pruebas/`)

| Archivo                   | Qué protege                                                                                              |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| `prueba_contenido_web.js` | Contenido bilingüe, borradores y fechas, HTML escapado, formularios solo por correo                      |
| `prueba_sitio_cache.js`   | El CSS cambia de dirección cuando cambia su contenido                                                    |
| `e2e_sitio_venta.mts`     | Las 40 páginas: enlaces, botones hacia la app, axe-core, 360 px sin desborde, 0 peticiones externas, CSP |

## 7. Empresa de prueba (`app/pruebas/datos-prueba/`)

Una empresa INVENTADA con la forma de una distribuidora real: `00-datos-semilla.js` (282 productos, 811 presentaciones, 8 clientes,
precios inventados) y sus fotos de referencia (`datos-empresas/`). Las pruebas de Node la cargan y las de Chrome la inyectan con
`semilla_la_popular.mts`. Ningún build la lee. Los datos reales de una empresa no van en este repositorio.

## 8. Fallos conocidos

- **`e2e_reportes.mts` ya no depende de la fecha.** Fallaba los tres primeros días de cada mes: el día 1 porque "este mes" tiene un
  solo día y la gráfica necesita dos, y los días 2 y 3 porque en "este mes" todavía no hay ningún cobro por Zelle del material de
  prueba. Ahora fija el reloj del navegador en un miércoles a mitad de mes (`AHORA`). El reloj tiene que estar en el pasado: con una
  fecha futura la app no llega a arrancar en esta prueba (probablemente porque la sesión del Supabase simulado parece vencida).
- **`visual/recibo_visual.mts` y `visual/revision_visual.mts` hoy fallan** (grupo visual, no bloquea). Son revisiones visuales de noviembre de 2026 que sacan
  capturas; algunos de sus selectores ya no existen. `revision_visual.mts` sí detecta algo real: cuatro enlaces de 19 px de alto en
  Configuración.
- **`capturas_tiendas.mts` no es una prueba:** genera las capturas para las tiendas de apps. Se movió a
  `app/app-nativa/scripts/`. Fallaba desde la migración a Next (Turbopack no sigue el `node_modules` enlazado en su copia
  temporal); ahora copia las dependencias con enlaces duros y genera las 30 capturas.
- **`prueba_nativo.js` revisa `app/app-nativa/www` si la carpeta existe.** Si quedó armada con otras variables de Supabase (por
  ejemplo después de `npm run web`), la prueba falla porque la CSP copiada nombra otro proyecto. Borre `app/app-nativa/www` o
  vuelva a armarla con las mismas variables.

## 9. Grupos y CI

El mapa de qué corre dónde es `app/pruebas/grupos.js` (cada entrada: comando, grupo y qué protege). `pruebas/prueba_grupos.js`
falla si un recorrido de navegador queda fuera del mapa, si un comando nombra un archivo que no existe o si CI deja de usar los
grupos.

```bash
# desde app/
node pruebas/correr.js                                  # solo las pruebas de Node (lo de siempre)
node pruebas/correr.js --grupo humo --lista             # qué corre en cada pull request, sin correrlo
node pruebas/correr.js --grupo humo                     # Node + 10 recorridos de navegador: 5 min 10 s
node pruebas/correr.js --grupo completo --trabajadores 2   # Node + los 35 recorridos: 10 min 44 s de navegador con 2 a la vez
node pruebas/correr.js --grupo visual                   # revisiones visuales (informativas)
node pruebas/correr.js --grupo sql                      # supabase/pruebas/sql.sh (necesita PGURL)
```

Los recorridos que vuelven a armar `out/` o `dist/` (`arma: true`) corren siempre solos. Los registros de cada prueba quedan fuera
del repositorio (carpeta temporal, o `--artefactos DIR`).

| Evento                   | Qué corre                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pull request             | `logica` (Node, tipos, formato, build local y de publicación, lo publicado) y el grupo **humo** de navegador. SQL solo si toca `supabase/` o el cliente de sincronización |
| PR que toca pruebas o CI | Todo, como un push                                                                                                                                                        |
| Push a `test` y `prod`   | `logica` con la app nativa, SQL y el grupo **completo** de navegador                                                                                                      |
| Cada noche y a mano      | Lo mismo que un push y, además, el grupo **visual** (no bloquea)                                                                                                          |

Las dependencias de npm quedan en caché entre corridas (`actions/setup-node`, `cache: npm`). El navegador es el Chrome del sistema
del runner, así que no hay descarga de Playwright que guardar.

Lo que no se hizo de lo pedido (ver el informe): los tamaños de pantalla siguen repetidos dentro de cada script y quedan unas 260
esperas fijas (`wait_for_timeout`); cambiarlas es reescribir los recorridos.

Además, desde el 17 dic: `e2e_clave.mts` (contraseña nueva) y `e2e_movimiento.mts` (micro-interacciones). La lista completa y
actual de recorridos es `app/pruebas/grupos.js`; esta tabla puede quedarse atrás, el mapa no.

Inestables conocidas (sin arreglar): `e2e_marca.mts` paso 7 en el modo `dist` de CI (la barra muestra el nombre largo de la empresa
en vez del corto) y `e2e_pos.mts` "cliente nuevo desde el POS" con `--trabajadores 4`. Una falla de estas no se "arregla" volviendo a
correr: se investiga (regla 1 de `AGENTS.md`).

## 10. Lo que no puede fallar nunca

Los flujos críticos de Routero, con lo que hoy los protege. Una regresión en cualquiera de estos bloquea el paso a `prod`.

| #   | Flujo crítico                                                                                                                       | Protegido hoy por                                                                            | Hueco                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1   | Una empresa nunca ve ni toca datos de otra                                                                                          | `pruebas_seguridad*.sql`, `pruebas_hallazgos.sql`, `prueba_empresa_vacia.js`                 | —                                                                |
| 2   | Cada persona ve solo lo que su perfil y su alcance permiten (vendedor, chofer)                                                      | `pruebas_perfiles.sql`, `prueba_permisos.js`, `e2e_perfiles.mts`                             | —                                                                |
| 3   | Los totales de una venta son exactos en centavos y el servidor rechaza montos inválidos                                             | `prueba_logica.js`, `pruebas_v2.sql`, `pruebas_despacho_abonos.sql`, restricciones `CHECK`   | —                                                                |
| 4   | Una venta, un cobro o una entrega no se aplican dos veces ni se pierden                                                             | `prueba_sync_entidad.js`, `prueba_reintentos.js`, `prueba_sync_entidad_pg.js`                | Sin recorrido de navegador que corte la red a mitad de una venta |
| 5   | El recibo impreso dice lo mismo que la venta guardada                                                                               | `prueba_recibo.js`, `e2e.mts`                                                                | `visual/recibo_visual.mts` hoy falla (informativa)               |
| 6   | Crear cuenta, confirmar, entrar y crear la empresa                                                                                  | `e2e_login.mts`, `e2e_login_crear.mts`, `prueba_login_regresiones.js`                        | Solo contra Supabase simulado                                    |
| 7   | La aceptación legal queda registrada con la huella exacta del texto                                                                 | `prueba_legal.js`, `prueba_legal_paginas.js`, `pruebas_legal.sql`                            | —                                                                |
| 8   | Cobro del plan: precio decidido por el servidor, webhook con firma, solo lectura al vencer, nunca se borran datos por falta de pago | `prueba_stripe.js`, `pruebas_stripe.sql`, `pruebas_suscripciones.sql`, `e2e_facturacion.mts` | Sin prueba contra el modo de prueba real de Stripe               |
| 9   | Eliminar cuenta o empresa borra lo que promete y nada más                                                                           | `prueba_eliminar_cuenta*.js`, `pruebas_eliminar_cuenta.sql`, `pruebas_borrado_evento.sql`    | —                                                                |
| 10  | Lo publicado no lleva claves, datos reales ni scripts en línea                                                                      | `verificar-sitio-publicado.js` (en el build), `prueba_csp.js`, `e2e_csp.mts`                 | —                                                                |

## 11. El mínimo razonable (propuesta, no implementada)

Sin estrategia de empresa grande. En orden:

1. **Mantener lo que ya hay como puerta:** CI completo en cada push a `test` y `prod` (ya es así). No se quita ni se salta nada.
2. **Proteger `prod` en GitHub** para que solo pase lo que CI aprobó en `test` (hoy la rama no tiene protección; es configuración,
   no una prueba).
3. **Un recorrido de humo contra un Supabase real de pruebas** después de cada publicación: entrar con una cuenta de prueba, hacer
   una venta, un cobro y anularlos. Hoy todo es simulado y nada avisa si cambia la configuración del proyecto alojado.
4. **Cerrar las dos inestables** de la sección 9 antes de sumar recorridos nuevos.
5. **Red cortada a mitad de una venta** (flujo 4): un recorrido que corte la conexión al confirmar y compruebe que la venta queda
   una sola vez o que la app lo dice claramente.

**Decidido (18 dic 2026):** el paso 3 se hace con una cuenta y una empresa de prueba fijas en `routero-pruebas`, que queda como
proyecto de `test` cuando exista el de producción. Nunca contra el proyecto de producción.
