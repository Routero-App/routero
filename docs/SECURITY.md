# Seguridad de Routero

Las reglas y el modelo de permisos. **Este repositorio es público**: aquí no van valores de secretos ni listas de fallos explotables.
Un problema de seguridad se reporta en privado a Matías (correo de soporte en `venta/config.json`), no en un issue.

## 1. Quién entra y cómo

- **Cuentas:** Supabase Auth, solo **correo + contraseña**. No hay Google, enlace mágico, SMS, códigos de un solo uso ni segundo
  factor (`app/public/js/15-login.js`).
- **Alta:** confirmación del correo por enlace (en Supabase Auth debe estar activo "Confirm email"; las invitaciones dependen de
  eso). Recuperar contraseña: también por enlace. La fortaleza que muestra `15-clave.js` es solo una guía local; la política la
  decide Supabase Auth.
- **Sesión:** vive en `sessionStorage` de la pestaña (`15-login.js`, `storage: window.sessionStorage`): muere al cerrar la pestaña y
  no queda en el disco de un equipo compartido. Nada de los datos de la empresa se guarda en el dispositivo.
- **Invitaciones:** por correo, con perfil; se aceptan solo si el correo confirmado de la sesión coincide
  (`20261205000800_routero_invitacion_por_correo.sql`). El token se guarda como hash.
- **Operador de Routero:** tabla `routero_private.operadores`; las funciones `routero_operador_*` lo comprueban en el servidor.
  No se agregan operadores sin Matías (regla 4 de `AGENTS.md`).

## 2. Qué puede ver y tocar cada rol

Un **rol** es un **perfil** de la empresa: una lista de permisos del catálogo (`app/public/js/06-permisos.js` =
`routero_private.permisos_catalogo`), un **alcance de ventas** y una pantalla inicial. Plantillas de fábrica:

| Plantilla  | En resumen                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------- |
| `dueno`    | Todo, incluido equipo, perfiles, plan y borrar la empresa                                   |
| `despacho` | Rutas de cualquier chofer, camiones, inventario, cobros; alcance de ventas amplio           |
| `vendedor` | Punto de venta, clientes, cotizaciones; ve sus propias ventas (`propias_dia` o `propias`)   |
| `chofer`   | `ruta:ver_propias`: solo sus rutas y las ventas de esas rutas; entrega, cobra y hace firmar |

El permiso exacto de cada plantilla lo define el servidor (`routero_private.crear_plantillas`). El cliente **solo oculta** lo que
una persona no puede hacer; **quien decide es el servidor**.

## 3. Cómo se protegen los datos de otros

1. **Aislamiento por empresa.** Cada fila lleva `empresa_id`; las llaves foráneas son compuestas `(empresa_id, id)`, así que nada
   puede apuntar a otra empresa. RLS exige membresía activa en cada lectura.
2. **El cliente no escribe tablas.** `authenticated` solo tiene `SELECT` en `public`; toda escritura pasa por funciones
   `security definer` con `search_path ''` que vuelven a comprobar membresía, permiso, módulo del plan y alcance
   (`routero_private.exigir_permiso`). Ver [`DATABASE.md`](DATABASE.md) §6.
3. **El dinero se valida en el servidor:** centavos enteros, cantidades > 0, montos ≥ 0, pagado ≤ total, tickets y recibos
   numerados por el servidor (restricciones `CHECK` de `ventas`, `lineas_venta`, `pagos`).
4. **Cobro de Routero:** el precio y el plan los decide el servidor (`routero_checkout_datos`); el estado de pago solo cambia por el
   webhook de Stripe con la firma verificada (`supabase/functions/_shared/stripe.mjs`) y eventos idempotentes
   (`routero_private.stripe_eventos`). La tarjeta se escribe solo en la página de Stripe.
5. **Fotos:** bucket privado `routero-fotos`, sin URL pública, tamaño y tipos limitados, ruta por empresa.
6. **Texto de usuarios:** se escapa antes de mostrarse (`LP.util.esc`) y la regla 9 de `AGENTS.md` prohíbe HTML nuevo en texto.
7. **Navegador:** CSP estricta sin scripts en línea ni `unsafe-eval`, sin CDN, `connect-src` solo al proyecto de Supabase
   configurado (`app/herramientas/cabeceras.js`); la web de venta va con `script-src 'none'` (`venta/build.js`).
8. **Borrado de cuenta y empresa:** confirmación escrita, verificación de la sesión en el servidor, cola con lease y evidencia legal
   retenida 730 días (`app/public/js/ELIMINAR_CUENTA.md`).
9. **Datos reales fuera del repo:** ninguna empresa real (clientes, precios, fotos, configuración) se guarda aquí; las pruebas usan
   una empresa inventada (`app/pruebas/datos-prueba/`). `privado/` está en `.gitignore`.

## 4. Dónde viven los secretos (solo por nombre)

| Nombre                                                           | Dónde vive                                                                      | Notas                                                                                                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `ROUTERO_SUPABASE_URL`, `ROUTERO_SUPABASE_KEY`                   | Variables de Cloudflare Pages (proyecto `routero`), Codemagic, `app/.env` local | Clave **publishable**: pública por diseño. El build rechaza claves secretas (`config-entorno.js`, `esClaveSecreta`) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                     | Secretos de Edge Functions en Supabase                                          | Nunca en el repo ni en el navegador                                                                                 |
| `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_URL` | Los inyecta Supabase en las Edge Functions                                      | `service_role` solo en el servidor                                                                                  |
| `ROUTERO_APP_URL`, `ROUTERO_TERMINOS`                            | Secretos de Edge Functions                                                      | Configuración, no claves                                                                                            |
| `routero_borrado_worker`, `routero_borrado_url`                  | Supabase Vault                                                                  | El token del worker de borrado vive solo en Vault                                                                   |
| `sal_usuarios`, `sal_ip`                                         | `routero_private.secretos`                                                      | Se generan al azar al migrar; cerrada incluso a `service_role`                                                      |
| Credenciales de firma de iOS/Android                             | Codemagic                                                                       | Inventario completo en la lista de acceso fuera del repo (prompt 2)                                                 |

## 5. Reglas que nunca se rompen

1. Ningún valor de secreto en el repo, en un documento, en un commit, en una captura ni en el frontend. Si uno se filtra: se rota y
   se trata como comprometido; borrarlo del archivo no lo saca del historial.
   CI lo hace cumplir en todo lo que está en git: `app/herramientas/verificar-sin-secretos.js` (prueba `prueba_sin_secretos.js`)
   rechaza archivos `.env*` (menos `.env.example`), llaves y certificados, y valores con forma de secreto, sin mostrarlos. No mira
   el historial: eso lo cubre el escaneo de secretos de GitHub cuando Matías lo active.
   Además, `.claude/settings.json` le niega a Claude leer `.env` y `privado/` y hacer `git push` a `prod` o forzado (barrera de
   segundo nivel; la regla de `prod` en GitHub es la que bloquea de verdad).
2. `service_role` y las claves `sb_secret_` nunca llegan al navegador ni a una variable de build.
3. Toda regla de acceso se implementa en el servidor (RLS o función). Esconder un botón no es seguridad.
4. Ningún cambio de Auth, roles, permisos, RLS, pagos, DNS o datos sin el OK de Matías (regla 6 de `AGENTS.md`).
5. Las pruebas SQL de seguridad (`supabase/pruebas/pruebas_seguridad*.sql`, `pruebas_hallazgos.sql`) no se quitan ni se debilitan.
6. Las pruebas nunca tocan un servidor real: Supabase y Stripe van simulados; las SQL, en un PostgreSQL desechable.
7. Ningún dato de una empresa real en este repositorio público.

## 6. Brechas: lo que hoy es aspiración, no realidad

- **Proyectos separados desde el 19 dic 2026 (OK de Matías):** `prod` (app.routerodispatch.com) usa `routero-produccion`
  (27 migraciones, 4 textos legales 2026-12-03, política de borrado, secretos del borrado en Vault, tarea diaria de borrados,
  Edge Function `eliminar-cuenta`; Auth con confirmación de correo, URLs de `app.routerodispatch.com`, SMTP y Turnstile). `test`
  sigue en `routero-pruebas`. Producción arrancó vacía: las cuentas de pruebas no se copiaron. Las funciones de pago y sus secretos
  se añaden cuando se enciendan los pagos.
- **CAPTCHA (Cloudflare Turnstile):** el código existe (`app/public/js/15-captcha.js`, en entrar, crear cuenta, recuperar
  contraseña y reenviar) y se enciende con `ROUTERO_TURNSTILE_SITEKEY` (pasos en [`DESPLIEGUE.md`](DESPLIEGUE.md)). Desde el 19 dic
  2026 está **encendido en `prod`** (clave en el entorno Production de Cloudflare Pages; Bot Protection con Turnstile en
  `routero-produccion`) y **apagado en `test`** (sin clave en Preview; `routero-pruebas` no lo exige).
- **Protección de contraseñas filtradas** de Supabase: apagada (requiere plan Pro). La longitud mínima es la de Supabase Auth.
- **La rama `prod` no tiene protección** en GitHub: cualquier cuenta con escritura puede publicar. La regla 3 de `AGENTS.md` es
  hoy una regla de conducta, no un candado. **Decidido:** una regla (ruleset) que impide borrar `prod` y reescribir su historia;
  no exige pull request, para no romper la publicación con `git push origin test:prod`. La sesión en la nube no puede crearla (la
  API la rechaza): la crea Matías en GitHub → Settings → Rules.
- **HTML escrito como texto:** 33 archivos con 2618 marcas de deuda (`app/herramientas/html-pendiente.json`; bajó 16 marcas en
  `07-fotos.js`, `10-app.js`, `12-impresion.js` y `29-importar.js`). El escape protege hoy; la conversión a DOM elimina el riesgo
  de que un olvido se vuelva XSS.
- **Blindaje defensivo Zero-Trust (2026-12-21):**
  - Edge Functions (`stripe.mjs`, `borrado.mjs`, `eliminar-cuenta`): `Allow` en `405`, CORS por lista blanca (sin `*`), `nosniff` y
    `cache-control: no-store`, tope de bytes previo a JSON/HMAC (`16 KB` JSON / `256 KB` webhook → `413`), rechazo de claves ajenas y
    `__proto__`/`constructor`/`prototype`, validación UUID y `AbortSignal.timeout` (10 s → `504` en Stripe).
  - Cliente (`02-util.js`, `10-app.js`, `12-impresion.js`, `19-facturacion.js`, `28-config.js`, `29-importar.js`):
    `decodeURISeguro`, `claveSegura`, `rutaHashSegura`, `urlHttpsPermitida`, `leerJsonSeguro`, límites de CSV/respaldo JSON y
    neutralización de fórmulas CSV/DDE (incluso con espacios previos).
  - Base de datos (`20261221000100_routero_hardening_defensivo.sql`): 15 restricciones `CHECK` aditivas de tamaño (`octet_length` /
    `char_length`) sobre columnas JSONB y texto libre; prueba en `supabase/pruebas/pruebas_hardening_defensivo.sql`.
  - Suite adversaria sin red: `app/pruebas/prueba_seguridad_adversaria.js`.
- **Revisión de la configuración de Auth** (correo de confirmación, plantillas, límites de envío) hecha a mano en el panel, sin
  registro en el repo. **Decidido:** se revisa (Claude, con la herramienta de Supabase, solo lectura)
  antes de cada publicación a `prod`, y el resultado va en la lista de lanzamiento de esa publicación.
- La auditoría del 9 dic (14 pruebas) y su informe están fuera del repo, a propósito.
