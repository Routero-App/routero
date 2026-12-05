# Routero en Google Play y App Store — guía paso a paso

Para el dueño (Matías). Lenguaje sencillo. Fecha de esta guía: 21 nov 2026 (checklist actualizada el 23 nov). Meta: **18 dic 2026**.

> Nota, 26 nov 2026: las rutas de esta guía (`legal/`, `js/`, `pruebas/`, `app-nativa/`, `iconos/`) son relativas a `app/` (reorganización del repositorio del 26 nov: el mapa está en el `README.md` de la raíz); `codemagic.yaml` sigue en la raíz. Desde el 27 nov, `js/`, `css/`, `iconos/`, `sw.js` y las páginas `legal/*.html` publicadas viven en `app/public/` (la app es un proyecto Next.js; ver `LEEME.md`).

> **Resumen honesto (léalo primero)**
>
> 1. **Bloqueo A — Eliminar cuenta:** Routero NO tiene "Eliminar mi cuenta" dentro de la app. Apple (regla 5.1.1(v)) y Google lo exigen a toda app que deja crear cuentas. Sin esto, las dos tiendas pueden rechazar la app. Propuesta en la sección 8.
> 2. **Bloqueo B — Política de privacidad:** los documentos de `legal/` siguen en **borrador** (con `[PENDIENTE: …]`, sin responsable, sin plazos). Las dos tiendas piden una dirección web pública con la política final.
> 3. **Bloqueo C — appId:** el identificador `app.routero` (archivo `app-nativa/identidad.json`) es un valor de prueba. **No se puede cambiar después de la primera subida.** Decídalo ya (sección 3).
> 4. **Riesgo de fecha en Google Play:** una cuenta **personal** nueva debe correr una **prueba cerrada con mínimo 12 probadores durante 14 días seguidos** antes de pedir "Producción", y Google tarda hasta ~7 días en revisar esa solicitud. Si la prueba no empieza antes del ~1 dic, **Android en producción el 18 dic no está garantizado**. iOS sí es posible si la cuenta de Apple se aprueba pronto.
> 5. **Riesgo de rechazo en Apple (guía 4.2, "sitio web empaquetado")**: mediano. Ver sección 7.

---

## Checklist (actualizada 23 nov 2026) — en orden

Quién: **M** = Matías · **C** = Claude/Codex (técnico). `[x]` hecho · `[ ]` falta.

**A. Ya hecho en el repositorio (rama `revision-tiendas`)**

- [x] C — Capacitor 8.6.2 con versiones fijas; `appId` único en `identidad.json`; `targetSdk`/`compileSdk` 36 (Android 16, obligatorio para apps nuevas desde 31-ago-2026; ahora lo revisa `verificar.js --nativo`); iOS mínimo 15; Xcode/SDK iOS 26 (`xcode: latest` en Codemagic).
- [x] C — `codemagic.yaml`: flujos Android (AAB firmado con keystore de Codemagic, variables `CM_KEYSTORE_*`) e iOS (firma automática con llave de App Store Connect), sin secretos en el repositorio, con nombres concretos (ya sin `<MARCADORES>`) y aviso por correo al terminar Android.
- [x] C — Íconos y pantalla de arranque (todos los tamaños) desde el logo; gráficos de Google Play (`assets/play/icon-512.png`, `feature-1024x500.png`; `node scripts/generar-play.js`).
- [x] C — Textos de permisos de cámara/fotos de iOS ahora en inglés + español. **Bluetooth: no se declara a propósito** (ver sección 7).
- [x] C — Capturas inventadas en inglés (6 pantallas × 5 tamaños) en `app-nativa/capturas/` y su generador `app-nativa/scripts/capturas_tiendas.mts`.
- [x] C — Ficha de las tiendas en inglés y español, notas para el revisor, etiquetas de privacidad y Data safety: [`FICHA_TIENDAS.md`](FICHA_TIENDAS.md).
- [x] C — Eliminar cuenta dentro de la app (Configuración → Mi cuenta) y página pública `legal/eliminar-cuenta.html` (Apple 5.1.1(v), Google).

**B. Falta, en este orden**

1. [x] **DECIDED (Nov 23, 2026) — payments only on the website; native apps are "consumption only"** (sin precios ni botones de pago; la cuenta se compra fuera). Recomendado; evita IAP/Play Billing (Apple 3.1.1, 3.1.3(c); Google exige Play Billing para software de productividad empresarial). Ver `FICHA_TIENDAS.md`.
2. [ ] **M — Abrir la cuenta de Google Play (personal, USD 25) HOY** y **empezar la prueba cerrada: ≥ 12 probadores activos 14 días seguidos** antes de pedir Producción (+ hasta ~7 días de revisión). Es lo que más tarda (~3 semanas en total): sin empezar antes del ~1 dic, Android no sale el 18 dic.
3. [ ] **M — Abrir la cuenta de Apple Developer (individual, USD 99/año)**; verificación de identidad puede tardar varios días.
4. [ ] **M — Decidir el `appId` definitivo** (`app.routero` es provisional; no se cambia tras la primera subida) y avisarme para cambiarlo en `identidad.json` y `codemagic.yaml`.
5. [x] **M — Dominio `routerodispatch.com`** comprado (app en `app.routerodispatch.com`). Las URL de las fichas ya apuntan ahí; falta M: Site URL y Redirect URLs de Supabase (ver `DOMINIO.md`).
6. [ ] **M — Cuenta de Codemagic** y conectar el repositorio; subir el keystore Android (sec. 5) y la llave de App Store Connect (`.p8` + Key ID + Issuer ID) como integración; crear los grupos de variables. Plan gratuito de cuenta personal: ~500 min/mes en Mac M2 (cada compilación iOS gasta minutos; las pruebas con muchas compilaciones pueden agotarlos).
7. [ ] **M — Redirect URL de Supabase**: agregar `<appId>://**` (sec. 2).
8. [ ] **C + M — Primera compilación `android-aab`** y prueba en un teléfono Android real; subir el AAB a Prueba cerrada. **C + M — primera `ios-testflight`** y prueba en iPhone/iPad reales **con impresora Star real** (no probado todavía).
9. [ ] **M + C — Publicar la política de privacidad y términos finales**: hecho el 25 nov 2026 (`legal/config.json`: `publicado: true`, versión y vigencia 2026-11-25; recomendado: revisión de abogado NJ/NY/PA). Falta pasar `ROUTERO_PRODUCCION=1` en Codemagic.
10. [ ] **C — Desplegar la eliminación de cuenta en el servidor** (función Edge, secreto y cron: `ELIMINAR_CUENTA.md`) y probarla de punta a punta. Hasta entonces no declararla en las fichas.
11. [x] **C — Página de soporte pública**: `https://routerodispatch.com/contact/` (muestra `routero.support@gmail.com`).
12. [ ] **M — Crear la cuenta demo del revisor** (FICHA_TIENDAS.md, sec. 3) y escribir sus credenciales solo en App Store Connect y Play Console.
13. [ ] **M — Llenar App Store Connect y Play Console** con `FICHA_TIENDAS.md`, las capturas y los formularios de privacidad / Data safety / clasificación de contenido.
14. [~] **C + M — Capturas**: regeneradas el 23 nov, en inglés, sin avisos de datos de prueba (hecho). Pendiente opcional: tomarlas desde la app instalada en un teléfono real.
15. [ ] **M — Enviar iOS a revisión ≥ 10 días antes de la meta** (≤ 8 dic); **15 dic** solicitar Producción en Google Play si ya van 14 días.
16. [ ] **C — Mejoras nativas para 4.2** (sec. 7), al menos una antes de enviar a Apple.

**Pendientes técnicos vistos al revisar (no son de Matías)**

- La pantalla en inglés todavía muestra algunos textos en español: "7 presentaciones" (catálogo y punto de venta), "8 activos" (clientes), "0 cotizaciones" (ventas), "Zones for the day: ninguna" (entregas), el botón "COBRAR" del punto de venta en iPad. Salen en las capturas. Son de `js/` (otra revisión está allí; no los toqué).
- El material de prueba (`LP.datos.cargarDemo`) vive solo en el dispositivo: el revisor no lo ve si entra desde otro teléfono (ver `FICHA_TIENDAS.md`, sec. 3).

---

## 1. Qué se preparó en el repositorio

| Qué                                                                          | Dónde                                                                |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Envoltorio Capacitor 8.6.2 (versiones fijas)                                 | `app-nativa/package.json` + `package-lock.json`                      |
| Identificador y nombre de la app (**un solo lugar**)                         | `app-nativa/identidad.json`                                          |
| Configuración de Capacitor                                                   | `app-nativa/capacitor.config.js` (`webDir: www`)                     |
| Copia de la web a `www/` (sin `sw.js`)                                       | `app-nativa/scripts/preparar-web.js` (`npm run web`)                 |
| Íconos y pantalla de arranque (todos los tamaños) desde `iconos/routero.svg` | `app-nativa/scripts/generar-recursos.js` + `app-nativa/assets/*.png` |
| Ajustes de Android/iOS (enlaces, permisos, firma, versión)                   | `app-nativa/scripts/preparar-nativo.js`                              |
| Comprobaciones sin SDKs                                                      | `app-nativa/scripts/verificar.js` y `pruebas/prueba_nativo.js`       |
| Compilación en la nube                                                       | `codemagic.yaml` (raíz)                                              |
| Puente web ↔ app (solo actúa dentro de la app)                               | `js/17-nativo.js`                                                    |

Las carpetas `android/` e `ios/` **no se guardan en el repositorio**: Codemagic las crea cada vez con `npx cap add …` y `preparar-nativo.js` les pone los ajustes. Así el `appId` está en un solo archivo. Comprobé que `npx cap add android` y `npx cap add ios` funcionan **sin** Android Studio ni Xcode (solo generan archivos); compilar sí necesita los SDKs, y eso lo hace Codemagic.

Comandos (desde `app-nativa/`, con Node 22): `npm ci` → `npm run web` → `npx cap add android` / `npx cap add ios` → `node scripts/generar-recursos.js --nativo` → `node scripts/preparar-nativo.js` → `npx cap sync`. Es exactamente lo que hace `codemagic.yaml`.

## 2. Qué pasa dentro de la app (decisiones técnicas)

**Inicio de sesión (Supabase) y correos.** La app corre en `https://localhost` (Android) y `capacitor://localhost` (iOS). Un enlace de correo no puede apuntar ahí, así que dentro de la app el enlace de "recuperar contraseña" y "confirmar correo" apunta a un **esquema propio: `app.routero://auth`** (es el `appId`). Se eligió esquema propio y no "enlaces universales / App Links" porque estos últimos necesitan datos que solo existen después de la primera subida (Team ID de Apple, huella SHA-256 de la llave de Google Play) y un archivo en el sitio web; se puede mejorar en una segunda versión. Desventaja del esquema propio: si abre el correo en una computadora, el enlace no abre nada (use el teléfono). **Obligatorio en Supabase** (Authentication → URL Configuration → Redirect URLs): agregar `app.routero://**` (con su appId real) al proyecto de Supabase que use la app. Sin eso, Supabase manda al usuario a la web.
Las invitaciones ya no usan código ni enlace: la persona invitada inicia sesión con el correo invitado y la invitación le aparece sola en la app (no hay ruta `invitacion` en el esquema propio).

**Service worker.** Dentro de la app los archivos ya viajan en el paquete; un service worker solo guardaría copias viejas después de actualizar. Por eso: `www/` no incluye `sw.js`, `js/99-arranque.js` no lo registra si es la app, y `17-nativo.js` borra cualquier service worker y caché que quede de una versión anterior. En la web/PWA todo sigue igual (se subió `VERSION` de `sw.js` a `routero-v1.5.3-nativa` y se agregó `js/17-nativo.js` a su lista).

**Arranque sin internet.** La app abre sin red (los archivos están dentro). Los datos viven en IndexedDB del teléfono y se sincronizan con Supabase cuando hay red. El **primer** inicio de sesión sí necesita internet. A probar en equipos reales: que iOS no borre datos locales de la app (hay que probar con la sincronización apagada y teléfono con poco espacio).

**Impresión Star (PassPRNT).** Funciona igual que en el iPad: `js/recibo.js` abre `starpassprnt://v1/print/nopreview?…`. La app de Star debe estar instalada en el mismo teléfono (en Star su manual de Android usa el mismo esquema `starpassprnt`). Cambio: el parámetro `back` (regreso) ahora es `app.routero://imprimir?lp_doc=…` porque `capacitor://localhost` no lo puede abrir otra app. `preparar-nativo.js` agrega `LSApplicationQueriesSchemes = starpassprnt` en iOS y `<queries>` en Android. **A probar con impresora real** (no pude): que el regreso muestre "Impreso ✓".
**Límite conocido:** las hojas carta de ruta/carga (`window.print()` dentro de un iframe) **probablemente no funcionan** dentro del WebView de iOS/Android. Los recibos ya no dependen de eso: ver "System printing" abajo. Para la revisión de Apple, la vista previa del recibo sí funciona sin impresora.

**System printing (added 23 Nov 2026, branch `system-printing`).** Second print method next to Star PassPRNT, chosen per device in Settings → Printer → "How to print" (stored in `localStorage` key `routero:impresion`, never synced; with nothing saved the device keeps the old company setting, so PassPRNT stays the default). Paper: 58 mm or 80 mm thermal roll, or US Letter (Star PassPRNT keeps its 3″ / 4″ setting). Code: `js/12-impresion-sistema.js` + `paginaSistema()` in `js/recibo.js`.

- **Web / PWA:** the receipt (with the company logo when "logo on receipt" is on) is injected into the page with a print stylesheet that hides the app and sizes the page to the paper, then `window.print()` opens the browser / AirPrint dialog. No iframe, no inline script (CSP `script-src 'self'` holds; checked by `pruebas/e2e_impresion_sistema.py` and `pruebas/e2e_csp.py`).
- **Native app:** plugin **`@capgo/capacitor-printer` 8.1.11** (MPL-2.0, Capacitor 8, iOS 15+ with SPM, Android minSdk 24; https://github.com/Cap-go/capacitor-printer, docs https://capgo.app/docs/plugins/printer/getting-started/). `Printer.printWebView()` prints the app's own web view with the same print stylesheet: `UIPrintInteractionController` (AirPrint) on iOS, `PrintManager` (Android print framework / print-service plugins) on Android; it resolves when the print sheet closes, then the receipt is removed. If it fails, `Printer.printHtml()` gets a standalone copy (iOS renders it with `UIMarkupTextPrintFormatter`, Android with an off-screen WebView). The plugin declares **no permissions** (no Bluetooth). Chosen over `@capawesome-team/capacitor-printer` (paid Insiders licence) and `@bcyesil/capacitor-plugin-printer` (old, not on Capacitor 8). `scripts/verificar.js` checks the exact version and lock file and, with `--nativo`, that `cap sync` linked it on Android and iOS and that no Bluetooth permission slipped in.
- **To test on real devices (not done, no hardware here):** (1) iPhone/iPad: AirPrint sheet opens, preview shows only the receipt (not the app screen), the logo prints, 58/80 mm/Letter look right; iOS chooses the paper from the printer, so `@page` sizes may be ignored on thermal AirPrint printers. (2) Android: the print dialog opens with the receipt; pick the paper size in the dialog. (3) The pilot's **Woosim WSP-i350** (80 mm, Bluetooth): it is not an AirPrint printer as far as we know, so on iOS it will not appear in the AirPrint list; on Android it needs a print-service app that exposes it to the Android print framework (e.g. the manufacturer's, if any). Direct Bluetooth printing stays out of scope until Woosim answers about its SDK/MFi. (4) The Star PassPRNT flow must still print and return "Printed ✓".

**Cámara y fotos.** La app usa `<input type="file" accept="image/*">` (fotos de productos y logo). iOS exige textos de permiso: se agregan `NSCameraUsageDescription` y `NSPhotoLibraryUsageDescription` (en español). Android no necesita declarar permiso de cámara con este tipo de selector (la foto se elige con el selector del sistema; si quiere botón directo de cámara habría que usar el plugin `@capacitor/camera`). No se pide ubicación ni micrófono.

**Otros ajustes:** `allowBackup="false"` en Android (la sesión no se copia a la nube de Google), `ITSAppUsesNonExemptEncryption=false` en iOS (solo se usa HTTPS normal; evita la pregunta de exportación en cada subida), objetivo Android API 36 (lo que Google exige a apps nuevas desde el 31 ago 2026) e iOS mínimo 15.

## 3. Decidir el appId (hoy)

Abra `app-nativa/identidad.json`. Ejemplos válidos: `app.routero`, `com.sunombre.routero`. Reglas: minúsculas, números y puntos; mínimo dos partes; cada parte empieza con letra. **No necesita ser un dominio que usted posea**, pero conviene que sea suyo y serio. Cambie también `bundle_identifier` en `codemagic.yaml` (el script `verificar.js` y el test avisan si no coinciden). Si cambia el appId, también debe cambiar el `Redirect URL` de Supabase (`<appId>://**`). Después de subir el primer archivo a cualquiera de las dos tiendas, ya **no se puede cambiar**.

## 4. Cuentas personales (individuales)

**Apple Developer Program (individual)** — USD 99 al año.

1. Apple ID propio con verificación en dos pasos.
2. Inscribirse en developer.apple.com/programs (o con la app "Apple Developer" en un iPhone/iPad). Pide datos personales y verificación de identidad; **puede tardar varios días**.
3. El nombre que verá la gente en la App Store como vendedor será **su nombre personal**. Apple no deja que una persona publique apps de sectores muy regulados (bancos, salud, cripto, etc.; guía 5.1.1(ix)); Routero (ventas y reparto) no es de esos.
4. Cuando la cuenta esté activa: en App Store Connect → Apps → **+ Nueva app** (nombre, idioma principal, el Bundle ID = su `appId`, SKU cualquiera).

**Google Play Console (personal)** — pago único de USD 25.

1. Crear la cuenta en play.google.com/console como **persona**. Pide verificar identidad (documento) y dirección, y verificar teléfono/dispositivo.
2. **Requisito para cuentas personales nuevas** (creadas después del 13 nov 2023): prueba cerrada con **al menos 12 probadores que permanezcan inscritos 14 días seguidos**; luego "Solicitar acceso a producción" (sección Panel); Google responde normalmente en 7 días o menos. Si algún probador se sale antes de 14 días, no cuenta.
3. Crear la app (Todas las apps → Crear app). El nombre del paquete sale del primer AAB que suba (= su `appId`).

## 5. Codemagic: qué necesita

1. Cuenta en codemagic.io y conectar el repositorio de GitHub. Elegir "codemagic.yaml" como configuración (el archivo ya está en la raíz). Revise el plan: las máquinas Mac consumen minutos con límite/costo (no verifiqué la tarifa actual).
2. **Llave de subida Android (keystore).** En una computadora con Java (JDK) instalado:
   ```
   keytool -genkeypair -v -keystore routero-upload.jks -alias routero-upload -keyalg RSA -keysize 2048 -validity 10000
   ```
   Le pedirá dos contraseñas y datos. **Guarde el archivo y las contraseñas en un gestor de contraseñas y en un respaldo. NUNCA en el repositorio.** En Codemagic: Team settings → Code signing identities → Android keystores → subirlo. Ponga como nombre de referencia `routero_upload_keystore` (o cambie el nombre en `codemagic.yaml`). En Play Console active "Play App Signing" cuando se lo ofrezca: Google guarda la llave final y esta es solo la de subida.
3. **Llave de App Store Connect (API).** App Store Connect → Usuarios y acceso → Integraciones → API de App Store Connect → Generar llave, rol **App Manager**. Descargue el `.p8` (**solo se puede descargar una vez**) y anote el _Key ID_ y el _Issuer ID_. En Codemagic: Team integrations → Developer Portal → Manage keys → subirla con un nombre; ese nombre va en `codemagic.yaml` en `integrations: app_store_connect:` (hoy `<NOMBRE_LLAVE_APP_STORE_CONNECT>`). Puede que con cuenta individual solo el titular de la cuenta vea esta opción; verifíquelo.
4. **Grupos de variables** (Codemagic → Environment variables), todos marcados Secure; los nombres están en `codemagic.yaml` y se pueden cambiar:
   - `routero_android` (debe definir `ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY`: la URL del proyecto Supabase de Routero y su clave _publishable_; sin ellas el build de la app falla; más adelante `GOOGLE_PLAY_SERVICE_ACCOUNT_CREDENTIALS` con el JSON de la cuenta de servicio de Google si activa la subida automática).
   - `routero_ios` (debe definir también `ROUTERO_SUPABASE_URL` y `ROUTERO_SUPABASE_KEY`).
   - Variable normal `ROUTERO_PRODUCCION`: `0` mientras prueba; **`1` cuando vaya a enviar a revisión** (detiene la compilación si el texto legal sigue en borrador o si la semilla lleva clientes reales).
5. **Firma de iOS automática:** con la llave de App Store Connect, Codemagic crea solo el certificado y el perfil (`ios_signing: distribution_type: app_store`). Primero registre el Bundle ID (Apple: Certificates, Identifiers & Profiles → Identifiers) o deje que Codemagic lo cree.
6. **Primera subida a Google Play:** el primer AAB **se sube a mano** en Play Console (Pruebas cerradas → Crear versión). Después se puede activar el bloque `publishing: google_play` (comentado en `codemagic.yaml`; hace falta una cuenta de servicio de Google Cloud invitada en Play Console con permiso de publicar versiones; deje `submit_as_draft: true` mientras la app no esté publicada).
7. Ejecutar "Start new build" → workflow `android-aab` (descargue el `.aab` de Artifacts) y `ios-testflight` (sube a TestFlight solo). Las compilaciones son **manuales** (no se disparan solas).

## 6. Fichas de las tiendas — lo que hay que preparar (el texto ya escrito está en [`FICHA_TIENDAS.md`](FICHA_TIENDAS.md))

Tamaños y límites de memoria: **verifíquelos en el formulario al subir**, cambian.

- **Común:** nombre (Routero), descripción corta y larga en español (y en inglés si va a NJ/NY/PA: `legal/config.json` lista esos mercados), categoría _Negocios/Business_, correo de soporte, **URL de política de privacidad** (pública, final), capturas de pantalla (teléfono y tableta/iPad; ya existen capturas en `pruebas/capturas/` tras correr `e2e.py`, pero son de la versión web; conviene tomar capturas reales en la app), ícono (ya generado), clasificación de edad (cuenta comercial solo para mayores de 18).
- **Google Play extra:** imagen destacada de 1024×500, cuestionario de clasificación de contenido, "Público objetivo" (18+, no para niños), declaración de anuncios (no hay), **"Acceso a la app"** con la cuenta de prueba (sección 9), formulario **Seguridad de los datos**.
- **Apple extra:** subtítulo, palabras clave, URL de soporte, derechos de autor, **"Privacidad de la app"** (etiquetas), notas de revisión con cuenta de prueba, capturas de iPhone y de iPad (la app soporta iPad).

**Respuestas sugeridas de privacidad** (según lo que Routero realmente recoge; confirme con su criterio y con el texto legal final):

| Dato                                                                                                                    | ¿Se recoge?                                  | Para qué                  | Notas                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Correo electrónico                                                                                                      | Sí                                           | Cuenta e inicio de sesión | Supabase Auth                                                                                                                   |
| Nombre visible (opcional), ID de usuario, empresa y perfil                                                              | Sí                                           | Cuenta y permisos         |                                                                                                                                 |
| Datos del negocio: clientes (nombre, dirección, teléfono), pedidos, ventas, abonos, rutas, firmas de entrega (opcional) | Sí                                           | Función principal         | Son datos del negocio del usuario; Routero es proveedor del servicio                                                            |
| Fotos (productos, logo)                                                                                                 | Sí, solo las que el usuario elige            | Función principal         | Storage privado de Supabase                                                                                                     |
| Pagos con tarjeta / datos financieros de pago                                                                           | No (los cobros se registran, no se procesan) | —                         | `pagosHabilitados: false`. Si más adelante vende suscripciones dentro de la app, Apple exigirá su sistema de compras (guía 3.1) |
| Ubicación, contactos, micrófono, salud                                                                                  | No                                           |                           |                                                                                                                                 |
| Anuncios / analítica / seguimiento                                                                                      | No                                           |                           | `analiticaHabilitada` y `publicidadHabilitada` en falso. En Apple: **no rastrea**                                               |
| Datos técnicos (IP)                                                                                                     | En servidores (Cloudflare, Supabase)         | Seguridad                 |                                                                                                                                 |
| Cifrado en tránsito: sí (HTTPS). Eliminación: hoy **no hay** (Bloqueo A).                                               |

## 7. Apple 4.2 — "sitio web empaquetado": el riesgo y cómo se reduce

**Riesgo: mediano.** La guía 4.2 pide que la app sea algo más que "un sitio web empaquetado"; Apple rechaza con frecuencia envoltorios de WebView sin funciones propias. A favor de Routero: es una **herramienta de trabajo** con valor real fuera del navegador. En contra: casi todo es web dentro de un WebView y los únicos plugins de Capacitor son `app`, `splash-screen` y `status-bar`.

**Qué tiene hoy (comprobado en el código):**

1. Funciona **sin internet** después del primer inicio de sesión: los archivos viajan dentro del paquete (sin service worker en la app) y los datos viven en IndexedDB del dispositivo con cola de sincronización por entidad y conflictos (`js/01-almacen.js`, `js/04-sync-entidad.js`).
2. **Impresión térmica Bluetooth** en impresoras Star Micronics vía la app Star PassPRNT (`starpassprnt://`), con regreso a la app por esquema propio `<appId>://imprimir` y detección de que está instalada (`LSApplicationQueriesSchemes` / `<queries>`).
3. **Esquema de enlaces propio** (`<appId>://`) para volver desde el correo de recuperación/confirmación de Supabase y desde Star (`js/17-nativo.js`).
4. Selector de **cámara / fotos** del sistema para fotos de productos y logo; firma de entrega en pantalla táctil.
5. Perfiles y permisos por rol con seguridad en el servidor; multiempresa; inglés/español; pantalla de arranque y diseño propio para teléfono y iPad (barra inferior en teléfono, menú lateral en iPad).

**Qué propongo agregar (sin implementarlo aquí):** ordenadas por valor/esfuerzo.

- Pequeñas (1–2 días cada una, con plugin oficial de Capacitor): **compartir recibo** como PDF/imagen con la hoja de compartir del sistema (`@capacitor/share` + `@capacitor/filesystem`); **háptica** al agregar al ticket y al cobrar (`@capacitor/haptics`); **llamar / abrir mapa / WhatsApp** al cliente con acciones nativas; **bloqueo con Face ID / huella** al abrir la app (plugin comunitario de biometría).
- Medianas: **escáner de código de barras / SKU con la cámara** en el punto de venta e inventario (ML Kit); **notificaciones locales** con las entregas del día; **impresión AirPrint / Android Print** de hojas carta (los recibos ya la tienen: "System printing", sec. 2; las hojas carta de ruta/carga todavía usan `window.print()` en un iframe).
- Grandes (no recomendado antes del 18 dic): **plugin Bluetooth propio** para imprimir sin Star PassPRNT (Star SDK); widgets; modo chofer con ubicación en segundo plano.
  Con 2–3 de las pequeñas + notas de revisión claras, el riesgo baja a **bajo-mediano**. Enviar **temprano** para poder reaccionar a un rechazo.

**Sobre los permisos de Bluetooth:** a propósito **no** se agregan `NSBluetoothAlwaysUsageDescription` (iOS) ni `BLUETOOTH_CONNECT` / `BLUETOOTH_SCAN` (Android): la app no usa Bluetooth, lo usa Star PassPRNT. Declarar permisos que no se usan es motivo de preguntas en la revisión. Si en el futuro se agrega un plugin Bluetooth propio, hay que agregarlos (Android 12+: con `neverForLocation`). En las notas del revisor se aclara.

**Pagos (Apple 3.1.1 / 3.1.3(c), Google Play Billing):** DECIDED: "consumption only" — payments only on the website, no Apple/Google commissions (see `FICHA_TIENDAS.md`).

## 8. Eliminar cuenta: implementación y activación

Preparado en la web/app: Configuración → Mi cuenta, acceso desde Mi sesión para cualquier perfil y página pública `legal/eliminar-cuenta.html` sin instalar. Cuenta/empresa tienen confirmaciones separadas y el servidor protege el último gestor.

**El bloqueo sigue abierto hasta activar y verificar el servidor.** El esquema (la sección "Account and company deletion" de `supabase/migrations/20261125000500_routero_esquema.sql`) se aplica por GitHub, pero la función Edge, secreto/cron y política de retención aprobada requieren despliegue: lea [ELIMINAR_CUENTA.md](../public/js/ELIMINAR_CUENTA.md). No basta con que aparezca el botón.

Para Google Play, enlace web: https://app.routerodispatch.com/legal/eliminar-cuenta.html . Complete la política de privacidad y el ciclo de respaldos; pruebe también el flujo en un dispositivo antes de enviar a revisión.

## 9. Cuenta de demostración para los revisores

Apple (guía 2.1(a)) pide una cuenta de prueba activa o un modo demo completo, y que el servidor esté encendido. Google pide lo mismo en "Acceso a la app". Prepare:

- Un correo real dedicado (por ejemplo `revision@…`) con contraseña **sin** verificación en dos pasos, perfil dueño, **ya confirmado**, y una empresa de demostración con datos (use una de las plantillas de empresa nueva).
- No la borre ni cambie la contraseña mientras haya revisión. Escriba las credenciales **solo** en App Store Connect (Notas de revisión) y Play Console (Acceso a la app), no en el repositorio.
- Nota para Apple: "No hace falta impresora; la vista previa del recibo muestra el resultado. La impresión usa la app gratuita Star PassPRNT con impresoras Star Micronics por Bluetooth. La app funciona sin internet después del primer inicio de sesión."

## 10. Calendario hacia el 18 dic 2026 (hoy 21 nov)

| Fecha límite | Tarea                                                                                                                                                            | Quién           |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 21–24 nov    | Decidir appId (sec. 3). Abrir cuenta de Apple **y** de Google Play (identidad, pago). Crear cuenta de Codemagic                                                  | Matías          |
| 24–27 nov    | Redirect URL de Supabase. Keystore Android. Primera compilación `android-aab` en Codemagic y prueba en un teléfono Android                                       | Matías + Claude |
| **≤ 30 nov** | Subir el primer AAB a **Prueba cerrada**; conseguir **12 probadores** (correos de Gmail) que acepten y **no se salgan 14 días**                                  | Matías          |
| 1 dic        | Llave de App Store Connect; primera `ios-testflight`; probar en iPhone/iPad real con impresora Star                                                              | Matías          |
| **≤ 3 dic**  | Eliminar cuenta (sec. 8) hecho y en producción                                                                                                                   | Desarrollo      |
| **≤ 5 dic**  | Política de privacidad y términos **finales** publicados (`legal/config.json`: `publicado: true`, responsable, correo, plazos…) y `ROUTERO_PRODUCCION=1` pasando | Matías + legal  |
| 5–8 dic      | Fichas completas, capturas reales, formularios de privacidad, cuenta de demostración                                                                             | Matías          |
| **≤ 8 dic**  | **Enviar iOS a revisión** (margen para un rechazo)                                                                                                               | Matías          |
| 8–12 dic     | Responder a Apple; salida a App Store                                                                                                                            |                 |
| **15 dic**   | Si la prueba cerrada cumplió 14 días: **solicitar producción** en Google Play                                                                                    | Matías          |
| 15–22 dic    | Revisión de Google (hasta ~7 días): **puede pasar del 18 dic**                                                                                                   | Google          |
| 18 dic       | Meta: iOS publicado; Android depende de Google                                                                                                                   |                 |

Si la prueba cerrada no empieza el 1 dic, mueva la meta de Android a enero y avise a La Popular que, mientras tanto, usen la web/PWA.

## 11. Fuentes consultadas (nov 2026)

- Capacitor 8: requisitos — https://capacitorjs.com/docs/getting-started/environment-setup (Node 22+, Xcode 26+, Android Studio 2025.2.1+, SPM por omisión) · configuración — https://capacitorjs.com/docs/config (esquemas locales, `server.url` no es para producción, `appId`). La página de _deep links_ no cargó; el diseño del esquema propio se basa en el plugin `@capacitor/app` (`appUrlOpen`, `getLaunchUrl`) y se probó solo con pruebas de Node, no en un teléfono.
- Codemagic — https://docs.codemagic.io/yaml-code-signing/signing-ios/ · https://docs.codemagic.io/yaml-quick-start/first-signed-build/ · https://docs.codemagic.io/yaml-publishing/app-store-connect/ (llave con rol App Manager, `submit_to_testflight`, `android_signing`, `google_play` con `track: internal`). La guía de Capacitor de Codemagic no cargó.
- Google Play — requisitos de prueba para cuentas personales: https://support.google.com/googleplay/android-developer/answer/14151465 · nivel de API objetivo: https://support.google.com/googleplay/android-developer/answer/11926878 · eliminación de cuenta: https://support.google.com/googleplay/android-developer/answer/13327111
- Apple — Normas de revisión (4.2, 5.1.1(i), 5.1.1(v), 5.1.1(ix), 2.1(a), 5.1.2): https://developer.apple.com/app-store/review/guidelines/ · Xcode 26 obligatorio desde 28 abr 2026: https://developer.apple.com/news/upcoming-requirements/?id=04282026a
- Star PassPRNT (Android, esquema `starpassprnt` y parámetro `back`): https://star-m.jp/products/s_print/sdk/passprnt/manual/android/en/data_specifications.html
- **No verificado en documentación oficial:** precio/tiempo de alta de Apple ($99; varios días), tarifas de Codemagic, tamaños exactos de capturas, que `window.print()` no funcione en los WebView, y el comportamiento exacto de Capacitor al abrir `starpassprnt://` (se espera que abra la otra app; probar).
