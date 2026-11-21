# Routero en Google Play y App Store — guía paso a paso

Para el dueño (Matías). Lenguaje sencillo. Fecha de esta guía: 21 nov 2026. Meta: **18 dic 2026**.

> **Resumen honesto (léalo primero)**
> 1. **Bloqueo A — Eliminar cuenta:** Routero NO tiene "Eliminar mi cuenta" dentro de la app. Apple (regla 5.1.1(v)) y Google lo exigen a toda app que deja crear cuentas. Sin esto, las dos tiendas pueden rechazar la app. Propuesta en la sección 8.
> 2. **Bloqueo B — Política de privacidad:** los documentos de `legal/` siguen en **borrador** (con `[PENDIENTE: …]`, sin responsable, sin plazos). Las dos tiendas piden una dirección web pública con la política final.
> 3. **Bloqueo C — appId:** el identificador `app.routero` (archivo `app-nativa/identidad.json`) es un valor de prueba. **No se puede cambiar después de la primera subida.** Decídalo ya (sección 3).
> 4. **Riesgo de fecha en Google Play:** una cuenta **personal** nueva debe correr una **prueba cerrada con mínimo 12 probadores durante 14 días seguidos** antes de pedir "Producción", y Google tarda hasta ~7 días en revisar esa solicitud. Si la prueba no empieza antes del ~1 dic, **Android en producción el 18 dic no está garantizado**. iOS sí es posible si la cuenta de Apple se aprueba pronto.
> 5. **Riesgo de rechazo en Apple (guía 4.2, "sitio web empaquetado")**: mediano. Ver sección 7.

---

## 1. Qué se preparó en el repositorio

| Qué | Dónde |
|---|---|
| Envoltorio Capacitor 8.6.2 (versiones fijas) | `app-nativa/package.json` + `package-lock.json` |
| Identificador y nombre de la app (**un solo lugar**) | `app-nativa/identidad.json` |
| Configuración de Capacitor | `app-nativa/capacitor.config.js` (`webDir: www`) |
| Copia de la web a `www/` (sin `sw.js`) | `app-nativa/scripts/preparar-web.js` (`npm run web`) |
| Íconos y pantalla de arranque (todos los tamaños) desde `iconos/routero.svg` | `app-nativa/scripts/generar-recursos.js` + `app-nativa/assets/*.png` |
| Ajustes de Android/iOS (enlaces, permisos, firma, versión) | `app-nativa/scripts/preparar-nativo.js` |
| Comprobaciones sin SDKs | `app-nativa/scripts/verificar.js` y `pruebas/prueba_nativo.js` |
| Compilación en la nube | `codemagic.yaml` (raíz) |
| Puente web ↔ app (solo actúa dentro de la app) | `js/17-nativo.js` |

Las carpetas `android/` e `ios/` **no se guardan en el repositorio**: Codemagic las crea cada vez con `npx cap add …` y `preparar-nativo.js` les pone los ajustes. Así el `appId` está en un solo archivo. Comprobé que `npx cap add android` y `npx cap add ios` funcionan **sin** Android Studio ni Xcode (solo generan archivos); compilar sí necesita los SDKs, y eso lo hace Codemagic.

Comandos (desde `app-nativa/`, con Node 22): `npm ci` → `npm run web` → `npx cap add android` / `npx cap add ios` → `node scripts/generar-recursos.js --nativo` → `node scripts/preparar-nativo.js` → `npx cap sync`. Es exactamente lo que hace `codemagic.yaml`.

## 2. Qué pasa dentro de la app (decisiones técnicas)

**Inicio de sesión (Supabase) y correos.** La app corre en `https://localhost` (Android) y `capacitor://localhost` (iOS). Un enlace de correo no puede apuntar ahí, así que dentro de la app el enlace de "recuperar contraseña" y "confirmar correo" apunta a un **esquema propio: `app.routero://auth`** (es el `appId`). Se eligió esquema propio y no "enlaces universales / App Links" porque estos últimos necesitan datos que solo existen después de la primera subida (Team ID de Apple, huella SHA-256 de la llave de Google Play) y un archivo en el sitio web; se puede mejorar en una segunda versión. Desventaja del esquema propio: si abre el correo en una computadora, el enlace no abre nada (use el teléfono). **Obligatorio en Supabase** (Authentication → URL Configuration → Redirect URLs): agregar `app.routero://**` (con su appId real) al proyecto de Supabase que use la app. Sin eso, Supabase manda al usuario a la web.
Las invitaciones siguen siendo por **código** (se escribe en la app) o por el enlace web que ya existe.

**Service worker.** Dentro de la app los archivos ya viajan en el paquete; un service worker solo guardaría copias viejas después de actualizar. Por eso: `www/` no incluye `sw.js`, `js/99-arranque.js` no lo registra si es la app, y `17-nativo.js` borra cualquier service worker y caché que quede de una versión anterior. En la web/PWA todo sigue igual (se subió `VERSION` de `sw.js` a `routero-v1.5.3-nativa` y se agregó `js/17-nativo.js` a su lista).

**Arranque sin internet.** La app abre sin red (los archivos están dentro). Los datos viven en IndexedDB del teléfono y se sincronizan con Supabase cuando hay red. El **primer** inicio de sesión sí necesita internet. A probar en equipos reales: que iOS no borre datos locales de la app (hay que probar con la sincronización apagada y teléfono con poco espacio).

**Impresión Star (PassPRNT).** Funciona igual que en el iPad: `js/recibo.js` abre `starpassprnt://v1/print/nopreview?…`. La app de Star debe estar instalada en el mismo teléfono (en Star su manual de Android usa el mismo esquema `starpassprnt`). Cambio: el parámetro `back` (regreso) ahora es `app.routero://imprimir?lp_doc=…` porque `capacitor://localhost` no lo puede abrir otra app. `preparar-nativo.js` agrega `LSApplicationQueriesSchemes = starpassprnt` en iOS y `<queries>` en Android. **A probar con impresora real** (no pude): que el regreso muestre "Impreso ✓".
**Límite conocido:** "Imprimir desde el navegador" y las hojas carta (`window.print()` dentro de un iframe) **probablemente no funcionan** dentro del WebView de iOS/Android. Hay que probarlo; si no funciona, hará falta un plugin de impresión (no elegido todavía) o ocultar esas opciones en la app. Para la revisión de Apple, la vista previa del recibo sí funciona sin impresora.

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
3. **Llave de App Store Connect (API).** App Store Connect → Usuarios y acceso → Integraciones → API de App Store Connect → Generar llave, rol **App Manager**. Descargue el `.p8` (**solo se puede descargar una vez**) y anote el *Key ID* y el *Issuer ID*. En Codemagic: Team integrations → Developer Portal → Manage keys → subirla con un nombre; ese nombre va en `codemagic.yaml` en `integrations: app_store_connect:` (hoy `<NOMBRE_LLAVE_APP_STORE_CONNECT>`). Puede que con cuenta individual solo el titular de la cuenta vea esta opción; verifíquelo.
4. **Grupos de variables** (Codemagic → Environment variables), todos marcados Secure; los nombres están en `codemagic.yaml` y se pueden cambiar:
   - `routero_android` (hoy vacío; más adelante `GOOGLE_PLAY_SERVICE_ACCOUNT_CREDENTIALS` con el JSON de la cuenta de servicio de Google si activa la subida automática).
   - `routero_ios` (hoy vacío).
   - Variable normal `ROUTERO_PRODUCCION`: `0` mientras prueba; **`1` cuando vaya a enviar a revisión** (detiene la compilación si el texto legal sigue en borrador o si la semilla lleva clientes reales).
5. **Firma de iOS automática:** con la llave de App Store Connect, Codemagic crea solo el certificado y el perfil (`ios_signing: distribution_type: app_store`). Primero registre el Bundle ID (Apple: Certificates, Identifiers & Profiles → Identifiers) o deje que Codemagic lo cree.
6. **Primera subida a Google Play:** el primer AAB **se sube a mano** en Play Console (Pruebas cerradas → Crear versión). Después se puede activar el bloque `publishing: google_play` (comentado en `codemagic.yaml`; hace falta una cuenta de servicio de Google Cloud invitada en Play Console con permiso de publicar versiones; deje `submit_as_draft: true` mientras la app no esté publicada).
7. Ejecutar "Start new build" → workflow `android-aab` (descargue el `.aab` de Artifacts) y `ios-testflight` (sube a TestFlight solo). Las compilaciones son **manuales** (no se disparan solas).

## 6. Fichas de las tiendas — lo que hay que preparar

Tamaños y límites de memoria: **verifíquelos en el formulario al subir**, cambian.
- **Común:** nombre (Routero), descripción corta y larga en español (y en inglés si va a NJ/NY/PA: `legal/config.json` lista esos mercados), categoría *Negocios/Business*, correo de soporte, **URL de política de privacidad** (pública, final), capturas de pantalla (teléfono y tableta/iPad; ya existen capturas en `pruebas/capturas/` tras correr `e2e.py`, pero son de la versión web; conviene tomar capturas reales en la app), ícono (ya generado), clasificación de edad (cuenta comercial solo para mayores de 18).
- **Google Play extra:** imagen destacada de 1024×500, cuestionario de clasificación de contenido, "Público objetivo" (18+, no para niños), declaración de anuncios (no hay), **"Acceso a la app"** con la cuenta de prueba (sección 9), formulario **Seguridad de los datos**.
- **Apple extra:** subtítulo, palabras clave, URL de soporte, derechos de autor, **"Privacidad de la app"** (etiquetas), notas de revisión con cuenta de prueba, capturas de iPhone y de iPad (la app soporta iPad).

**Respuestas sugeridas de privacidad** (según lo que Routero realmente recoge; confirme con su criterio y con el texto legal final):
| Dato | ¿Se recoge? | Para qué | Notas |
|---|---|---|---|
| Correo electrónico | Sí | Cuenta e inicio de sesión | Supabase Auth |
| Nombre visible (opcional), ID de usuario, empresa y perfil | Sí | Cuenta y permisos | |
| Datos del negocio: clientes (nombre, dirección, teléfono), pedidos, ventas, abonos, rutas, firmas de entrega (opcional) | Sí | Función principal | Son datos del negocio del usuario; Routero es proveedor del servicio |
| Fotos (productos, logo) | Sí, solo las que el usuario elige | Función principal | Storage privado de Supabase |
| Pagos con tarjeta / datos financieros de pago | No (los cobros se registran, no se procesan) | — | `pagosHabilitados: false`. Si más adelante vende suscripciones dentro de la app, Apple exigirá su sistema de compras (guía 3.1) |
| Ubicación, contactos, micrófono, salud | No | | |
| Anuncios / analítica / seguimiento | No | | `analiticaHabilitada` y `publicidadHabilitada` en falso. En Apple: **no rastrea** |
| Datos técnicos (IP) | En servidores (Netlify, Supabase) | Seguridad | |
Cifrado en tránsito: sí (HTTPS). Eliminación: hoy **no hay** (Bloqueo A).

## 7. Apple 4.2 — "sitio web empaquetado": el riesgo y cómo se reduce

La guía 4.2 dice que la app debe tener funciones, contenido y diseño que la hagan algo más que "un sitio web empaquetado". Routero ayuda porque es una **herramienta de trabajo** con: funcionamiento **sin internet** (base de datos local y cola de sincronización), **impresión en impresoras térmicas Bluetooth** vía Star PassPRNT, fotos con cámara/biblioteca, regreso desde otras apps (enlaces propios), perfiles y permisos por rol, pantalla de arranque y diseño propio para teléfono/iPad. Lo que **todavía es débil**: casi todo es web dentro de un WebView. Recomendaciones (cuanto más, mejor): (a) en las notas de revisión explicar el flujo offline y la impresora con claridad; (b) agregar 1–2 funciones realmente nativas pequeñas (por ejemplo compartir recibo con la hoja de compartir del sistema, o vibración al cobrar) si hay tiempo; (c) tener una cuenta de prueba con datos (sección 9); (d) enviar **temprano** (≥10 días antes de la meta) para poder reaccionar a un rechazo. No es seguro que lo rechacen, pero tampoco está garantizado que lo aprueben.

## 8. Bloqueo A — Eliminar cuenta (no existe hoy)

Revisé el código: no hay botón ni función para eliminar la cuenta o la empresa (`js/15-login.js`, `js/28-config.js`, migraciones de `supabase/`). Lo que sí existe: las llaves "quién lo hizo" apuntan a `auth.users` con `on delete set null`, así que borrar un usuario no rompe las ventas.
**Requisitos:** Apple 5.1.1(v): si se puede crear cuenta, se debe poder **eliminar dentro de la app**. Google: una ruta **dentro de la app** **y** un **enlace web** donde pedirlo (campo en Play Console, sin tener que reinstalar la app).
**Propuesta (aprox. 1,5–2 días, no hecha aquí por tocar la base de datos):**
1. Migración nueva en `supabase/migrations/`: función `routero_eliminar_mi_cuenta()` (SECURITY DEFINER) que borra la membresía y el usuario de `auth.users` del que llama. Si es el **único dueño** de la empresa: o se bloquea con el mensaje "Transfiera la empresa a otra persona", o (opción explícita con confirmación escrita) se borra la empresa y todos sus datos. Para borrar de `auth.users` desde SQL hay que probar los permisos del rol, y si no alcanza usar una Edge Function con la llave de servicio (esa llave **nunca** en el repositorio).
2. En la app: Configuración → Cuenta → **Eliminar mi cuenta** (pedir la contraseña o escribir ELIMINAR; explicar qué se borra y qué se conserva por obligación legal).
3. Página web pública `eliminar-cuenta.html` (en `legal/`) con las instrucciones y el correo de privacidad, y su URL en Play Console. La política de privacidad debe explicar plazos de borrado y copias de respaldo.
4. Prueba SQL en `routero-v1/` y una de navegador.

## 9. Cuenta de demostración para los revisores

Apple (guía 2.1(a)) pide una cuenta de prueba activa o un modo demo completo, y que el servidor esté encendido. Google pide lo mismo en "Acceso a la app". Prepare:
- Un correo real dedicado (por ejemplo `revision@…`) con contraseña **sin** verificación en dos pasos, perfil dueño, **ya confirmado**, y una empresa de demostración con datos (use una de las plantillas de empresa nueva).
- No la borre ni cambie la contraseña mientras haya revisión. Escriba las credenciales **solo** en App Store Connect (Notas de revisión) y Play Console (Acceso a la app), no en el repositorio.
- Nota para Apple: "No hace falta impresora; la vista previa del recibo muestra el resultado. La impresión usa la app gratuita Star PassPRNT con impresoras Star Micronics por Bluetooth. La app funciona sin internet después del primer inicio de sesión."

## 10. Calendario hacia el 18 dic 2026 (hoy 21 nov)

| Fecha límite | Tarea | Quién |
|---|---|---|
| 21–24 nov | Decidir appId (sec. 3). Abrir cuenta de Apple **y** de Google Play (identidad, pago). Crear cuenta de Codemagic | Matías |
| 24–27 nov | Redirect URL de Supabase. Keystore Android. Primera compilación `android-aab` en Codemagic y prueba en un teléfono Android | Matías + Claude |
| **≤ 30 nov** | Subir el primer AAB a **Prueba cerrada**; conseguir **12 probadores** (correos de Gmail) que acepten y **no se salgan 14 días** | Matías |
| 1 dic | Llave de App Store Connect; primera `ios-testflight`; probar en iPhone/iPad real con impresora Star | Matías |
| **≤ 3 dic** | Eliminar cuenta (sec. 8) hecho y en producción | Desarrollo |
| **≤ 5 dic** | Política de privacidad y términos **finales** publicados (`legal/config.json`: `publicado: true`, responsable, correo, plazos…) y `ROUTERO_PRODUCCION=1` pasando | Matías + legal |
| 5–8 dic | Fichas completas, capturas reales, formularios de privacidad, cuenta de demostración | Matías |
| **≤ 8 dic** | **Enviar iOS a revisión** (margen para un rechazo) | Matías |
| 8–12 dic | Responder a Apple; salida a App Store | |
| **15 dic** | Si la prueba cerrada cumplió 14 días: **solicitar producción** en Google Play | Matías |
| 15–22 dic | Revisión de Google (hasta ~7 días): **puede pasar del 18 dic** | Google |
| 18 dic | Meta: iOS publicado; Android depende de Google | |

Si la prueba cerrada no empieza el 1 dic, mueva la meta de Android a enero y avise a La Popular que, mientras tanto, usen la web/PWA.

## 11. Fuentes consultadas (nov 2026)

- Capacitor 8: requisitos — https://capacitorjs.com/docs/getting-started/environment-setup (Node 22+, Xcode 26+, Android Studio 2025.2.1+, SPM por omisión) · configuración — https://capacitorjs.com/docs/config (esquemas locales, `server.url` no es para producción, `appId`). La página de *deep links* no cargó; el diseño del esquema propio se basa en el plugin `@capacitor/app` (`appUrlOpen`, `getLaunchUrl`) y se probó solo con pruebas de Node, no en un teléfono.
- Codemagic — https://docs.codemagic.io/yaml-code-signing/signing-ios/ · https://docs.codemagic.io/yaml-quick-start/first-signed-build/ · https://docs.codemagic.io/yaml-publishing/app-store-connect/ (llave con rol App Manager, `submit_to_testflight`, `android_signing`, `google_play` con `track: internal`). La guía de Capacitor de Codemagic no cargó.
- Google Play — requisitos de prueba para cuentas personales: https://support.google.com/googleplay/android-developer/answer/14151465 · nivel de API objetivo: https://support.google.com/googleplay/android-developer/answer/11926878 · eliminación de cuenta: https://support.google.com/googleplay/android-developer/answer/13327111
- Apple — Normas de revisión (4.2, 5.1.1(i), 5.1.1(v), 5.1.1(ix), 2.1(a), 5.1.2): https://developer.apple.com/app-store/review/guidelines/ · Xcode 26 obligatorio desde 28 abr 2026: https://developer.apple.com/news/upcoming-requirements/?id=04282026a
- Star PassPRNT (Android, esquema `starpassprnt` y parámetro `back`): https://star-m.jp/products/s_print/sdk/passprnt/manual/android/en/data_specifications.html
- **No verificado en documentación oficial:** precio/tiempo de alta de Apple ($99; varios días), tarifas de Codemagic, tamaños exactos de capturas, que `window.print()` no funcione en los WebView, y el comportamiento exacto de Capacitor al abrir `starpassprnt://` (se espera que abra la otra app; probar).
