# Estado del plan de Routero (memoria entre sesiones)

**Cada sesión empieza aquí.** Cuando Matías escribe "sigue": leer este archivo y [`RETRATO.md`](RETRATO.md), tomar la primera
sesión de "Qué sigue" que no esté bloqueada, hacerla entera y, al terminar, actualizar este archivo en el mismo commit (qué se hizo,
evidencia, qué quedó esperando). Una sola sesión cambiando código a la vez; todo a `test`, nunca a `prod` sin su orden.

Fuente de las ideas: [`prompts-routero.md`](prompts-routero.md) (20 prompts, P1–P20 en el orden del archivo). Son ideas, no tareas:
el triaje de abajo decide qué entra.

Última actualización: 21 dic 2026, second batch (nine ideas, section "Second batch" below) done in one session, on `test`. S1 a S4 del primer lote hechas: lo que queda espera a Matías o a una señal.

## Qué sigue (en este orden)

| #   | Sesión                                  | Prompts             | Por qué en este lugar                                                                                                    | Esfuerzo |
| --- | --------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------- |
| S1  | Configuración y reglas duras            | P2, P4, P5, P6      | Sostiene todo lo demás y abarata cada sesión siguiente. Permisos: primero plan, Matías aprueba (ver abajo)               | 1 corta  |
| S2  | Romper Routero (dinero, datos, cuentas) | P11 + resto de P9   | Lo que puede costar plata o datos va antes que lo cosmético. Incluye retirar "Borrar todo" y los 2 recorridos inestables | 2        |
| S3  | Lanzamiento: lo aburrido que falta      | P12 (+ base de P19) | La web ya tiene 404, sitemap, robots, tarjeta social y 9 páginas de preguntas; faltan correos, medición y Search Console | 1        |
| S4  | Pulido de interfaz                      | P13 (+ revisar P14) | Cosmético: después de S2. Teclado, teléfono de 360 px y movimiento reducido en todo lo que toque                         | 1        |

Detalle de cada sesión:

- **S1b hecha (plan).** Queda esperando que Matías apruebe y aplique los cambios de acceso ("Esperando a Matías", punto 0).
  Mientras Luis y Leo sigan como Admin, S2 puede empezar igual: no depende de esto.

- **S1.** (a) Inventario de lo que carga cada sesión con tamaños reales; lista de conectores y plugins de la cuenta para que Matías
  apague los que no sirven a Routero. (b) Acortar `AGENTS.md` sin perder reglas (las de seguridad se quedan). (c) Propuesta de
  `.claude/settings.json` en el repo con `permissions.deny` para leer `.env*` y para `git push` a `prod`/force push, probada con un
  intento seguro. Se escribe y se prueba solo después del OK de Matías (es un cambio de permisos). (d) P4/P5: veredicto ya tomado
  abajo; solo se revisa si `agent-skills` se queda o se va. Nada de terceros entra sin verificar fuente, hooks y costo.
- **S2 hecha** (ver "Hecho"). `e2e_marca` paso 7 sigue vigilado: no se reprodujo en 52 corridas; si vuelve a fallar, la prueba
  dice si el texto escrito cayó en otro campo.
- **S3 hecha** (ver "Hecho"); lo que solo hace Matías está en "Esperando a Matías" 9 y 10.
- **S4 hecha.** Los 17 puntos de P13, revisados con capturas de la app a 360 y 1280 px y de la web:

  | #   | Punto                        | Resultado                                                                                                          |
  | --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------ |
  | 1   | Pocas líneas de alineación   | Bien en las capturas. Encontrado y arreglado: la etiqueta "No prior period" del panel se salía de su tarjeta       |
  | 2   | Meta tags y tarjeta social   | Ya estaba: título, descripción y `og:*` por página, imagen 1200 px, sin números inventados                         |
  | 3   | Animaciones fluidas          | Ya estaba: transform/opacity, movimiento reducido respetado (`e2e_movimiento`)                                     |
  | 4   | Grises del mismo matiz       | Bien: grises fríos del azul de la marca. Deuda conocida: `--texto-2` y `--texto-3` casi iguales (DESIGN_SYSTEM §7) |
  | 5   | Botones en una línea         | Bien a 360 px: ningún botón se parte                                                                               |
  | 6   | Degradados suaves            | Bien: pocos y cortos                                                                                               |
  | 7   | Cero con raya en códigos     | **Pregunta a Matías** ("Esperando a Matías" 11): Plex Mono incluido no trae cero con raya                          |
  | 8   | Desvanecer en grupo          | Ya estaba: el diálogo se desvanece entero                                                                          |
  | 9   | Destacado sin mover el texto | Ya estaba: píldora que se desliza (17 dic)                                                                         |
  | 10  | Nuestro sistema de diseño    | Arreglado: halo de foco de los campos y avatar de la barra con tokens de la marca (`--acento-en-barra`)            |
  | 11  | Anillo de foco               | Ya estaba: anillo global con `!important`, ninguna regla lo esconde                                                |
  | 12  | Nada se desplaza de lado     | Bien: sin scroll horizontal; nueva comprobación "nada se sale de su tarjeta" en `e2e_accesibilidad`                |
  | 13  | Nada de texto chico y fino   | Bien: el más chico es 11 px en peso ≥ 400                                                                          |
  | 14  | Urgencia con palabras        | Ya estaba: "Overdue", "Expired" y los errores dicen qué hacer; símbolos por estado (`e2e_accesibilidad`)           |
  | 15  | Pantallas completas en svh   | Arreglado: todo `vh`/`dvh` pasó a `svh`                                                                            |
  | 16  | Sombras teñidas sobre color  | Arreglado: sombras de la barra lateral teñidas (`--sombra-barra`); las negras quedan solo sobre fondo claro        |
  | 17  | Comillas colgando            | No aplica: no hay citas ni testimonios, y no se inventan                                                           |

  P14 (lo ya hecho de antes) sigue verde: `e2e_marca`, `e2e_accesibilidad` y `e2e_pos`. Sugerencia sin hacer: en Inventario a
  360 px la pestaña "Shortages to buy" queda cortada al borde de la barra de pestañas (se desplaza, pero no se ve que hay más).

## Second batch (Dec 21 2026, nine ideas in 6 groups)

Written in English from Dec 21 on (Matías: "todo en english"). Order chosen: costs first (the only thing that could cost money),
then domain and email (a decision, no code), interface, video and BLA. One session: almost everything was already done or does
not apply; only the sign-in screen and the CSS rules changed code.

| #   | Idea                     | Verdict                           | Reason in one line                                                                                                      |
| --- | ------------------------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| B1  | Nobody inflates the bill | 9 of 10 traps don't apply; 1 does | Routero uses no AI, paid maps, voice, autocomplete or web search, and resizes no photos on the server. Details below    |
| B2  | Domain and email split   | App already split; email later    | The app lives on `app.` since Dec 17. There is no marketing email yet: `news.` is created with the first campaign       |
| B3  | Motion and interface     | Done what was missing             | Of 23 micro-interactions, 3 already existed and the rest have nowhere to live; 5 CSS rules applied; sign-in has no tabs |
| B4  | Showreel                 | Only in the video                 | Ideas passed to the launch-video thread. The site ships no JS on purpose and a brand animation would slow mobile        |
| B5  | BLA                      | Dropped                           | The repo is public: the source is already readable on GitHub, so obfuscating the build hides nothing. Details below     |
| B6  | Comment rules            | Done                              | Rule 11 in `AGENTS.md`                                                                                                  |

**B1, costs.** The services Routero really uses and what can happen:

| Service           | Plan today                                 | Surprise bill?                           | What protects it                                                                                                   |
| ----------------- | ------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Supabase (both)   | Free (checked by API, Dec 21)              | No: Free never bills overage             | Past a limit it restricts instead; the app shows "Retry / Sign out" and the queue backs off (`04-sync-entidad.js`) |
| Gmail SMTP (Auth) | `routero.support@gmail.com` (Dec 19 notes) | No: Gmail stops sending at its daily cap | Turnstile on the 4 paths that send email (sign in, sign up, forgot, resend); Supabase Auth cap of 100 emails/hour  |
| Cloudflare Pages  | Free                                       | No: static sites, no Workers             | —                                                                                                                  |
| Stripe            | Off                                        | Only fees on real charges                | Checkout sessions only from Edge Functions with a session                                                          |
| Codemagic         | Free                                       | No                                       | Builds only by hand (`codemagic.yaml`, `events: []`)                                                               |
| GitHub Actions    | Public repo                                | No                                       | —                                                                                                                  |

The 10 traps: AI model, long answers, web searches and voice: there is no AI. Maps: only links to `google.com/maps` (free, no
key). Address autocomplete: none. Images from other sites: private bucket, no public URLs, `fotoUrl` removed Dec 20, and the CSP
only allows our own photos. Photos resized in a loop: they are shrunk on the phone (300 px, 60 KB max, also enforced by the
bucket); there is no server process. Our key used from outside: the Supabase key is publishable by design; what protects the data
is RLS + a session on every RPC (Dec 9 audit). **The one that does apply: "the home screen reads everything on every refresh".**
The app is online-only (decision of Dec 3), so each reload repeats the compact first sync: ~2.2 MB uncompressed for a company with
3,000 sales (`SYNC_COMPACTO.md`), less on the wire with gzip. Free (5 GB egress a month) covers the first companies; Pro (250 GB
included, US$0.09/GB after) about a hundred. Not changed now: keeping data on the phone would reverse your decision; look again
when monthly egress passes half the plan. Photos are uploaded with a one-year cache header, but it is not verified that the
browser keeps them on the authenticated download.

**Real risk that is not a bill:** a Free project is **paused after 7 days of low activity**, and production still has very little
use. Moving `routero-produccion` to Pro (US$25/month) avoids it; your call ("Waiting on Matías" 12).

**B2, domain and email.** The app split is done: `routerodispatch.com` is the site, `app.routerodispatch.com` the app (Dec 17),
and the bare root without a session redirects. Nothing to move, no cookies to break (the session lives in `sessionStorage` on
`app.`). Email: production's Auth mail goes out through Gmail SMTP as `routero.support@gmail.com` (project notes, Dec 19), so no
mail is sent from `routerodispatch.com` today and there is no domain reputation to split yet. It reaches the inbox (Dec 20).
**Recommendation:** don't build `mail.` + `news.` now. Two things, in this order: (1) DMARC on the root now (cheap, stops anyone
spoofing `routerodispatch.com`); (2) before sign-ups grow, move Auth mail off a personal Gmail account (consumer Gmail caps daily
sending and can flag an app sending through it) to a sending provider on **`mail.routerodispatch.com` directly**, so there is
never a second move; marketing, when it starts, goes on `news.routerodispatch.com` with its own DKIM. Step (2) means choosing a
provider and maybe paying, so it is yours ("Waiting on Matías" 13).

**B3, micro-interactions (one by one).** Adopted or already there: indicator that slides position and width (pill, Dec 17),
button that shrinks on press (`.btn:active`, already there; no spring bounce, which adds no information), numbers with
`tabular-nums` (already on amounts and tables). Not done, because they have nowhere to live or get in the way: counting numbers
(delays reading the Panel figure), cards that grow from their place (only the help popover, already done), magnetic buttons and
cursor spotlight (decoration in a work tool; the site has no JS), icons that rotate when they morph and blurring the outgoing icon
(no icon swaps), buttons that reveal their label (hiding the label hurts whoever doesn't know the icon), direction by forward/back
(no screen-to-screen transition), rows that move when sorting (lists of thousands of rows: cost without benefit), drag with the
others moving aside, undo that puts the item back, floating bar and stacking for multi-select (no drag, undo or multi-select),
interruptible animations (CSS transitions already retarget on their own), animated theme change (a setting touched once),
connected progress (no steps with real progress outside the wizard), skeleton to content and hold to confirm (rejected Dec 17, no
new fact), live response while typing (already: the password meter and search fields filter as you type), elastic overscroll (the
OS does it), swipe to act (no gesture in any list; if one comes, with a visible button as the alternative), animated empty state
(empty states already say what to do), particle burst (no moment deserves it today; candidate: a new company's first sale, if you
want it).

CSS rules: now permanent in `DESIGN_SYSTEM.md` §5. Applied today: inner radius written as a calculation, alpha borders
(`--borde` and `--borde-suave`, same colors as before on white and in dark), masked edges on scrolling `.pestanas` (fixes the
"Shortages to buy" tab cut off at 360 px that S4 noted), `multiply` on product photos, and depth in dark mode by surfaces (it
already was). `svh` stays instead of `dvh` (Dec 20 decision: `dvh` makes content jump). OKLCH and "in oklch" are for new work:
each company's brand tokens are derived from hex in `05-marca.js`.

Sign-in screen: no tabs (Sign in offers "New to Routero? Create an account" at the foot; Create offers "I already have an
account"), the real Routero logo next to the name, and on a phone the card sits at the bottom, where the thumb reaches. Privacy
and terms were already at the foot. Not changed: there was no cheesy welcome text; a one-button "Continue" email form does not
apply because there is one method only (email and password) and Supabase can't say whether an email exists without telling
anyone; for the same reason a "last used" badge has nothing to remember. The background stays the brand gradient: there is no
own artwork yet, and invented art would not be "real art". Social sign-in: your call ("Waiting on Matías" 14).

**B5, BLA** (`bla-agents` 3.10.17, MIT, one maintainer, created Oct 25 2026, 65 versions in two months). Dropped without
installing it: it protects published artifacts against reverse engineering, but Routero's code is a public repo, so there is
nothing to hide in the build. Its fake keys would also trip our own no-secrets CI rule and GitHub push protection, and its
`setup` registers an MCP server and skills in every agent it finds.

## Esperan una señal (no se hacen antes)

| Prompt                      | Señal que lo activa                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------- |
| P19 SEO de preguntas largas | 4–6 semanas de datos en Search Console (finales de enero 2027). Sin datos sería adivinar          |
| P20 Documentos para cobrar  | El primer cliente fundador dice que sí. Solo 3 piezas: bienvenida, factura manual y recordatorios |
| P3 Agentdood                | Matías pega los datos de conexión que le manda @agentdood por DM                                  |
| P8 Re-auditoría de las 14   | Antes de encender pagos: repetirla contra `routero-produccion` (la del 9 dic fue contra pruebas)  |

## Triaje de los 20 (20 dic 2026)

| #   | Prompt                    | Veredicto      | Razón en una línea                                                                                         | Esfuerzo |
| --- | ------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------- | -------- |
| P1  | 8 documentos base         | Ya está hecho  | `53dcea6` y `a948e47` (19 dic); decisiones del 18 dic en `PRD.md` §9                                       | —        |
| P2  | Que se limpie solo        | Aplica ahora   | S1. El costo real está en los conectores de la cuenta, no en el repo                                       | S1       |
| P3  | Agentdood                 | Después        | Necesita los datos del DM; no se adivina la URL                                                            | 30 min   |
| P4  | 3–4 de 30 herramientas    | No aplica      | Ya hay `agent-skills` y las de marketing; ninguna llena un hueco real. Se revisa solo `agent-skills` en S1 | —        |
| P5  | ECC                       | No aplica      | 300 skills y hooks que corren código; lo útil (chequeo de secretos) ya lo hicimos sin terceros             | —        |
| P6  | Reglas duras              | Aplica ahora   | Secretos hecho hoy (CI). Resto en S1: permisos de Claude, y GitHub que hace Matías                         | S1       |
| P7  | Scripts deterministas     | Ya está hecho  | `8ae9529`: `verificar.js`, resumen de pruebas, capturas                                                    | —        |
| P8  | Auditoría de las 14       | Ya está hecho  | 9 dic: 13/13 aplicables pasan; se repite contra producción antes de encender pagos                         | —        |
| P9  | Corrige los hallazgos     | Casi hecho     | Turnstile y La Popular resueltos; queda la extensión de archivos en Storage → S2                           | S2       |
| P10 | Acceso de desarrollador   | Hecho (plan)   | S1b, 20 dic: Luis y Leo ya tienen acceso. Plan privado; los cambios los aprueba y hace Matías              | —        |
| P11 | Romper Routero            | Aplica ahora   | S2. Toca dinero y datos: lo que más importa con clientes a punto de pagar                                  | S2       |
| P12 | Listo para lanzar         | Aplica ahora   | S3. La mayoría ya está; faltan correo, medición y Search Console                                           | S3       |
| P13 | 17 detalles de pulido     | Aplica después | S4. Cosmético, después de S2                                                                               | S4       |
| P14 | Transiciones              | Ya está hecho  | 17 dic: 3 adoptadas, 7 descartadas con razón (memoria `ui-motion`)                                         | —        |
| P15 | Contraseña "slingshot"    | Ya está hecho  | Se hizo y Matías pidió cambiarlo: hoy es el medidor de 4 barras (`fd4e756`)                                | —        |
| P16 | Pantalla de código OTP    | No aplica      | Routero no usa códigos: confirmación y recuperación son por enlace                                         | —        |
| P17 | Botones sociales          | No aplica      | La web no tiene perfiles sociales ni enlaces a redes: no hay nada que pulir                                | —        |
| P18 | Equipo de marketing       | Ya está hecho  | 19 dic: diagnóstico, plan de 8 semanas, kit de contacto y arreglos de la web (`aed05bf`)                   | —        |
| P19 | SEO de preguntas largas   | Después        | Sin datos de Search Console sería inventar; la base técnica ya está                                        | 1        |
| P20 | 10 documentos para cobrar | Casi no aplica | Routero se vende solo, no por proyecto; sirven 3 piezas cuando entre el primer cliente                     | 1 corta  |

Fusiones: P2+P4+P5+P6 son una sesión (S1). P11+P9 (S2). P12+P19 miran la misma web: P19 hereda lo que deje S3. P13+P14+P15+P16+P17
eran la misma interfaz: tres ya están hechos o no aplican, queda solo P13 (S4).

## Hecho

| Fecha      | Sesión | Qué                                                                                                                                                                                                                                                                                               | Evidencia                                                                                                                                                                                        |
| ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-20 | S0     | Retrato (`RETRATO.md`), triaje y este archivo; `prompts-routero.md` al repo                                                                                                                                                                                                                       | este commit                                                                                                                                                                                      |
| 2026-12-20 | S0     | Regla dura de secretos en CI: `app/herramientas/verificar-sin-secretos.js` + `app/pruebas/prueba_sin_secretos.js` (6 pruebas). Rechaza archivos de credenciales y valores con forma de secreto en todo lo que está en git                                                                         | Probada con un `.env.local` y una clave falsa de Stripe agregados a git a propósito: 2 hallazgos, salida 1, sin mostrar valores; después limpio                                                  |
| 2026-12-20 | S1     | `AGENTS.md` más corto sin perder reglas (8,9 → 8,5 KB): el detalle de la regla 9 vive en `verificar-sin-html.js` y la lista de scripts en `herramientas/LEEME.md`                                                                                                                                 | `node herramientas/verificar.js`                                                                                                                                                                 |
| 2026-12-20 | S1     | Inventario de lo que carga cada sesión (abajo, "Configuración de Claude")                                                                                                                                                                                                                         | —                                                                                                                                                                                                |
| 2026-12-20 | —      | Prueba de las reglas `deny` de `.claude/settings.json`: no se cargan en sesiones de la nube (arrancan fuera del repo). Sin cambio de patrón                                                                                                                                                       | 4 intentos seguros, los 4 pasaron; `.env` falso borrado                                                                                                                                          |
| 2026-12-20 | S1b    | Acceso de desarrollador (P10): tabla de acceso mínimo, desarrollo sin datos reales, secretos por nombre, protecciones que faltan, registros, salida en 10 min y chequeo de 15 min. Solo lectura: no se cambió ningún permiso                                                                      | Archivo privado `acceso-desarrolladores/plan-acceso-luis-leo-2026-12-20.md` en los archivos del proyecto (no en el repo, que es público). API: `prod` sin protección, 0 rulesets, 0 equipos      |
| 2026-12-20 | S2     | Retirado "Borrar todo" (botón, permiso `config:borrar` en cliente y servidor, textos y pruebas); migración `20261220000100` aplicada en `routero-pruebas`                                                                                                                                         | `9fac0bc`, CI verde; catálogo 35 permisos y 0 perfiles con `config:borrar` en pruebas; prueba SQL nueva                                                                                          |
| 2026-12-20 | S2     | Storage: nombres de foto con doble o mala extensión (`.png.php`, `.svg`, `.html`, `.PNG`) rechazados; la regla ya existía, ahora tiene prueba                                                                                                                                                     | `beb794d`; suite SQL en PostgreSQL local, 2 veces                                                                                                                                                |
| 2026-12-20 | S2     | Causa del recorrido inestable `e2e_pos`: el diálogo enfocaba su primer campo con 50 ms de retraso y, con el equipo cargado, el teléfono caía en Nombre. Ahora enfoca al abrir                                                                                                                     | `beb794d`; falla 1 de 8 antes, 22 de 22 con 4 en paralelo después; prueba nueva en rojo con el código viejo                                                                                      |
| 2026-12-20 | S2     | Doble envío: un botón de diálogo que espera al servidor (p. ej. guardar cliente nuevo) se podía tocar dos veces. Ahora queda deshabilitado hasta que responde                                                                                                                                     | `85874eb`; `e2e_movimiento` en rojo antes; doble clic en cobrar y en guardar venta = 1 cada uno; Atrás tras vender no guarda nada                                                                |
| 2026-12-20 | S2     | Sin red a mitad de un guardado y dos sesiones: ya cubiertos contra PostgreSQL real (respuesta perdida = una venta con el mismo `op_id`; cobro sin red sin duplicar; dos dispositivos en la misma ficha = conflicto, no pisada). Faltaba el aviso al cerrar con algo sin enviar: prueba nueva      | `prueba_sync_entidad_pg.js` 14/14 dos veces; `prueba_sync_entidad.js` 57/57, la nueva en rojo sin el aviso                                                                                       |
| 2026-12-20 | S2     | Borrar la cuenta y volver con el mismo correo: ya cubierto (`pruebas_seguridad_2.sql`: otra cuenta, sin segunda prueba gratis; membresías en 0); de punta a punta en `routero-pruebas` el 17 dic                                                                                                  | suite SQL local verde hoy                                                                                                                                                                        |
| 2026-12-20 | S2     | "Hoy" cerca de medianoche en Tokio y UTC−8: 23:59 es de ese día y 00:01 del siguiente, para el teléfono y para la empresa                                                                                                                                                                         | `prueba_medianoche.js` 2/2; en rojo si el día se cuenta en UTC                                                                                                                                   |
| 2026-12-20 | S3     | Publicar `test` → `prod` con un script de solo lectura: commits, avance rápido, CI de la punta y pasos a mano (migraciones, funciones, legales, interruptores, app nativa). La lista del 18 dic queda como historia                                                                               | `herramientas/antes-de-publicar.js`, corrido 2 veces: hoy marca la migración `20261220000100` y CI 7/7 verde; `DESPLIEGUE.md` §7                                                                 |
| 2026-12-20 | S3     | Medición sin scripts (tráfico de la zona en Cloudflare + embudo semanal desde la base) y pasos de Search Console                                                                                                                                                                                  | `DESPLIEGUE.md` §7                                                                                                                                                                               |
| 2026-12-20 | S3     | Correo de confirmación en producción: llega y se usa (alta → confirmación en 19 s, el 20 dic 05:43 UTC) por el SMTP propio                                                                                                                                                                        | registros de Auth de `routero-produccion` (solo lectura)                                                                                                                                         |
| 2026-12-20 | S4     | Error visible arreglado: en iPad y escritorio la etiqueta de variación del panel ("No prior period") se salía de su tarjeta, porque su clase `.pos` chocaba con el diseño del punto de venta. Renombrada; `e2e_accesibilidad` ahora revisa que nada se salga de su tarjeta en 390, 1024 y 1280 px | la prueba nueva en rojo con el código viejo y verde con el arreglo, en `index` y `dist`                                                                                                          |
| 2026-12-20 | S4     | `svh` en todas las alturas de pantalla; sombras y avatar de la barra teñidos con la marca (`--acento-en-barra`, `--sombra-barra`, también para marcas propias); halo de foco con el acento suave                                                                                                  | `prueba_marca.js` 7/7 (los valores de `:root` = los de la marca de fábrica); `e2e_marca`, `e2e_pos` verdes                                                                                       |
| 2026-12-21 | B3     | Sign-in without tabs (link at the foot to switch), Routero logo, card at the bottom on phones; alpha borders, inner radius as a calculation, masked edges on scrolling tabs, `multiply` on product photos; rule 11 in `AGENTS.md`; 5 CSS rules in `DESIGN_SYSTEM.md` §5                           | `verificar.js` 9/9; full browser group 39/39 green locally (607 s); `e2e_accesibilidad` hung with the new scroll-linked mask until its wait skipped scroll-linked animations (they never finish) |

## Configuración de Claude (inventario S1, 20 dic 2026)

Tamaños estimados: 1 token ≈ 4 caracteres; es una estimación, no una medición del modelo.

| Qué carga cada sesión                                                    | Dónde vive       | Costo aprox.                                     | Decisión                                                                                                             |
| ------------------------------------------------------------------------ | ---------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `CLAUDE.md` → `AGENTS.md`                                                | repo             | ~2.100 tokens                                    | Se queda (acortado). Son las reglas que cambian el trabajo en cada sesión                                            |
| Plugin `agent-skills` (~40 descripciones de skills)                      | cuenta claude.ai | ~3.500 tokens                                    | Apagar: repite lo que `AGENTS.md` y los documentos base ya dicen                                                     |
| Plugin `stripe` (~14 skills)                                             | cuenta claude.ai | ~1.500 tokens                                    | Apagar hasta encender pagos                                                                                          |
| Conectores Supabase, Notion, Claude Docs/Artifacts                       | cuenta claude.ai | nombres + instrucciones                          | Se quedan: base de datos, tareas y log (regla 8), documentos                                                         |
| Gmail (2 cuentas)                                                        | cuenta claude.ai | ~50 herramientas                                 | Dejar una sola (la de soporte, si se usa)                                                                            |
| Canva, Figma, Spotify, Apify, Netlify, Google Calendar/Sheets/Docs/Drive | cuenta claude.ai | ~250 herramientas + instrucciones, ~5.000 tokens | Apagar: Routero no usa diseño en Figma/Canva, no está en Netlify, retiró Google Sheets, y Apify es raspado (regla 7) |

Ahorro estimado si apagas lo propuesto: unos 10.000 tokens por sesión, antes de escribir una línea. No hace más listo al modelo:
solo deja más espacio y menos herramientas que confundir. Se apaga en claude.ai → Settings → Connectors (y Plugins), y se vuelve a
encender igual.

Permisos de Claude en el repo (**aprobado por Matías el 20 dic**): `.claude/settings.json` con `permissions.deny` para leer
`.env` (y `.env.local`, `.development`, `.production`, `.test`; `.env.example` sí se lee), `privado/`, `cat *.env`, y `git push`
a `prod`, con `--force`/`-f` o con `+`. Es una barrera de segundo nivel: se puede rodear con otro comando, así que la regla dura de
verdad es la de GitHub (punto 2 de "Esperando a Matías"). **Probado el 20 dic (sesión nueva): no bloquea nada en
las sesiones de la nube.** Con un `.env` falso, Read y `cat .env` lo leyeron, y `git push --dry-run origin test:prod` y
`git push --dry-run -f origin test` corrieron (dry-run: no cambian nada). La causa no es el patrón: esas sesiones arrancan en
`/home/user` y clonan el repo después, así que el `.claude/settings.json` del repo nunca se carga. Sirve para quien abra `claude`
en la raíz de su clon (Luis, Leo, Matías en el PC); ahí falta probarlo una vez. Por eso la barrera real de `prod` es el ruleset de
GitHub. Revertir: borrar `.claude/settings.json` y hacer commit.

Regla para lo que entre después: una skill, plugin o conector se queda solo si sirve a Routero al menos una vez por semana, viene
de una fuente oficial revisada (hooks y scripts leídos) y su costo de contexto está anotado en esta tabla. Repetir esta revisión
una vez al mes o cuando se instale algo.

## Esperando a Matías

0. **Acceso de Luis y Leo (S1b)**, plan aprobado el 20 dic: repo público por ahora; todos a `test`; a `prod` solo Matías, o
   Claude con su autorización; nunca ramas nuevas (regla 3 de `AGENTS.md`). Pasos en el plan privado, sección "Decisiones":
   - 2FA obligatoria en la organización `Routero-App`: la hace Matías.
   - Hecho el 20 dic (Claude, en el Chrome de Matías, con su "ponlos"): Leo (`sornerito`) de Maintain a **Triage**; rulesets
     `prod` (solo actualizan Organization admin, que hoy es solo Matías, y la app Claude; sin borrar ni forzar), `test` (sin
     borrar ni forzar, sin bypass) y `sin-ramas-nuevas` (todas las ramas: crear solo Organization admin). Verificado por API.
   - Cuentas de GitHub (Matías, 20 dic) y su rol, comprobado al recargar: `VBonsai7` y `viewingbonsai07` = Matías (Admin; solo
     `VBonsai7` es dueño de la organización y salta la regla de `prod`); `frywl` = Luis (**Write**); `Jayco29` = Jacobo, mismo
     trabajo que Luis, más de consultorías (**Write**, antes Maintain); `sornerito` = Leo (**Triage**).
   - **Mañana (21 dic):** Supabase: organización aparte para `routero-pruebas` y después invitar a Luis, Jacobo y Leo como Developer
     (hoy pruebas comparte organización Free con producción y el rol abarca las dos).
   - **Después:** Cloudflare, rol **Workers Platform (Read-only)**.
1. ~~Escaneo de secretos y protección al hacer push~~: Matías los activó el 20 dic; verificado por API (`enabled` los dos).
2. ~~Regla de `prod`~~: hecha el 20 dic (rulesets `prod`, `test`, `sin-ramas-nuevas`; ver punto 0). Un Admin del repo no la salta,
   pero sí puede editarla o borrarla: por eso nadie más que Matías debe quedar Admin.
3. ~~Borrar las 6 ramas viejas~~: el 20 dic la API ya muestra solo `prod` y `test`.
4. **Conectores y plugins de la cuenta de claude.ai**: apagar lo que propone la tabla "Configuración de Claude".
5. ~~OK para los permisos de Claude en el repo~~: aprobado el 20 dic.
6. Solo él: revisión legal de los textos del 7 dic con abogado (`patches/2026-12-19-legales-pendientes/` en los archivos del
   proyecto) y después `activar-legales.sql` en producción; DM a @agentdood; reconstruir las apps nativas contra producción
   (Codemagic).

7. ~~Migración `20261220000100` en producción~~: Matías dijo "publica" el 20 dic; `prod` = `c8dd7af` y la migración aplicada en
   `routero-produccion` (35 permisos, 0 perfiles con `config:borrar`).

8. ~~Qué es "hoy"~~: Matías, 20 dic: "hoy es el día calendario" (de 00:00 a 23:59, no un día de trabajo ni de ruta). Se
   deja como está: permisos con la fecha de la empresa, reportes y rutas con la del teléfono; solo difieren si el teléfono
   está en otra zona horaria.

9. ~~Correo de confirmación de cuenta en spam~~: resuelto el 20 dic. Matías: "todo llega a bandeja ya".
   Antes: (Matías probó en producción el 20 dic; el de cambio de contraseña llega a
   la bandeja). Mismo remitente y SMTP, así que se cambió la plantilla: el 20 dic, con su "arregla la plantilla", "Confirm sign
   up" pasó de "Confirm your email address" sin nombre del producto a "Confirm your Routero account", con el mismo formato que
   la de contraseña y la línea "si no fuiste tú, ignora este correo". Después, a pedido suyo, con identidad: logo (ícono de la app en `app.routerodispatch.com/iconos/icono-192.png`), colores de la marca y contacto (nombre, correo de soporte, teléfono, web; los mismos de `venta/config.json`). El mismo diseño en las 6 plantillas de Auth (confirmar, invitar, enlace de entrada, cambio de correo, contraseña y código de reconfirmación), con "Routero" en cada asunto. Texto completo en los archivos del proyecto, `correo/` (no en el repo: regla 9).

10. ~~Search Console~~: Matías verificó el dominio el 20 dic (registro TXT en Cloudflare; no borrarlo). Sitemap enviado y aceptado el mismo día (Google descubrió 40 páginas). P19 espera 4 a 6 semanas de datos (hasta fines de enero 2027).
11. ~~Cero con raya~~: hecho el 20 dic (Routero Mono, ver S4 punto 7).
12. **Production on Free pauses after 7 days of low activity** (batch 2, B1). Option: move the organization to Pro (US$25/month,
    no pausing, 250 GB egress, spend cap on by default). If you do: Supabase → organization → Billing → Pro, and **leave the
    Spend Cap on**. While it stays on Free no bill is possible; the risk is the app switching off.
    Alerts only you can set: Supabase → organization → Usage (check egress and database once a week; Free sends no spend alert
    because there is no spend). Gmail's daily sending cap would stop sign-up emails; see item 13 (b).
13. **Email** (batch 2, B2). (a) Now, in Cloudflare → DNS for `routerodispatch.com`: first check whether a TXT already exists at
    `_dmarc` and whether any SPF/DKIM records exist (if a provider is already set up there, tell Claude before changing anything).
    If nothing sends from the domain, create TXT name `_dmarc`, value `v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s`.
    (b) Later, before sign-ups grow: pick a sending provider for Auth mail (free tiers exist, e.g. Resend; check prices the day
    you choose), verify `mail.routerodispatch.com` there, add its SPF/DKIM records in Cloudflare as "DNS only", and relax
    DMARC to `p=none` with a report address for 2–4 weeks before tightening again. Claude can fill the Supabase SMTP fields and
    run the delivery test once you say go.
14. **Sign in with Google or Apple** (batch 2, B3): today only email and password. Real cost if you want it: Google is free but
    asks for a verified consent screen; Apple needs the Apple Developer account (US$99/year, which iOS needs anyway) and, if the
    iPhone app offers Google, the store also requires Apple. Linking to an existing email account, recovery when someone loses
    Google access, the legal texts and the return links in the native app all have to be handled. One work session plus tests.
    Recommendation: not now; revisit when a customer asks.

## Descartado y por qué

- P4: de las 30, ninguna. Nombres sin verificar de un audio; lo que sí existe se pisa con `agent-skills`, las skills de marketing
  verificadas el 19 dic o con nuestros propios scripts. Revisar solo si aparece un hueco concreto.
- P5 ECC: el plugin entero contradice la limpieza; sus hooks son código que corre solo. Lo único que nos servía era el chequeo de
  secretos y quedó hecho en el repo, sin dependencias.
- P16 OTP: no hay código de verificación en ningún flujo. Se vuelve a mirar solo si Matías decide un segundo factor.
- P17 botones sociales: no hay redes. Si Matías crea perfiles, entra como detalle de S4, nunca sesión propia.
- Batch 2: BLA (public repo, nothing to obfuscate), a standalone showreel (the finish goes into the launch video), a brand moment
  on the site (no JS on purpose, and mobile is the limit), 20 of the 23 micro-interactions (reason for each in "Second batch").
- P20 en su forma completa: acuerdo, brief, reporte mensual y menú de paquetes son de freelance, no de una suscripción.
